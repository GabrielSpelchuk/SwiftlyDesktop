import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  FindOptionsWhere,
  LessThanOrEqual,
  Like,
  MoreThanOrEqual,
  Repository,
} from 'typeorm';
import { Product } from './entities/product.entity';
import { CartItem } from '../carts/entities/cart-item.entity';
import { User } from '../users/entities/user.entity';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { GetProductQueryDto } from './dto/get-product-query.dto';
import { StoresService } from '../stores/stores.service';
import { Roles } from '../utils/roles';
import {
  DEFAULT_MARKUP_PERCENT,
  normalizeMarkup,
  resolveRetailPriceFor,
} from '../utils/pricing';
import type { MarkupRule } from '../utils/pricing';
import type { AuthUser } from '../common/decorators/current-user.decorator';

/**
 * Що саме бачить відвідувач у каталозі.
 *
 * Роздрібна ціна ніде не зберігається — вона завжди рахується від оптової
 * ціни постачальника та націнки магазину. Через це постачальник фізично
 * не може «продати напряму» за свою ціну: роздріб визначає дропшипер.
 */
export interface ProductViewer {
  canSeeWholesale: boolean;
  canSeeSupplier: boolean;
  markupPercent: number;
  markupRules: MarkupRule[] | null;
}

export type ProductView = Product & { retailPrice: number };

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    @InjectRepository(CartItem)
    private readonly cartItemsRepository: Repository<CartItem>,
    private readonly storesService: StoresService,
  ) {}

  async viewerFor(user?: AuthUser): Promise<ProductViewer> {
    const role = user?.role;
    // Нова заявка дропшипера до схвалення адміністратором бачить лише
    // роздрібні ціни, як звичайний покупець.
    const isPendingDropshipper =
      role === Roles.dropshipper && user?.isApproved === false;
    const canSeeWholesale =
      !isPendingDropshipper &&
      (role === Roles.dropshipper ||
        role === Roles.supplier ||
        role === Roles.admin);

    const store = await this.storesService.resolveForUser(user);
    const markupPercent = normalizeMarkup(
      store?.markupPercent ?? DEFAULT_MARKUP_PERCENT,
    );

    return {
      canSeeWholesale,
      // Покупець не бачить, у кого саме закуповується дропшипер.
      canSeeSupplier: canSeeWholesale,
      markupPercent,
      markupRules: store?.markupRules ?? null,
    };
  }

  private toView(product: Product, viewer: ProductViewer): ProductView {
    const view: ProductView = {
      ...product,
      retailPrice: resolveRetailPriceFor(
        product.wholesalePrice,
        viewer.markupPercent,
        viewer.markupRules,
      ),
    };

    if (!viewer.canSeeWholesale) {
      delete (view as Partial<Product>).wholesalePrice;
    }

    if (!viewer.canSeeSupplier) {
      delete (view as Partial<Product>).supplier;
    }

    return view;
  }

  async create(
    createProductDto: CreateProductDto,
    supplierId: string,
    viewer: ProductViewer,
  ): Promise<ProductView> {
    const sku = createProductDto.sku?.trim() || null;

    await this.assertSkuAvailable(supplierId, sku);

    const product = this.productsRepository.create({
      ...createProductDto,
      sku,
      categoryId: createProductDto.categoryId ?? null,
      supplierId,
    });

    const saved = await this.productsRepository.save(product);

    return this.toView(saved, viewer);
  }

  async findAll(query: GetProductQueryDto, viewer: ProductViewer) {
    const { categoryId, minPrice, maxPrice, search, limit, page } = query;

    const where: FindOptionsWhere<Product> = { isActive: true };

    if (categoryId) {
      where.categoryId = categoryId;
    }

    if (search) {
      // SQLite: LIKE нечутливий до регістру для латиниці, тому ILike
      // (Postgres-специфічний) тут не потрібен.
      where.name = Like(`%${search}%`);
    }

    // Фільтр ціни приходить у роздрібних цінах, а в базі лежить оптова.
    // Якщо в магазині діють правила націнки, єдиного множника немає —
    // тому фільтруємо в пам'яті після обчислення роздрібної ціни.
    const hasMin = Number.isFinite(minPrice);
    const hasMax = Number.isFinite(maxPrice);
    const hasPriceFilter = hasMin || hasMax;
    const hasRules = (viewer.markupRules?.length ?? 0) > 0;
    const filterInMemory = hasPriceFilter && hasRules;

    if (hasPriceFilter && !filterInMemory) {
      const factor = 1 + normalizeMarkup(viewer.markupPercent) / 100;

      if (hasMin && hasMax) {
        where.wholesalePrice = Between(
          (minPrice as number) / factor,
          (maxPrice as number) / factor,
        );
      } else if (hasMin) {
        where.wholesalePrice = MoreThanOrEqual((minPrice as number) / factor);
      } else if (hasMax) {
        where.wholesalePrice = LessThanOrEqual((maxPrice as number) / factor);
      }
    }

    const [rows, total] = await this.productsRepository.findAndCount({
      where,
      relations: { category: true, supplier: true },
      order: { createdAt: 'DESC' },
      take: filterInMemory ? undefined : limit,
      skip: filterInMemory ? undefined : (page - 1) * limit,
    });

    let products = rows.map((product) => this.toView(product, viewer));

    if (filterInMemory) {
      products = products.filter(
        (product) =>
          (!hasMin || product.retailPrice >= (minPrice as number)) &&
          (!hasMax || product.retailPrice <= (maxPrice as number)),
      );

      const filteredTotal = products.length;
      const start = (page - 1) * limit;

      return {
        products: products.slice(start, start + limit),
        total: filteredTotal,
        page,
        limit,
        totalPages: Math.ceil(filteredTotal / limit),
      };
    }

    return {
      products,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findById(id: string, viewer: ProductViewer): Promise<ProductView> {
    const product = await this.productsRepository.findOne({
      where: { id, isActive: true },
      relations: { category: true, supplier: true },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID ${id} not found`);
    }

    return this.toView(product, viewer);
  }

  async findBySupplier(
    supplierId: string,
    viewer: ProductViewer,
  ): Promise<ProductView[]> {
    const rows = await this.productsRepository.find({
      where: { supplierId, isActive: true },
      relations: { category: true, supplier: true },
      order: { createdAt: 'DESC' },
    });

    return rows.map((product) => this.toView(product, viewer));
  }

  async update(
    id: string,
    supplierId: string,
    updateProductDto: UpdateProductDto,
    viewer: ProductViewer,
  ): Promise<ProductView> {
    const product = await this.productsRepository.findOne({
      where: { id, supplierId },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const { categoryId, sku, ...rest } = updateProductDto;

    if (sku !== undefined) {
      const normalized = sku?.trim() || null;

      await this.assertSkuAvailable(supplierId, normalized, id);
      product.sku = normalized;
    }

    Object.assign(product, rest);

    if (categoryId !== undefined) {
      product.categoryId = categoryId || null;
    }

    const saved = await this.productsRepository.save(product);

    return this.toView(saved, viewer);
  }

  /** SKU унікальний у межах одного постачальника (для імпорту прайсів). */
  private async assertSkuAvailable(
    supplierId: string,
    sku: string | null,
    excludeId?: string,
  ): Promise<void> {
    if (!sku) {
      return;
    }

    const query = this.productsRepository
      .createQueryBuilder('product')
      .where('product.supplierId = :supplierId', { supplierId })
      .andWhere('LOWER(product.sku) = LOWER(:sku)', { sku });

    if (excludeId) {
      query.andWhere('product.id != :excludeId', { excludeId });
    }

    if (await query.getExists()) {
      throw new BadRequestException('Товар із таким SKU вже існує');
    }
  }

  async remove(id: string, supplierId: string): Promise<void> {    const product = await this.productsRepository.findOne({
      where: { id, supplierId },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    // М'яке видалення: isActive = false, а не remove().
    //
    // Жорстке видалення падало з 500, якщо товар був у кошику
    // (FK на cart_items.product_id) або в історії замовлень
    // (FK на order_items.product_id). А знищити історію замовлень
    // не можна — це фінансовий документ.
    //
    // isActive вже існує в сутності, і всі запити каталогу
    // фільтрують where: { isActive: true }, тож товар просто
    // зникає з вітрини, але лишається в базі.
    product.isActive = false;

    await this.productsRepository.save(product);

    // Кошик ефемерний — його можна почистити без жодних наслідків.
    await this.cartItemsRepository.delete({ productId: id });
  }
}
