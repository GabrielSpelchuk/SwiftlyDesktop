import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Order } from './entities/order.entity';
import { OrderItem } from '../order-items/entities/order-item.entity';
import { Product } from '../products/entities/product.entity';
import { User } from '../users/entities/user.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { ORDER_SOURCE } from '../utils/orderSource';
import { ORDER_STATUS } from '../utils/orderStatus';
import { Roles } from '../utils/roles';
import { MailService } from '../mail/mail.service';
import { StoresService } from '../stores/stores.service';
import { StoreProductsService } from '../store-products/store-products.service';
import { OwnProductsService } from '../own-products/own-products.service';
import {
  DEFAULT_MARKUP_PERCENT,
  normalizeMarkup,
  resolveRetailPriceFor,
} from '../utils/pricing';
import type { AuthUser } from '../common/decorators/current-user.decorator';

const NP_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class OrdersService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Order)
    private readonly ordersRepository: Repository<Order>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly mailService: MailService,
    private readonly storesService: StoresService,
    private readonly storeProductsService: StoreProductsService,
    private readonly ownProductsService: OwnProductsService,
  ) {}

  async create(
    createOrderDto: CreateOrderDto,
    user: AuthUser,
  ): Promise<Order> {
    // Нова заявка дропшипера не може купувати за гуртовою ціною, поки
    // адміністратор не схвалить її. Інакше approval був би лише косметичним.
    if (user.role === Roles.dropshipper && user.isApproved === false) {
      throw new ForbiddenException(
        'Ваш акаунт дропшипера ще не схвалено адміністратором',
      );
    }

    const order = await this.createOrder(createOrderDto, {
      placedById: user.id,
      role: user.role as Roles,
    });

    return this.forViewer(order, user.role as Roles);
  }

  /**
   * Продаж через магазин дропшипера (у т.ч. гостьове замовлення з вітрини).
   * Використовується локальним сервером вітрини у фазі 2.
   */
  createForStore(
    createOrderDto: CreateOrderDto,
    storeId: string,
    placedById: string | null,
  ): Promise<Order> {
    return this.createOrder(createOrderDto, {
      placedById,
      role: Roles.customer,
      storeId,
    });
  }

  private async createOrder(
    createOrderDto: CreateOrderDto,
    buyer: { placedById: string | null; role: Roles; storeId?: string },
  ): Promise<Order> {
    const { items, notes, trackingNumber, ...customerInfo } = createOrderDto;
    const delivery = this.normalizeDelivery(createOrderDto);

    // Дропшипер купує у постачальника за оптовою ціною — це B2B-закупівля
    // без прибутку. Решта ролей купують у магазині за роздрібною ціною.
    const isWholesalePurchase = buyer.role === Roles.dropshipper;
    const source = isWholesalePurchase ? ORDER_SOURCE.B2B : ORDER_SOURCE.B2C;

    const store = buyer.storeId
      ? await this.storesService.getById(buyer.storeId)
      : await this.storesService.resolveForUser({
          id: buyer.placedById ?? undefined,
          role: buyer.role,
        });

    if (!store && !isWholesalePurchase) {
      throw new BadRequestException(
        'Не знайдено магазин, до якого прив’язаний покупець',
      );
    }

    if (store && !store.isActive && !isWholesalePurchase) {
      throw new BadRequestException('Магазин тимчасово не приймає замовлення');
    }

    const markupPercent = normalizeMarkup(
      store?.markupPercent ?? DEFAULT_MARKUP_PERCENT,
    );
    const markupRules = store?.markupRules ?? null;

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const manager = queryRunner.manager;

      const productIds = [...new Set(items.map((item) => item.productId))];

      const products = await manager.find(Product, {
        where: { id: In(productIds) },
      });

      const productMap = new Map(
        products.map((product) => [product.id, product]),
      );

      let totalWholesale = 0;
      let totalRetail = 0;
      const orderItemsToSave: Partial<OrderItem>[] = [];
      const suppliers = new Set<string>();

      for (const item of items) {
        // Товар може бути з Product (постачальник) або OwnProduct (власний товар дропшипера)
        const product = productMap.get(item.productId);
        let isOwnProduct = false;
        let ownProduct: import('../own-products/entities/own-product.entity').OwnProduct | null = null;
        let wholesale = 0;
        let retail = 0;
        let productName = '';
        let productSupplierId: string | null = null;

        if (product) {
          // Звичайний товар постачальника
          if (!product.isActive) {
            throw new BadRequestException('Товар недоступний для замовлення');
          }
          wholesale = Number(product.wholesalePrice);
          productName = product.name;
          productSupplierId = product.supplierId;
        } else if (store) {
          // Спроба знайти як OwnProduct
          ownProduct = await this.ownProductsService.findActiveForStore(store.id).then(
            (ops) => ops.find((op) => op.id === item.productId) ?? null,
          );
          if (ownProduct) {
            isOwnProduct = true;
            wholesale = Number(ownProduct.retailPrice); // для власних товарів wholesale = retail (прибуток дропшипера)
            productName = ownProduct.name;
            productSupplierId = null;
          }
        }

        if (!product && !ownProduct) {
          throw new BadRequestException('Товар недоступний для замовлення');
        }

        // Перевірка залишків: для B2C (магазин) — віртуальний stock / own stock
        if (!isWholesalePurchase && store) {
          let available = false;
          let stock = 0;
          if (isOwnProduct && ownProduct) {
            const check = await this.ownProductsService.checkAvailability(
              store.id,
              item.productId,
              item.quantity,
            );
            available = check.available;
            stock = check.stock;
          } else {
            const check = await this.storeProductsService.checkAvailability(
              store.id,
              item.productId,
              item.quantity,
            );
            available = check.available;
            stock = check.virtualStock;
          }
          if (!available) {
            throw new BadRequestException(
              `Недостатньо товару «${productName}» у магазині (доступно: ${stock})`,
            );
          }
        } else if (isWholesalePurchase) {
          // B2B — перевіряємо глобальний склад постачальника (тільки для Product)
          if (product && product.stock < item.quantity) {
            throw new BadRequestException(
              `Недостатньо товару «${productName}» на складі постачальника`,
            );
          }
        }

        if (productSupplierId) {
          suppliers.add(productSupplierId);
        }

        // Розрахунок цін
        if (isOwnProduct) {
          // Власний товар: ціна = retailPrice (дропшипер отримує весь прибуток)
          retail = Number(ownProduct!.retailPrice);
          // Для власних товарів wholesale = retail (прибуток іде повністю дропшиперу)
        } else {
          retail = isWholesalePurchase
            ? wholesale
            : resolveRetailPriceFor(wholesale, markupPercent, markupRules);
        }

        totalWholesale += wholesale * item.quantity;
        totalRetail += retail * item.quantity;

        orderItemsToSave.push({
          productId: item.productId,
          quantity: item.quantity,
          priceAtOrder: retail,
          wholesalePriceAtOrder: wholesale,
        });
      }

      // Постачальника визначає сервер за товаром, а не клієнт у запиті.
      // Інакше можна було б оформити замовлення «напряму» в обхід магазину.
      if (suppliers.size !== 1) {
        throw new BadRequestException(
          'Одне замовлення може містити товари лише одного постачальника',
        );
      }

      const [supplierId] = [...suppliers];

      const wholesaleSum = Number(totalWholesale.toFixed(2));
      const retailSum = Number(totalRetail.toFixed(2));

      // Прибуток магазину існує лише в роздрібному продажі.
      const profit = isWholesalePurchase
        ? 0
        : Number(Math.max(retailSum - wholesaleSum, 0).toFixed(2));

      const order = manager.create(Order, {
        ...customerInfo,
        customerAddress: delivery.customerAddress,
        deliveryProvider: delivery.deliveryProvider,
        deliveryType: delivery.deliveryType,
        deliveryCityRef: delivery.deliveryCityRef,
        deliveryCity: delivery.deliveryCity,
        deliveryWarehouseRef: delivery.deliveryWarehouseRef,
        deliveryWarehouse: delivery.deliveryWarehouse,
        placedById: buyer.placedById,
        supplierId,
        storeId: store?.id ?? null,
        dropshipperId: store?.ownerId ?? (isWholesalePurchase ? buyer.placedById : null),
        source,
        notes: notes?.trim() || null,
        trackingNumber: trackingNumber?.trim() || null,
        totalWholesale: wholesaleSum,
        totalRetail: retailSum,
        profit,
      });

      const savedOrder = await manager.save(Order, order);

      const itemsWithOrder = orderItemsToSave.map((item) => ({
        ...item,
        orderId: savedOrder.id,
      }));

      await manager.insert(OrderItem, itemsWithOrder);

      // Зменшуємо залишки: глобальні для B2B, віртуальні для B2C
      await this.decrementStock(manager, items, store?.id, isWholesalePurchase);

      if (source === ORDER_SOURCE.B2C && store && profit > 0) {
        await manager.increment(
          User,
          { id: store.ownerId },
          'balance',
          profit,
        );
      }

      await queryRunner.commitTransaction();

      return this.getOrderById(savedOrder.id, Roles.admin, buyer.placedById);
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Перевіряє дані доставки та формує єдиний текст адреси.
   *
   * Для Нової Пошти клієнт передає ref-и відділення й міста, а текст
   * адреси сервер збирає сам — так він не може розійтися з вибраним
   * відділенням. Без provider-а все працює як раніше (ручна адреса).
   */
  private normalizeDelivery(dto: CreateOrderDto): {
    customerAddress: string;
    deliveryProvider: 'novaposhta' | 'manual';
    deliveryType: 'branch' | 'postomat' | null;
    deliveryCityRef: string | null;
    deliveryCity: string | null;
    deliveryWarehouseRef: string | null;
    deliveryWarehouse: string | null;
  } {
    if (dto.deliveryProvider !== 'novaposhta') {
      return {
        customerAddress: dto.customerAddress.trim(),
        deliveryProvider: 'manual',
        deliveryType: null,
        deliveryCityRef: null,
        deliveryCity: null,
        deliveryWarehouseRef: null,
        deliveryWarehouse: null,
      };
    }

    const type = dto.deliveryType;
    const cityRef = (dto.deliveryCityRef ?? '').trim();
    const city = (dto.deliveryCity ?? '').trim();
    const warehouseRef = (dto.deliveryWarehouseRef ?? '').trim();
    const warehouse = (dto.deliveryWarehouse ?? '').trim();

    if (type !== 'branch' && type !== 'postomat') {
      throw new BadRequestException(
        'Оберіть тип доставки Нової Пошти: відділення або поштомат',
      );
    }

    if (!NP_UUID_RE.test(cityRef) || !city) {
      throw new BadRequestException('Оберіть місто Нової Пошти');
    }

    if (!NP_UUID_RE.test(warehouseRef) || !warehouse) {
      throw new BadRequestException(
        'Оберіть відділення або поштомат Нової Пошти',
      );
    }

    return {
      customerAddress: `Нова Пошта: ${city}, ${warehouse}`,
      deliveryProvider: 'novaposhta',
      deliveryType: type,
      deliveryCityRef: cityRef,
      deliveryCity: city,
      deliveryWarehouseRef: warehouseRef,
      deliveryWarehouse: warehouse,
    };
  }

  private async decrementStock(
    manager: EntityManager,
    items: CreateOrderDto['items'],
    storeId: string | undefined,
    isWholesalePurchase: boolean,
  ): Promise<void> {
    for (const item of items) {
      if (isWholesalePurchase) {
        // B2B — зменшуємо глобальний склад постачальника
        const result = await manager
          .createQueryBuilder()
          .update(Product)
          .set({ stock: () => `stock - ${Number(item.quantity)}` })
          .where('id = :id', { id: item.productId })
          .andWhere('stock >= :quantity', { quantity: item.quantity })
          .execute();

        if (!result.affected) {
          throw new BadRequestException(
            'Недостатньо товару на складі. Оновіть кошик і спробуйте ще раз.',
          );
        }
      } else if (storeId) {
        // B2C — спочатку пробуємо зменшити StoreProduct (товари постачальників)
        // Потім пробуємо OwnProduct (власні товари дропшипера)
        let decremented = false;

        // Спроба 1: StoreProduct
        const spResult = await this.storeProductsService.decrementVirtualStock(storeId, [
          { productId: item.productId, quantity: item.quantity },
        ]).then(() => true).catch(() => false);
        if (spResult) {
          decremented = true;
        } else {
          // Спроба 2: OwnProduct
          const opResult = await this.ownProductsService.decrementStock(storeId, [
            { productId: item.productId, quantity: item.quantity },
          ]).then(() => true).catch(() => false);
          if (opResult) {
            decremented = true;
          }
        }

        if (!decremented) {
          throw new BadRequestException(
            'Недостатньо товару в магазині. Оновіть кошик і спробуйте ще раз.',
          );
        }
      }
    }
  }

  async findByUser(userId: string, role: Roles): Promise<Order[]> {
    // Хто що бачить:
    //   supplier     -> замовлення, які ВІН має виконати (supplierId)
    //   dropshipper  -> усі продажі свого магазину + власні B2B-закупівлі
    //   customer     -> замовлення, які ВІН оформив (placedById)
    //   admin        -> усі
    const where =
      role === Roles.supplier
        ? { supplierId: userId }
        : role === Roles.admin
          ? {}
          : role === Roles.dropshipper
            ? [{ dropshipperId: userId }, { placedById: userId }]
            : { placedById: userId };

    const orders = await this.ordersRepository.find({
      where,
      relations: {
        placedBy: true,
        supplier: true,
        store: true,
        items: { product: true },
      },
      order: { createdAt: 'DESC' },
    });

    return orders.map((order) => this.forViewer(order, role));
  }

  async getOrderById(
    id: string,
    role: Roles,
    userId: string | null,
  ): Promise<Order> {
    const order = await this.ordersRepository.findOne({
      where: { id },
      relations: {
        placedBy: true,
        supplier: true,
        store: true,
        items: { product: true },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const isParticipant =
      (!!userId && order.placedById === userId) ||
      (!!userId && order.supplierId === userId) ||
      (!!userId && order.dropshipperId === userId);

    if (role !== Roles.admin && !isParticipant) {
      throw new ForbiddenException('You cannot view this order');
    }

    return this.forViewer(order, role);
  }

  /**
   * Прибирає з замовлення те, чого не повинен бачити покупець.
   *
   * Покупець бачить лише роздрібну ціну: гуртова ціна, прибуток і
   * постачальник — комерційна таємниця дропшипера. Публічний токен
   * вітрини не віддаємо в жодній ролі: це фактично ключ до магазину.
   */
  private forViewer(order: Order, role: Roles): Order {
    const view: Record<string, any> = { ...order };

    const store = order.store;

    if (store) {
      view.store = {
        id: store.id,
        name: store.name,
        slug: store.slug,
        description: store.description,
        isActive: store.isActive,
      };
    }

    if (role !== Roles.customer) {
      return view as Order;
    }

    delete view.totalWholesale;
    delete view.profit;
    delete view.supplierId;
    delete view.dropshipperId;
    delete view.supplier;
    delete view.placedBy;

    view.items = (order.items ?? []).map((item) => {
      const itemView: Record<string, any> = { ...item };

      delete itemView.wholesalePriceAtOrder;

      if (itemView.product) {
        itemView.product = { ...itemView.product };
        delete itemView.product.wholesalePrice;
        delete itemView.product.supplierId;
      }

      return itemView;
    });

    return view as Order;
  }

  async updateStatus(
    orderId: string,
    supplierId: string,
    updateOrderDto: UpdateOrderDto,
  ): Promise<Order> {
    const order = await this.ordersRepository.findOne({
      where: { id: orderId, supplierId },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (
      order.status === ORDER_STATUS.DELIVERED &&
      updateOrderDto.status !== ORDER_STATUS.DELIVERED
    ) {
      throw new BadRequestException('Delivered order status cannot be changed');
    }

    order.status = updateOrderDto.status;

    if (updateOrderDto.trackingNumber !== undefined) {
      order.trackingNumber = updateOrderDto.trackingNumber || null;
    }

    const saved = await this.ordersRepository.save(order);

    if (saved.placedById) {
      const customer = await this.usersRepository.findOne({
        where: { id: saved.placedById },
      });

      if (customer) {
        await this.mailService.sendOrderStatusEmail(
          customer.email,
          saved.status,
          saved.trackingNumber,
        );
      }
    }

    return saved;
  }

  async remove(id: string, userId: string, role: Roles): Promise<string> {
    const order = await this.ordersRepository.findOne({ where: { id } });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const isOwner = order.placedById === userId;
    const isSupplier = order.supplierId === userId;
    const isDropshipper = order.dropshipperId === userId;

    if (role !== Roles.admin && !isOwner && !isSupplier && !isDropshipper) {
      throw new ForbiddenException('You cannot delete this order');
    }

    if (order.status !== ORDER_STATUS.NEW) {
      throw new BadRequestException('Only new orders can be deleted');
    }

    const items = await this.dataSource
      .getRepository(OrderItem)
      .find({ where: { orderId: id } });

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const manager = queryRunner.manager;

      for (const item of items) {
        await manager.increment(
          Product,
          { id: item.productId },
          'stock',
          item.quantity,
        );
      }

      // Скасування продажу знімає й нарахований прибуток магазину.
      if (
        order.source === ORDER_SOURCE.B2C &&
        order.dropshipperId &&
        Number(order.profit) > 0
      ) {
        await manager.decrement(
          User,
          { id: order.dropshipperId },
          'balance',
          Number(order.profit),
        );
      }

      await manager.remove(order);
      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }

    return order.id;
  }
}
