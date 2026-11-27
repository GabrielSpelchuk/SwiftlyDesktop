import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { StoreProduct } from './entities/store-product.entity';
import { Product } from '../products/entities/product.entity';
import { Store } from '../stores/entities/store.entity';
import { Roles } from '../utils/roles';
import type { AuthUser } from '../common/decorators/current-user.decorator';

export interface AssignProductsDto {
  productIds: string[];
  virtualStock?: number;
  incomingStock?: number; // Очікуваний надходження
  retailPrice?: number; // Опціонально: дропшипер може задати фіксовану роздрібну ціну
  reorderPoint?: number; // Точка повторного замовлення
}

export interface UpdateVirtualStockDto {
  virtualStock?: number;
  incomingStock?: number; // Очікуваний надходження
  retailPrice?: number | null; // Опціонально: оновити фіксовану ціну (null — прибрати)
  reorderPoint?: number; // Точка повторного замовлення
}

/** Безпечно приводить значення з тіла запиту до невід'ємного цілого. */
function toNonNegativeInt(value: unknown): number {
  const parsed = Number(value);

  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;
}

@Injectable()
export class StoreProductsService {
  constructor(
    @InjectRepository(StoreProduct)
    private readonly storeProductRepo: Repository<StoreProduct>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    @InjectRepository(Store)
    private readonly storeRepo: Repository<Store>,
  ) {}

  /** Перевірити, що користувач має право керувати магазином. */
  async assertStoreAccess(storeId: string, user: AuthUser): Promise<void> {
    if (user.role === Roles.admin) {
      return;
    }

    const store = await this.storeRepo.findOne({ where: { id: storeId } });

    if (!store || store.ownerId !== user.id) {
      throw new ForbiddenException('Це не ваш магазин');
    }
  }

  /** Отримати всі товари, призначені магазину (для каталогу дропшипера/вітрини). */
  async findAssignedForStore(storeId: string): Promise<StoreProduct[]> {
    return this.storeProductRepo.find({
      where: { storeId, isActive: true },
      relations: { product: { category: true, supplier: true } },
      order: { createdAt: 'DESC' },
    });
  }

  /** Перевірити, чи товар призначений магазину. */
  async isAssigned(storeId: string, productId: string): Promise<boolean> {
    const count = await this.storeProductRepo.count({
      where: { storeId, productId, isActive: true },
    });
    return count > 0;
  }

  /** Призначити товари магазину (drop-shipper вибирає що продавати). */
  async assignProducts(
    storeId: string,
    dto: AssignProductsDto,
    user: AuthUser,
  ): Promise<StoreProduct[]> {
    const store = await this.storeRepo.findOne({ where: { id: storeId } });
    if (!store) {
      throw new NotFoundException('Магазин не знайдено');
    }
    if (store.ownerId !== user.id) {
      throw new BadRequestException('Це не ваш магазин');
    }

    if (!dto.productIds?.length) {
      throw new BadRequestException('Список товарів порожній');
    }

    const products = await this.productRepo.find({
      where: { id: In(dto.productIds), isActive: true },
    });

    if (products.length !== dto.productIds.length) {
      throw new NotFoundException('Деякі товари не знайдено або неактивні');
    }

    const results: StoreProduct[] = [];

    for (const product of products) {
      let link = await this.storeProductRepo.findOne({
        where: { storeId, productId: product.id },
      });

      if (link) {
        link.isActive = true;
        link.virtualStock = dto.virtualStock ?? link.virtualStock;
        link.incomingStock = dto.incomingStock ?? link.incomingStock;
        link.reorderPoint = dto.reorderPoint ?? link.reorderPoint;
        if (dto.retailPrice !== undefined) {
          link.retailPrice = dto.retailPrice;
        }
      } else {
        link = this.storeProductRepo.create({
          storeId,
          productId: product.id,
          // Стартовий віртуальний залишок дорівнює залишку постачальника,
          // інакше щойно доданий товар неможливо продати (0 → недоступний).
          virtualStock: dto.virtualStock ?? product.stock ?? 0,
          incomingStock: dto.incomingStock ?? 0,
          reorderPoint: dto.reorderPoint ?? 0,
          retailPrice: dto.retailPrice ?? null,
          isActive: true,
        });
      }
      results.push(await this.storeProductRepo.save(link));
    }

    return results;
  }

  /** Оновити віртуальний залишок, очікуваний надходження, точку замовлення та/або фіксовану ціну. */
  async updateVirtualStock(
    storeId: string,
    productId: string,
    dto: UpdateVirtualStockDto,
    user: AuthUser,
  ): Promise<StoreProduct> {
    const store = await this.storeRepo.findOne({ where: { id: storeId } });
    if (!store || store.ownerId !== user.id) {
      throw new BadRequestException('Це не ваш магазин');
    }

    const link = await this.storeProductRepo.findOne({
      where: { storeId, productId, isActive: true },
    });

    if (!link) {
      throw new NotFoundException('Товар не призначено цьому магазину');
    }

    if (dto.virtualStock !== undefined) {
      link.virtualStock = toNonNegativeInt(dto.virtualStock);
    }
    if (dto.incomingStock !== undefined) {
      link.incomingStock = toNonNegativeInt(dto.incomingStock);
    }
    if (dto.reorderPoint !== undefined) {
      link.reorderPoint = toNonNegativeInt(dto.reorderPoint);
    }
    if (dto.retailPrice !== undefined) {
      const price = dto.retailPrice === null ? null : Number(dto.retailPrice);
      link.retailPrice = price !== null && Number.isFinite(price) ? Math.max(0, price) : null;
    }
    return this.storeProductRepo.save(link);
  }

