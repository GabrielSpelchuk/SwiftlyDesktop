import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { randomBytes } from 'node:crypto';
import { Store } from './entities/store.entity';
import { User } from '../users/entities/user.entity';
import { Order } from '../orders/entities/order.entity';
import { Product } from '../products/entities/product.entity';
import { Roles } from '../utils/roles';
import {
  DEFAULT_MARKUP_PERCENT,
  MAX_MARKUP_PERCENT,
  normalizeMarkup,
  slugify,
} from '../utils/pricing';
import type { MarkupRule } from '../utils/pricing';
import { UpdateStoreDto } from './dto/update-store.dto';
import type { MarkupRuleDto } from './dto/update-store.dto';

export interface StoreViewer {
  id?: string;
  role?: string;
}

@Injectable()
export class StoresService {
  private readonly logger = new Logger(StoresService.name);

  constructor(
    @InjectRepository(Store)
    private readonly storesRepository: Repository<Store>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly dataSource: DataSource,
  ) {}

  findByOwner(ownerId: string): Promise<Store | null> {
    return this.storesRepository.findOne({ where: { ownerId } });
  }

  findBySlug(slug: string): Promise<Store | null> {
    return this.storesRepository.findOne({ where: { slug } });
  }

  async getById(id: string): Promise<Store | null> {
    return this.storesRepository.findOne({ where: { id } });
  }

  /** Магазин «за замовчуванням» — лише для гостей і B2B-прев'ю цін. */
  getDefault(): Promise<Store | null> {
    return this.storesRepository.findOne({
      where: { isActive: true },
      order: { createdAt: 'ASC' },
    });
  }

  async getDefaultId(): Promise<string | null> {
    const store = await this.getDefault();
    return store?.id ?? null;
  }

  /**
   * Який магазин застосовується до ціни для конкретного відвідувача:
   *   покупець     → лише свій магазин (без fallback на «перший»);
   *   дропшипер    → власний магазин;
   *   гість        → магазин за замовчуванням;
   *   адмін        → всі товари (без фільтру магазину);
   *   постачальник → всі товари (без фільтру магазину).
   */
  async resolveForUser(user?: StoreViewer): Promise<Store | null> {
    if (!user?.id) {
      return this.getDefault();
    }

    if (user.role === Roles.dropshipper) {
      return this.findByOwner(user.id);
    }

    if (user.role === Roles.customer) {
      const row = await this.usersRepository.findOne({
        where: { id: user.id },
        select: { id: true, storeId: true },
      });

      if (!row?.storeId) {
        // Покупець без прив'язки не має бачити чужий магазин: краще
        // явна помилка, ніж мовчазний перехід у перший магазин із БД.
        return null;
      }

      const store = await this.getById(row.storeId);

      return store?.isActive ? store : null;
    }

    // Адмін бачить усі магазини і перемикається між ними вручну;
    // постачальник зберігає прев'ю через магазин за замовчуванням.
    if (user.role === Roles.admin) {
      return null;
    }

    return this.getDefault();
  }

  async markupFor(user?: StoreViewer): Promise<number> {
    const store = await this.resolveForUser(user);

    return normalizeMarkup(store?.markupPercent ?? DEFAULT_MARKUP_PERCENT);
  }

  async markupForUserId(userId: string): Promise<number> {
    const context = await this.contextForUserId(userId);
    return context.markupPercent;
  }

  /** Націнка + правила + чи можна показувати оптові ціни (для кошика). */
  async contextForUserId(userId: string): Promise<{
    markupPercent: number;
    markupRules: MarkupRule[] | null;
    canSeeWholesale: boolean;
    storeId: string | null;
  }> {
    const user = await this.usersRepository.findOne({
      where: { id: userId },
      select: { id: true, role: true, storeId: true, isApproved: true },
    });

    const store = await this.resolveForUser(user ?? { id: userId });
    const isPendingDropshipper =
      user?.role === Roles.dropshipper && user.isApproved === false;
    const canSeeWholesale =
      !isPendingDropshipper &&
      (user?.role === Roles.dropshipper ||
        user?.role === Roles.supplier ||
        user?.role === Roles.admin);

    return {
      markupPercent: normalizeMarkup(
        store?.markupPercent ?? DEFAULT_MARKUP_PERCENT,
      ),
      markupRules: store?.markupRules ?? null,
      canSeeWholesale,
      storeId: store?.id ?? null,
    };
  }

