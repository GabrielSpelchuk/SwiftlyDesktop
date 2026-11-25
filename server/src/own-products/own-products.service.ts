import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { OwnProduct } from './entities/own-product.entity';
import { Store } from '../stores/entities/store.entity';
import { Category } from '../categories/entities/category.entity';
import { Roles } from '../utils/roles';
import type { AuthUser } from '../common/decorators/current-user.decorator';

/** Знайти ID магазину за ID власника (дропшипера). */
async function findStoreIdByOwner(storeRepo: Repository<Store>, ownerId: string): Promise<string> {
  const store = await storeRepo.findOne({ where: { ownerId }, select: { id: true } });
  if (!store) {
    throw new NotFoundException('Магазин не знайдено');
  }
  return store.id;
}

export interface CreateOwnProductDto {
  name: string;
  description?: string;
  retailPrice: number;
  stock?: number;
  categoryId?: string;
  images?: string[];
  sku?: string;
}

export interface UpdateOwnProductDto {
  name?: string;
  description?: string;
  retailPrice?: number;
  stock?: number;
  categoryId?: string;
  images?: string[];
  sku?: string;
  isActive?: boolean;
}

@Injectable()
export class OwnProductsService {
  constructor(
    @InjectRepository(OwnProduct)
    private readonly ownProductRepo: Repository<OwnProduct>,
    @InjectRepository(Store)
    private readonly storeRepo: Repository<Store>,
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
  ) {}

  /** Отримати всі власні товари магазину (для панелі дропшипера). */
  async findAllForStore(storeId: string): Promise<OwnProduct[]> {
    return this.ownProductRepo.find({
      where: { storeId },
      relations: { category: true },
      order: { createdAt: 'DESC' },
    });
  }

  /** Отримати власні товари поточного дропшипера (знаходить магазин за user.id). */
  async findAllForCurrentUser(userId: string): Promise<OwnProduct[]> {
    const storeId = await findStoreIdByOwner(this.storeRepo, userId);
    return this.findAllForStore(storeId);
  }

  /** Отримати активні власні товари поточного дропшипера (для каталогу). */
  async findActiveForCurrentUser(userId: string): Promise<OwnProduct[]> {
    const storeId = await findStoreIdByOwner(this.storeRepo, userId);
    return this.findActiveForStore(storeId);
  }

  /** Отримати активні власні товари для каталогу/вітрини. */
  async findActiveForStore(storeId: string): Promise<OwnProduct[]> {
    return this.ownProductRepo.find({
      where: { storeId, isActive: true },
      relations: { category: true },
      order: { createdAt: 'DESC' },
    });
  }

  /** Знайти власний товар за ID (для публічного каталогу/сторінки товару). */
  async findById(id: string): Promise<OwnProduct | null> {
    return this.ownProductRepo.findOne({
      where: { id, isActive: true },
      relations: { category: true },
    });
  }

  /** Створити власний товар. */
  async create(
    storeId: string,
    dto: CreateOwnProductDto,
    user: AuthUser,
  ): Promise<OwnProduct> {
    const store = await this.storeRepo.findOne({ where: { id: storeId } });
    if (!store) {
      throw new NotFoundException('Магазин не знайдено');
    }
    if (store.ownerId !== user.id) {
      throw new BadRequestException('Це не ваш магазин');
    }

    if (dto.categoryId) {
      const category = await this.categoryRepo.findOne({
        where: { id: dto.categoryId },
      });
      if (!category) {
        throw new NotFoundException('Категорія не знайдена');
      }
    }

    // SKU унікальний в межах магазину
    if (dto.sku) {
      const exists = await this.ownProductRepo.findOne({
        where: { storeId, sku: dto.sku },
      });
      if (exists) {
        throw new BadRequestException('Товар з таким SKU вже існує в магазині');
      }
    }

    const product = this.ownProductRepo.create({
      storeId,
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      retailPrice: dto.retailPrice,
      stock: dto.stock ?? 0,
      categoryId: dto.categoryId ?? null,
      images: dto.images?.length ? dto.images : null,
      sku: dto.sku?.trim() || null,
      isActive: true,
    });

    return this.ownProductRepo.save(product);
  }

