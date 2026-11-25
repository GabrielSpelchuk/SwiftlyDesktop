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
import { OwnProductsService } from '../own-products/own-products.service';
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
  /** true для ролей, які мають бачити роздрібну ціну (customer, dropshipper, admin). supplier — false. */
  canSeeRetail: boolean;
  markupPercent: number;
  markupRules: MarkupRule[] | null;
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
    private readonly ownProductsService: OwnProductsService,
  ) {}

  async viewerFor(user?: AuthUser): Promise<ProductViewer & { storeId?: string }> {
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

    // Роздрібна ціна бачать усі, КРІМ постачальника.
    // Гість, покупець, дропшипер, адмін — всі бачать роздріб.
    const canSeeRetail = role !== Roles.supplier;

    const store = await this.storesService.resolveForUser(user);
    const markupPercent = normalizeMarkup(
      store?.markupPercent ?? DEFAULT_MARKUP_PERCENT,
    );

    return {
      canSeeWholesale,
      canSeeRetail,
      // Покупець не бачить, у кого саме закуповується дропшипер.
      canSeeSupplier: canSeeWholesale,
      markupPercent,
      markupRules: store?.markupRules ?? null,
      storeId: store?.id,
    };
  }

  private toView(product: Product, viewer: ProductViewer, overrideRetailPrice?: number): ProductView {
    const view: ProductView = {
      ...product,
    };

    // Роздрібна ціна тільки для ролей, які її мають бачити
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

  private toOwnProductView(ownProduct: import('../own-products/entities/own-product.entity').OwnProduct, viewer: ProductViewer): ProductView {
    // Власні товари не мають wholesalePrice/суплайера — показуємо тільки retailPrice
    // wholesalePrice ставимо = retailPrice (прибуток дропшипера = повна ціна)
    // supplierId ставимо порожній рядок (Product вимагає string)
    // supplier: фіктивний об'єкт (Product вимагає User)
    const dummySupplier = { id: '', email: '', name: 'Own Product' } as any;
    const view: ProductView = {
      id: ownProduct.id,
      name: ownProduct.name,
      description: ownProduct.description,
      retailPrice: ownProduct.retailPrice,
      wholesalePrice: ownProduct.retailPrice,
      supplier: dummySupplier,
      supplierId: '',
      categoryId: ownProduct.categoryId,
      images: ownProduct.images,
      sku: ownProduct.sku,
      stock: ownProduct.stock,
      isActive: ownProduct.isActive,
      createdAt: ownProduct.createdAt,
      updatedAt: ownProduct.updatedAt,
      category: ownProduct.category,
      orderItems: [],
      cartItems: [],
    } as ProductView;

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
    const { categoryId, minPrice, maxPrice, search, limit, page } = query;

    const where: FindOptionsWhere<Product> = { isActive: true };

    // Якщо це дропшипер з магазином — показуємо лише призначені товари постачальників
    let assignedLinks: import('../store-products/entities/store-product.entity').StoreProduct[] = [];
    let assignedIds: string[] = [];
    let ownProducts: import('../own-products/entities/own-product.entity').OwnProduct[] = [];

    if (viewer.storeId) {
      assignedLinks = await this.storeProductsService.findAssignedForStore(viewer.storeId);
      assignedIds = assignedLinks.map((l) => l.productId);

      // Власні товари дропшипера
      ownProducts = await this.ownProductsService.findActiveForStore(viewer.storeId);

      if (assignedIds.length === 0 && ownProducts.length === 0) {
        // Магазин порожній — повертаємо пустий результат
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

    // Мапа retailPrice з StoreProduct (якщо дропшипер задав фіксовану ціну)
    const retailPriceMap = new Map<string, number>();
    for (const link of assignedLinks) {
      if (link.retailPrice !== null) {
        retailPriceMap.set(link.productId, Number(link.retailPrice));
      }
    }

    let products = rows.map((product) => this.toView(product, viewer, retailPriceMap.get(product.id)));

    // Додаємо власні товари
    if (viewer.storeId) {
      for (const own of ownProducts) {
        // Фільтр категорії
        if (categoryId && own.categoryId !== categoryId) continue;
        // Фільтр пошуку
        if (search && !own.name.toLowerCase().includes(search.toLowerCase())) continue;
        products.push(this.toOwnProductView(own, viewer));
      }
    }

    // Фільтр ціни в пам'яті (для обох типів товарів)
    // Для поставщика retailPrice може бути undefined — фільтруємо за wholesalePrice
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
    }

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

  async findById(id: string, viewer: ProductViewer): Promise<ProductView> {
    // Спочатку шукаємо в Product (постачальника)
    const product = await this.productsRepository.findOne({
      where: { id, isActive: true },
      relations: { category: true, supplier: true },
    });

    if (product) {
      return this.toView(product, viewer);
    }

    // Якщо не знайшли — шукаємо в OwnProduct (власні товари дропшиперів)
    const ownProduct = await this.ownProductsService.findById(id);
    if (ownProduct) {
      return this.toOwnProductView(ownProduct, viewer);
    }

    throw new NotFoundException(`Product with ID ${id} not found`);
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