  /** Створює магазин для дропшипера (при схваленні заявки або в seed). */
  async getOrCreateForOwner(owner: User): Promise<Store> {
    const existing = await this.findByOwner(owner.id);

    if (existing) {
      return existing;
    }

    const base = slugify(owner.name || owner.email.split('@')[0], 'store');
    let slug = base;
    let suffix = 1;

    while ((await this.storesRepository.count({ where: { slug } })) > 0) {
      suffix += 1;
      slug = `${base}-${suffix}`;
    }

    const store = this.storesRepository.create({
      ownerId: owner.id,
      name: `${owner.name} Store`,
      slug,
      description: null,
      markupPercent: DEFAULT_MARKUP_PERCENT,
      publicToken: randomBytes(12).toString('hex'),
      isActive: true,
    });

    return this.storesRepository.save(store);
  }

  async updateForOwner(ownerId: string, dto: UpdateStoreDto): Promise<Store> {
    const store = await this.findByOwner(ownerId);

    if (!store) {
      throw new NotFoundException('У вас ще немає магазину');
    }

    if (dto.name !== undefined) {
      const name = dto.name.trim();

      if (name.length < 2) {
        throw new BadRequestException('Назва магазину занадто коротка');
      }

      store.name = name;
    }

    if (dto.description !== undefined) {
      store.description = dto.description?.trim() || null;
    }

    if (dto.markupPercent !== undefined) {
      const markup = Number(dto.markupPercent);

      if (!Number.isFinite(markup) || markup < 0 || markup > MAX_MARKUP_PERCENT) {
        throw new BadRequestException(
          `Націнка має бути від 0 до ${MAX_MARKUP_PERCENT}%`,
        );
      }

      store.markupPercent = Math.round(markup * 100) / 100;
    }

    if (dto.markupRules !== undefined) {
      store.markupRules =
        dto.markupRules === null ? null : this.normalizeRules(dto.markupRules);
    }

    if (dto.isActive !== undefined) {
      store.isActive = dto.isActive;
    }

    return this.storesRepository.save(store);
  }

  /**
   * Перевіряє та впорядковує правила націнки.
   *
   * Правила зберігаються відсортованими за minPrice, межі включні,
   * перетини заборонені — інакше незрозуміло, яка націнка виграє.
   */
  private normalizeRules(rules: MarkupRuleDto[]): MarkupRule[] {
    const normalized = rules.map((rule, index) => {
      const minPrice = Number(rule.minPrice);
      const markupPercent = Number(rule.markupPercent);
      const maxPrice =
        rule.maxPrice === null || rule.maxPrice === undefined
          ? null
          : Number(rule.maxPrice);

      if (!Number.isFinite(minPrice) || minPrice < 0) {
        throw new BadRequestException(
          `Правило ${index + 1}: мінімальна ціна має бути додатним числом`,
        );
      }

      if (
        !Number.isFinite(markupPercent) ||
        markupPercent < 0 ||
        markupPercent > MAX_MARKUP_PERCENT
      ) {
        throw new BadRequestException(
          `Правило ${index + 1}: націнка має бути від 0 до ${MAX_MARKUP_PERCENT}%`,
        );
      }

      if (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice <= minPrice)) {
        throw new BadRequestException(
          `Правило ${index + 1}: максимальна ціна має бути більшою за мінімальну`,
        );
      }

      return {
        minPrice: Math.round(minPrice * 100) / 100,
        maxPrice:
          maxPrice === null ? null : Math.round(maxPrice * 100) / 100,
        markupPercent: Math.round(markupPercent * 100) / 100,
      };
    });

    normalized.sort((a, b) => a.minPrice - b.minPrice);