  /** Приховати товар у магазині (м'яке видалення зв'язку). */
  async unassignProduct(
    storeId: string,
    productId: string,
    user: AuthUser,
  ): Promise<void> {
    const store = await this.storeRepo.findOne({ where: { id: storeId } });
    if (!store || store.ownerId !== user.id) {
      throw new BadRequestException('Це не ваш магазин');
    }

    const link = await this.storeProductRepo.findOne({
      where: { storeId, productId, isActive: true },
    });

    if (!link) {
      throw new NotFoundException('Товар не призначено цьому магазину');
    }

    link.isActive = false;
    await this.storeProductRepo.save(link);
  }

  /** Отримати доступні для призначення товари (активні, яких ще немає в магазині). */
  async getAvailableForAssignment(storeId: string): Promise<Product[]> {
    const assignedIds = await this.storeProductRepo
      .createQueryBuilder('sp')
      .select('sp.productId')
      .where('sp.storeId = :storeId', { storeId })
      .andWhere('sp.isActive = true')
      .getRawMany();

    const assignedIdSet = new Set(assignedIds.map((r) => r.productId));

    const allProducts = await this.productRepo.find({
      where: { isActive: true },
      relations: { category: true, supplier: true },
      order: { createdAt: 'DESC' },
    });

    return allProducts.filter((p) => !assignedIdSet.has(p.id));
  }

  /**
   * Фіксована роздрібна ціна товару в магазині.
   * null — ціна не задана, її треба рахувати від націнки магазину.
   */
  async getRetailPriceForStore(
    storeId: string,
    productId: string,
  ): Promise<number | null> {
    const link = await this.storeProductRepo.findOne({
      where: { storeId, productId, isActive: true },
    });

    return link?.retailPrice !== null && link?.retailPrice !== undefined
      ? Number(link.retailPrice)
      : null;
  }

  /** Перевірити наявність товару для замовлення (віртуальний stock + перевірка постачальника). */
  async checkAvailability(
    storeId: string,
    productId: string,
    quantity: number,
  ): Promise<{
    available: boolean;
    virtualStock: number;
    supplierStock?: number;
    retailPrice: number | null;
  }> {
    const link = await this.storeProductRepo.findOne({
      where: { storeId, productId, isActive: true },
      relations: { product: true },
    });

    if (!link) {
      return { available: false, virtualStock: 0, retailPrice: null };
    }

    const supplierStock = link.product?.stock ?? 0;

    return {
      available: link.virtualStock >= quantity,
      virtualStock: link.virtualStock,
      supplierStock,
      retailPrice: link.retailPrice !== null ? Number(link.retailPrice) : null,
    };
  }

  /** Зменшити віртуальний залишок при замовленні. */
  async decrementVirtualStock(
    storeId: string,
    items: Array<{ productId: string; quantity: number }>,
  ): Promise<void> {
    for (const item of items) {
      await this.storeProductRepo
        .createQueryBuilder()
        .update(StoreProduct)
        .set({
          virtualStock: () =>
            `CASE WHEN virtual_stock >= ${item.quantity} THEN virtual_stock - ${item.quantity} ELSE 0 END`,
        })
        .where('storeId = :storeId', { storeId })
        .andWhere('productId = :productId', { productId: item.productId })
        .execute();
    }
  }

  /**
   * Повернути віртуальний залишок магазину (скасування клієнтського
   * замовлення). Використовується лише для B2C: при створенні такого
   * замовлення зменшується саме virtual_stock, а не stock постачальника.
   */
  async incrementVirtualStock(
    storeId: string,
    items: Array<{ productId: string; quantity: number }>,
  ): Promise<void> {
    for (const item of items) {
      await this.storeProductRepo
        .createQueryBuilder()
        .update(StoreProduct)
        .set({ virtualStock: () => `virtual_stock + ${item.quantity}` })
        .where('storeId = :storeId', { storeId })
        .andWhere('productId = :productId', { productId: item.productId })
        .execute();
    }
  }

  /** Підтвердити отримання товару: incomingStock -> virtualStock (при SHIPPED/DELIVERED B2B). */
  async confirmReceipt(
    storeId: string,
    items: Array<{ productId: string; quantity: number }>,
  ): Promise<void> {
    for (const item of items) {
      await this.storeProductRepo
        .createQueryBuilder()
        .update(StoreProduct)
        .set({
          virtualStock: () => `virtual_stock + ${item.quantity}`,
          incomingStock: () =>
            `CASE WHEN incoming_stock >= ${item.quantity} THEN incoming_stock - ${item.quantity} ELSE 0 END`,
        })
        .where('storeId = :storeId', { storeId })
        .andWhere('productId = :productId', { productId: item.productId })
        .execute();
    }
  }

  /** Перевірити чи впав virtualStock нижче reorderPoint і повернути список таких товарів. */
  async checkReorderPoint(storeId: string): Promise<
    Array<{
      productId: string;
      productName: string;
      virtualStock: number;
      reorderPoint: number;
    }>
  > {
    const links = await this.storeProductRepo
      .createQueryBuilder('sp')
      .leftJoinAndSelect('sp.product', 'p')
      .where('sp.storeId = :storeId', { storeId })
      .andWhere('sp.isActive = true')
      .andWhere('sp.reorderPoint > 0')
      .andWhere('sp.virtualStock <= sp.reorderPoint')
      .select(['sp.productId', 'p.name', 'sp.virtualStock', 'sp.reorderPoint'])
      .getRawMany();

    return links.map((l) => ({
      productId: l.sp_productId,
      productName: l.p_name,
      virtualStock: l.sp_virtualStock,
      reorderPoint: l.sp_reorderPoint,
    }));
  }
}