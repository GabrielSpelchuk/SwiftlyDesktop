import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  FindOptionsWhere,
  In,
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
import { StoreProductsService } from '../store-products/store-products.service';
import { Roles } from '../utils/roles';
import {
  DEFAULT_MARKUP_PERCENT,
  normalizeMarkup,
  resolveRetailPriceFor,
} from '../utils/pricing';
import type { MarkupRule } from '../utils/pricing';
import type { AuthUser } from '../common/decorators/current-user.decorator';

/**
 * What exactly the viewer sees in the catalog.
 *
 * Retail price is never stored - it is always calculated from supplier
 * wholesale price and store markup. Therefore supplier cannot physically
 * "sell directly" at their price: retail is determined by dropshipper.
 */
export interface ProductViewer {
  canSeeWholesale: boolean;
  canSeeSupplier: boolean;
  /** true for roles that should see retail price (customer, dropshipper, admin). supplier = false. */
  canSeeRetail: boolean;
  markupPercent: number;
  markupRules: MarkupRule[] | null;
  role?: Roles;
}

export type ProductView = Product & { retailPrice?: number };

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    @InjectRepository(CartItem)
    private readonly cartItemsRepository: Repository<CartItem>,
    private readonly storesService: StoresService,
    private readonly storeProductsService: StoreProductsService,
  ) {}

  async viewerFor(
    user?: AuthUser,
    options?: { storeId?: string },
  ): Promise<ProductViewer & { storeId?: string }> {
    const role = user?.role;
    // Pending dropshipper sees only retail prices, like regular customer.
    const isPendingDropshipper =
      role === Roles.dropshipper && user?.isApproved === false;
    const canSeeWholesale =
      !isPendingDropshipper &&
      (role === Roles.dropshipper ||
        role === Roles.supplier ||
        role === Roles.admin);

    // Retail price visible to everyone EXCEPT supplier.
    // Guest, customer, dropshipper, admin - all see retail.
    const canSeeRetail = role !== Roles.supplier;

    // Адмін може переглядати каталог конкретного магазину: у цьому разі
    // беремо націнку та правила саме цього магазину, а не дефолтні.
    const store =
      options?.storeId && role === Roles.admin
        ? await this.storesService.getById(options.storeId)
        : await this.storesService.resolveForUser(user);
    const markupPercent = normalizeMarkup(
      store?.markupPercent ?? DEFAULT_MARKUP_PERCENT,
    );

    return {
      canSeeWholesale,
      canSeeRetail,
      // Customer doesn't see who dropshipper buys from.
      canSeeSupplier: canSeeWholesale,
      markupPercent,
      markupRules: store?.markupRules ?? null,
      storeId: store?.id,
      role: role as Roles | undefined,
    };
  }

  private toView(product: Product, viewer: ProductViewer, overrideRetailPrice?: number): ProductView {
    const view: ProductView = {
      ...product,
    };

    // Retail price only for roles that should see it
    if (viewer.canSeeRetail) {
      view.retailPrice = overrideRetailPrice ?? resolveRetailPriceFor(
        product.wholesalePrice,
        viewer.markupPercent,
        viewer.markupRules,
      );
    }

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

  async findAll(query: GetProductQueryDto, viewer: ProductViewer & { storeId?: string }) {
    const { categoryId, minPrice, maxPrice, search, limit, page, storeId } = query;

    const where: FindOptionsWhere<Product> = { isActive: true };

    // If dropshipper with store - show only assigned supplier products
    // Admin can optionally filter by storeId
    const effectiveStoreId = viewer.storeId || (viewer.canSeeWholesale && viewer.role === Roles.admin ? storeId : undefined);
    let assignedLinks: import('../store-products/entities/store-product.entity').StoreProduct[] = [];
    let assignedIds: string[] = [];

    if (effectiveStoreId) {
      assignedLinks = await this.storeProductsService.findAssignedForStore(effectiveStoreId);
      assignedIds = assignedLinks.map((l) => l.productId);

      if (assignedIds.length === 0) {
        // Store is empty - return empty result
        return {
          products: [],
          total: 0,
          page,
          limit,
          totalPages: 0,
        };
      }

      where.id = In(assignedIds);
    }

    if (categoryId) {
      where.categoryId = categoryId;
    }

    if (search) {
      // SQLite: LIKE is case-insensitive for Latin, so ILike (Postgres-specific) not needed.
      where.name = Like(`%${search}%`);
    }

    // Price filter comes in retail prices, but DB stores wholesale.
    // If store has markup rules, no single multiplier exists -
    // so filter in memory after calculating retail price.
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

    // Map retailPrice from StoreProduct (if dropshipper set fixed price)
    const retailPriceMap = new Map<string, number>();
    for (const link of assignedLinks) {
      if (link.retailPrice !== null) {
        retailPriceMap.set(link.productId, Number(link.retailPrice));
      }
    }

    let products = rows.map((product) => this.toView(product, viewer, retailPriceMap.get(product.id)));

    // In-memory price filter (for both product types)
    // For supplier retailPrice may be undefined - filter by wholesalePrice
    if (filterInMemory) {
      products = products.filter(
        (product) => {
          const price = product.retailPrice ?? product.wholesalePrice;
          return (
            (!hasMin || price >= (minPrice as number)) &&
            (!hasMax || price <= (maxPrice as number))
          );
        },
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

    // Без фільтрації в пам'яті БД уже застосувала take/skip, а total
    // повертає кількість УСІХ збігів. Раніше тут брали products.length,
    // тому total ніколи не перевищував limit і пагінація не працювала.
    return {
      products,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findById(
    id: string,
    viewer: ProductViewer & { storeId?: string },
  ): Promise<ProductView> {
    const product = await this.productsRepository.findOne({
      where: { id, isActive: true },
      relations: { category: true, supplier: true },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID ${id} not found`);
    }

    // У картці каталогу фіксована ціна магазину має приоритет над
    // націнкою. На сторінці товару рахували лише націнку, тому ціна
    // відрізнялася від тієї, яку бачив покупець у каталозі.
    let fixedRetailPrice: number | undefined;
    if (viewer.storeId) {
      const storePrice = await this.storeProductsService.getRetailPriceForStore(
        viewer.storeId,
        product.id,
      );
      if (storePrice !== null) {
        fixedRetailPrice = storePrice;
      }
    }

    return this.toView(product, viewer, fixedRetailPrice);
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

  /** SKU unique per supplier (for price imports). */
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
      throw new BadRequestException('Product with this SKU already exists');
    }
  }

  async remove(id: string, supplierId: string): Promise<void> {
    const product = await this.productsRepository.findOne({
      where: { id, supplierId },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    // Soft delete: isActive = false, not remove().
    //
    // Hard delete would fail with 500 if product was in cart
    // (FK on cart_items.product_id) or order history
    // (FK on order_items.product_id). Cannot destroy order history
    // - it's a financial document.
    //
    // isActive already exists in entity, and all catalog queries
    // filter where: { isActive: true }, so product just disappears
    // from storefront but remains in DB.
    product.isActive = false;

    await this.productsRepository.save(product);

    // Cart is ephemeral - can clean up without consequences.
    await this.cartItemsRepository.delete({ productId: id });
  }
}