    for (let index = 1; index < normalized.length; index += 1) {
      const previous = normalized[index - 1];
      const current = normalized[index];

      if (previous.maxPrice === null) {
        throw new BadRequestException(
          'Правило без верхньої межі має бути останнім',
        );
      }

      if (current.minPrice <= previous.maxPrice) {
        throw new BadRequestException(
          'Діапазони правил не повинні перетинатися',
        );
      }
    }

    return normalized;
  }

  /** Дані для сторінки налаштувань магазину в застосунку. */
  async findMine(ownerId: string) {
    const store = await this.findByOwner(ownerId);

    if (!store) {
      throw new NotFoundException('У вас ще немає магазину');
    }

    const orders = this.dataSource.getRepository(Order);
    const products = this.dataSource.getRepository(Product);

    const [ordersCount, profitRow, catalogSize] = await Promise.all([
      orders.count({ where: { dropshipperId: ownerId } }),
      orders
        .createQueryBuilder('order')
        .select('COALESCE(SUM(order.profit), 0)', 'value')
        .where('order.dropshipperId = :ownerId', { ownerId })
        .getRawOne<{ value: string }>(),
      products.count({ where: { isActive: true } }),
    ]);

    return {
      ...store,
      stats: {
        ordersCount,
        profit: Number(profitRow?.value ?? 0),
        catalogSize,
      },
    };
  }

  async list(): Promise<Store[]> {
    return this.storesRepository.find({
      relations: { owner: true },
      order: { createdAt: 'DESC' },
    });
  }

  findActiveBySlug(slug: string): Promise<Store | null> {
    return this.storesRepository.findOne({
      where: { slug, isActive: true },
      relations: { owner: true },
    });
  }

  /**
   * Самовідновлення схеми на старому файлі БД (до появи магазинів):
   *  1. кожному схваленому дропшиперу — магазин;
   *  2. історичним замовленням — атрибуція магазину.
   *
   * Покупців без store_id тут свідомо НЕ прив'язуємо: саме це раніше
   * «кидало» нових клієнтів у перший магазин із БД. Прив'язка покупця
   * тепер відбувається лише під час реєстрації за посиланням магазину.
   */
  async ensureSetup(): Promise<{
    created: number;
    assigned: number;
    backfilled: number;
  }> {
    const dropshippers = await this.usersRepository.find({
      where: { role: Roles.dropshipper, isApproved: true },
      order: { createdAt: 'ASC' },
    });

    let created = 0;

    for (const dropshipper of dropshippers) {
      const exists = await this.findByOwner(dropshipper.id);

      if (!exists) {
        await this.getOrCreateForOwner(dropshipper);
        created += 1;
      }
    }

    const defaultStore = await this.getDefault();

    if (created) {
      this.logger.log(`Stores: created ${created} for approved dropshippers`);
    }

    // Історичні замовлення (створені до появи магазинів) не мають
    // атрибуції. Прив'язуємо їх до магазину покупця/дропшипера, щоб
    // панелі адміна й дропшипера показували однакові цифри.
    const orders = this.dataSource.getRepository(Order);
    const legacy = await orders
      .createQueryBuilder('order')
      .where('order.storeId IS NULL')
      .getMany();

    let backfilled = 0;

    for (const order of legacy) {
      let store: Store | null = null;

      if (order.placedById) {
        const placedBy = await this.usersRepository.findOne({
          where: { id: order.placedById },
          select: { id: true, role: true, storeId: true },
        });

        if (placedBy?.role === Roles.dropshipper) {
          store = await this.findByOwner(placedBy.id);
        } else if (placedBy?.storeId) {
          store = await this.getById(placedBy.storeId);
        }
      }

      store = store ?? defaultStore;

      if (!store) {
        continue;
      }

      order.storeId = store.id;
      order.dropshipperId = order.dropshipperId ?? store.ownerId;

      await orders.save(order);
      backfilled += 1;
    }

    if (backfilled) {
      this.logger.log(`Orders: backfilled store attribution ${backfilled}`);
    }

    return { created, assigned: 0, backfilled };
  }
}