  /** Оновити власний товар. */
  async update(
    storeId: string,
    productId: string,
    dto: UpdateOwnProductDto,
    user: AuthUser,
  ): Promise<OwnProduct> {
    const store = await this.storeRepo.findOne({ where: { id: storeId } });
    if (!store || store.ownerId !== user.id) {
      throw new BadRequestException('Це не ваш магазин');
    }

    const product = await this.ownProductRepo.findOne({
      where: { id: productId, storeId },
    });

    if (!product) {
      throw new NotFoundException('Товар не знайдено');
    }

    if (dto.categoryId) {
      const category = await this.categoryRepo.findOne({
        where: { id: dto.categoryId },
      });
      if (!category) {
        throw new NotFoundException('Категорія не знайдена');
      }
    }

    if (dto.sku !== undefined && dto.sku !== product.sku) {
      const exists = await this.ownProductRepo.findOne({
        where: { storeId, sku: dto.sku },
      });
      if (exists) {
        throw new BadRequestException('Товар з таким SKU вже існує в магазині');
      }
    }

    Object.assign(product, dto);
    if (dto.name) product.name = dto.name.trim();
    if (dto.description !== undefined) product.description = dto.description?.trim() || null;
    if (dto.sku !== undefined) product.sku = dto.sku?.trim() || null;

    return this.ownProductRepo.save(product);
  }

  /** Видалити (м'яке) власний товар. */
  async remove(storeId: string, productId: string, user: AuthUser): Promise<void> {
    const store = await this.storeRepo.findOne({ where: { id: storeId } });
    if (!store || store.ownerId !== user.id) {
      throw new BadRequestException('Це не ваш магазин');
    }

    const product = await this.ownProductRepo.findOne({
      where: { id: productId, storeId },
    });

    if (!product) {
      throw new NotFoundException('Товар не знайдено');
    }

    product.isActive = false;
    await this.ownProductRepo.save(product);
  }

  /** Перевірити наявність власного товару. */
  async checkAvailability(
    storeId: string,
    productId: string,
    quantity: number,
  ): Promise<{ available: boolean; stock: number }> {
    const product = await this.ownProductRepo.findOne({
      where: { id: productId, storeId, isActive: true },
    });

    if (!product) {
      return { available: false, stock: 0 };
    }

    return {
      available: product.stock >= quantity,
      stock: product.stock,
    };
  }

  /** Зменшити склад власного товару. */
  async decrementStock(
    storeId: string,
    items: Array<{ productId: string; quantity: number }>,
  ): Promise<void> {
    for (const item of items) {
      await this.ownProductRepo
        .createQueryBuilder()
        .update(OwnProduct)
        .set({
          stock: () =>
            `CASE WHEN stock >= ${item.quantity} THEN stock - ${item.quantity} ELSE 0 END`,
        })
        .where('storeId = :storeId', { storeId })
        .andWhere('id = :productId', { productId: item.productId })
        .execute();
    }
  }

  /** Створити власний товар для поточного дропшипера. */
  async createForCurrentUser(
    userId: string,
    dto: CreateOwnProductDto,
    user: AuthUser,
  ): Promise<OwnProduct> {
    const storeId = await findStoreIdByOwner(this.storeRepo, userId);
    return this.create(storeId, dto, user);
  }

  /** Оновити власний товар для поточного дропшипера. */
  async updateForCurrentUser(
    userId: string,
    productId: string,
    dto: UpdateOwnProductDto,
    user: AuthUser,
  ): Promise<OwnProduct> {
    const storeId = await findStoreIdByOwner(this.storeRepo, userId);
    return this.update(storeId, productId, dto, user);
  }

  /** Видалити (м'яке) власний товар для поточного дропшипера. */
  async removeForCurrentUser(
    userId: string,
    productId: string,
    user: AuthUser,
  ): Promise<void> {
    const storeId = await findStoreIdByOwner(this.storeRepo, userId);
    return this.remove(storeId, productId, user);
  }

  /** Перевірити наявність власного товару для поточного дропшипера. */
  async checkAvailabilityForCurrentUser(
    userId: string,
    productId: string,
    quantity: number,
  ): Promise<{ available: boolean; stock: number }> {
    const storeId = await findStoreIdByOwner(this.storeRepo, userId);
    return this.checkAvailability(storeId, productId, quantity);
  }
}