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
      type OrderItemWithSupplier = Partial<OrderItem> & { supplierId: string | null };

      const orderItemsToSave: OrderItemWithSupplier[] = [];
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
          let supplierStock = 0;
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
            supplierStock = check.supplierStock ?? 0;
          }
          if (!available) {
            throw new BadRequestException(
              `Недостатньо товару «${productName}» у магазині (доступно: ${stock})`,
            );
          }
          // Перевірка: virtualStock не може перевищувати supplierStock
          if (supplierStock > 0 && stock > supplierStock) {
            throw new BadRequestException(
              `Віртуальний залишок (${stock}) перевищує залишок постачальника (${supplierStock}) для товару «${productName}». Скоригуйте virtualStock.`,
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
          // Власний товар: ціна = retailPrice, wholesale = 0 (дропшипер отримує весь прибуток)
          retail = Number(ownProduct!.retailPrice);
          wholesale = 0; // власні товари не мають закупівельної ціни від постачальника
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
          supplierId: productSupplierId, // зберігаємо для групування
        });
      }

      // Групуємо товари за постачальником (null = власні товари/OwnProduct)
      const itemsBySupplier = new Map<string | null, OrderItemWithSupplier[]>();
      for (const item of orderItemsToSave) {
        const key = item.supplierId;
        if (!itemsBySupplier.has(key)) {
          itemsBySupplier.set(key, []);
        }
        itemsBySupplier.get(key)!.push(item);
      }

      // Створюємо окреме замовлення для кожної групи постачальника
      const createdOrders: Order[] = [];

      for (const [supplierId, supplierItems] of itemsBySupplier) {
        // Розраховуємо суми для цієї групи
        const groupWholesale = supplierItems.reduce(
          (sum, item) => sum + Number(item.wholesalePriceAtOrder ?? 0) * Number(item.quantity ?? 0),
          0,
        );
        const groupRetail = supplierItems.reduce(
          (sum, item) => sum + Number(item.priceAtOrder ?? 0) * Number(item.quantity ?? 0),
          0,
        );

        const wholesaleSum = Number(groupWholesale.toFixed(2));
        const retailSum = Number(groupRetail.toFixed(2));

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
          supplierId: supplierId ?? undefined, // null для власних товарів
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

        const itemsWithOrder = supplierItems.map((item) => ({
          productId: item.productId,
          quantity: Number(item.quantity ?? 0),
          priceAtOrder: Number(item.priceAtOrder ?? 0),
          wholesalePriceAtOrder: Number(item.wholesalePriceAtOrder ?? 0),
          orderId: savedOrder.id,
        }));

        await manager.insert(OrderItem, itemsWithOrder);

        // Зменшуємо залишки для цих товарів
        const supplierItemDtos = items.filter((i) =>
          supplierItems.some((si) => si.productId === i.productId),
        );
        await this.decrementStock(manager, supplierItemDtos, store?.id, isWholesalePurchase);

        if (source === ORDER_SOURCE.B2C && store && profit > 0) {
          await manager
            .createQueryBuilder()
            .update(User)
            .set({ balance: () => `balance + ${profit}` })
            .where('id = :id', { id: store.ownerId })
            .execute();
        }

        // Авто-створення B2B dropship-замовлення для постачальника (тільки для B2C і товарів постачальника)
        if (
          source === ORDER_SOURCE.B2C &&
          store &&
          !isWholesalePurchase &&
          supplierId // є постачальник (не власні товари)
        ) {
          // Фільтруємо товари цього постачальника (без OwnProduct)
          const supplierProductItems = supplierItems.filter(
            (si) => si.supplierId === supplierId,
          );

          if (supplierProductItems.length > 0) {
            const b2bWholesaleSum = Number(
              supplierProductItems
                .reduce(
                  (sum, si) => sum + Number(si.wholesalePriceAtOrder ?? 0) * Number(si.quantity ?? 0),
                  0,
                )
                .toFixed(2),
            );

            const b2bOrder = manager.create(Order, {
              customerName: customerInfo.customerName,
              customerPhone: customerInfo.customerPhone,
              customerAddress: delivery.customerAddress,
              deliveryProvider: delivery.deliveryProvider,
              deliveryType: delivery.deliveryType,
              deliveryCityRef: delivery.deliveryCityRef,
              deliveryCity: delivery.deliveryCity,
              deliveryWarehouseRef: delivery.deliveryWarehouseRef,
              deliveryWarehouse: delivery.deliveryWarehouse,
              placedById: store.ownerId,
              supplierId,
              storeId: null,
              dropshipperId: store.ownerId,
              source: ORDER_SOURCE.B2B,
              notes: `Дропшипінг: авто-створено з B2C замовлення ${savedOrder.id.slice(0, 8)}`,
              trackingNumber: null,
              totalWholesale: b2bWholesaleSum,
              totalRetail: b2bWholesaleSum,
              profit: 0,
              isDropship: true,
              b2bOrderId: null,
            });

            const savedB2BOrder = await manager.save(Order, b2bOrder);

            const b2bItems = supplierProductItems.map((si) => ({
              productId: si.productId,
              quantity: Number(si.quantity ?? 0),
              priceAtOrder: Number(si.wholesalePriceAtOrder ?? 0),
              wholesalePriceAtOrder: Number(si.wholesalePriceAtOrder ?? 0),
              orderId: savedB2BOrder.id,
            }));

            await manager.insert(OrderItem, b2bItems);

            savedOrder.b2bOrderId = savedB2BOrder.id;
            await manager.save(Order, savedOrder);
          }
        }

        createdOrders.push(savedOrder);
      }

      // Повертаємо перше замовлення (для сумісності) або масив
      const mainOrder = createdOrders[0];

      await queryRunner.commitTransaction();

      return this.getOrderById(mainOrder.id, Roles.admin, buyer.placedById);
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
    //   supplier     -> ТІЛЬКИ B2B dropship-замовлення (isDropship: true), які ВІН має виконати
    //                B2C-замовлення магазину постачальник НЕ бачить — це між покупцем і дропшипером
    //   dropshipper  -> усі продажі свого магазину + власні B2B-закупівлі
    //   customer     -> замовлення, які ВІН оформив (placedById)
    //   admin        -> усі
    const where =
      role === Roles.supplier
        ? { supplierId: userId, isDropship: true }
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

    // Для правдивиго дропшипінгу: постачальник МАЄ бачити ПІБ/телефон клієнта,
    // щоб оформити відправку НП. Адреса доставки (НП відділення) вже є в customerAddress.
    // Для звичайних B2B (не dropship) — отримувач це дропшипер, дані клієнта не показуємо.
    if (role === Roles.supplier && order.isDropship) {
      // Показуємо реальні дані клієнта для оформлення НП
      // customerName, customerPhone, customerAddress вже є правильними (скопійовані з B2C)
    } else if (role === Roles.supplier && !order.isDropship) {
      // Звичайне B2B: отримувач — дропшипер, клієнтські дані не потрібні
      view.customerName = 'Дропшипер (отримувач)';
      view.customerPhone = '—';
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

    const oldStatus = order.status;
    order.status = updateOrderDto.status;

    if (updateOrderDto.trackingNumber !== undefined) {
      order.trackingNumber = updateOrderDto.trackingNumber || null;
    }

    const saved = await this.ordersRepository.save(order);

    // Якщо це B2B дропшипінг і статус змінився на SHIPPED — списуємо склад постачальника + підтверджуємо отримання
    if (
      order.isDropship &&
      order.source === ORDER_SOURCE.B2B &&
      oldStatus !== ORDER_STATUS.SHIPPED &&
      saved.status === ORDER_STATUS.SHIPPED
    ) {
      // Списуємо глобальний склад постачальника
      for (const item of order.items ?? []) {
        await this.dataSource
          .createQueryBuilder()
          .update('products')
          .set({ stock: () => `stock - ${item.quantity}` })
          .where('id = :id', { id: item.productId })
          .andWhere('stock >= :quantity', { quantity: item.quantity })
          .execute();
      }

      // Підтверджуємо отримання у дропшипера: incomingStock -> virtualStock
      if (order.dropshipperId) {
        await this.storeProductsService.confirmReceipt(order.dropshipperId, order.items ?? []);
      }
    }

    // Синхронізуємо трек-номер в пов'язаному B2C замовленні
    if (order.isDropship && order.source === ORDER_SOURCE.B2B && saved.trackingNumber) {
      const b2cOrder = await this.ordersRepository.findOne({
        where: { b2bOrderId: order.id },
      });
      if (b2cOrder) {
        b2cOrder.trackingNumber = saved.trackingNumber;
        if (b2cOrder.status === ORDER_STATUS.NEW) {
          b2cOrder.status = ORDER_STATUS.PROCESSING;
        }
        await this.ordersRepository.save(b2cOrder);
      }
    }

    // Сповіщення для B2C клієнта (якщо є placedById)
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

    // Сповіщення дропшипера про відправку (якщо це B2B дропшипінг)
    if (order.isDropship && order.source === ORDER_SOURCE.B2B && saved.trackingNumber && order.dropshipperId) {
      const dropshipper = await this.usersRepository.findOne({
        where: { id: order.dropshipperId },
      });
      if (dropshipper) {
        await this.mailService.sendOrderStatusEmail(
          dropshipper.email,
          `Дропшипінг: відправлено`,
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
