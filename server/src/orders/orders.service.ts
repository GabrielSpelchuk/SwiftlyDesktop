import {
  BadRequestException,
  ForbiddenException,
  HttpException,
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
import { ORDER_STATUS, ORDER_STATUS_LABELS } from '../utils/orderStatus';
import { Roles } from '../utils/roles';
import { MailService } from '../mail/mail.service';
import { StoresService } from '../stores/stores.service';
import { StoreProductsService } from '../store-products/store-products.service';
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
  ) {}

  async create(
    createOrderDto: CreateOrderDto,
    user: AuthUser,
  ): Promise<Order> {
    if (user.role === Roles.dropshipper && user.isApproved === false) {
      throw new ForbiddenException(
        'Your dropshipper account has not been approved by an administrator yet',
      );
    }

    const order = await this.createOrder(createOrderDto, {
      placedById: user.id,
      role: user.role as Roles,
    });

    return this.forViewer(order, user.role as Roles);
  }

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
        'No store found for the buyer',
      );
    }

    if (store && !store.isActive && !isWholesalePurchase) {
      throw new BadRequestException('Store is temporarily not accepting orders');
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
        const product = productMap.get(item.productId);
        let wholesale = 0;
        let retail = 0;
        let productName = '';
        let productSupplierId: string | null = null;

        if (!product) {
          throw new BadRequestException('Product not available for order');
        }

        if (!product.isActive) {
          throw new BadRequestException('Product not available for order');
        }

        wholesale = Number(product.wholesalePrice);
        productName = product.name;
        productSupplierId = product.supplierId;

        let fixedRetailPrice: number | null = null;

        if (!isWholesalePurchase && store) {
          const check = await this.storeProductsService.checkAvailability(
            store.id,
            item.productId,
            item.quantity,
          );
          if (!check.available) {
            throw new BadRequestException(
              `Insufficient stock for "${productName}" in store (available: ${check.virtualStock})`,
            );
          }
          if (check.supplierStock !== undefined && check.supplierStock > 0 && check.virtualStock > check.supplierStock) {
            throw new BadRequestException(
              `Virtual stock (${check.virtualStock}) exceeds supplier stock (${check.supplierStock}) for "${productName}". Adjust virtualStock.`,
            );
          }
          fixedRetailPrice = check.retailPrice;
        } else if (isWholesalePurchase) {
          if (product.stock < item.quantity) {
            throw new BadRequestException(
              `Insufficient stock for "${productName}" at supplier`,
            );
          }
        }

        if (productSupplierId) {
          suppliers.add(productSupplierId);
        }

        retail = isWholesalePurchase
          ? wholesale
          : (fixedRetailPrice ?? resolveRetailPriceFor(wholesale, markupPercent, markupRules));

        totalWholesale += wholesale * item.quantity;
        totalRetail += retail * item.quantity;

        orderItemsToSave.push({
          productId: item.productId,
          quantity: item.quantity,
          priceAtOrder: retail,
          wholesalePriceAtOrder: wholesale,
          supplierId: productSupplierId,
        } as Partial<OrderItem> & { supplierId: string | null });
      }

      const itemsBySupplier = new Map<string | null, OrderItemWithSupplier[]>();
      for (const item of orderItemsToSave) {
        const key = item.supplierId;
        if (!itemsBySupplier.has(key)) {
          itemsBySupplier.set(key, []);
        }
        itemsBySupplier.get(key)!.push(item);
      }

      const orderBase = {
        ...customerInfo,
        customerAddress: delivery.customerAddress,
        deliveryProvider: delivery.deliveryProvider,
        deliveryType: delivery.deliveryType,
        deliveryCityRef: delivery.deliveryCityRef,
        deliveryCity: delivery.deliveryCity,
        deliveryWarehouseRef: delivery.deliveryWarehouseRef,
        deliveryWarehouse: delivery.deliveryWarehouse,
        notes: notes?.trim() || null,
        trackingNumber: trackingNumber?.trim() || null,
      };

      if (isWholesalePurchase) {
        // Для B2B-закупівлі дропшипера кожен постачальник отримує окреме
        // замовлення: у замовлення може бути лише один supplier_id.
        const createdOrders: Order[] = [];

        for (const [supplierId, supplierItems] of itemsBySupplier) {
          const groupWholesale = supplierItems.reduce(
            (sum, item) => sum + Number(item.wholesalePriceAtOrder ?? 0) * Number(item.quantity ?? 0),
            0,
          );
          const wholesaleSum = Number(groupWholesale.toFixed(2));

          const order = manager.create(Order, {
            ...orderBase,
            placedById: buyer.placedById,
            supplierId: supplierId ?? undefined,
            storeId: store?.id ?? null,
            dropshipperId: store?.ownerId ?? buyer.placedById,
            source,
            totalWholesale: wholesaleSum,
            totalRetail: wholesaleSum,
            profit: 0,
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

          const supplierItemDtos = items.filter((i) =>
            supplierItems.some((si) => si.productId === i.productId),
          );
          await this.decrementStock(manager, supplierItemDtos, store?.id, true);

          createdOrders.push(savedOrder);
        }

        const mainOrder = createdOrders[0];
        if (!mainOrder) {
          throw new BadRequestException('Order must contain at least one item');
        }

        await queryRunner.commitTransaction();

        return this.getOrderById(mainOrder.id, Roles.admin, buyer.placedById);
      }

      // B2C: одне замовлення для покупця з усіма товарами, навіть якщо
      // вони від різних постачальників. Постачальникам створюємо внутрішні
      // B2B-замовлення-діти (isDropship), по одному на постачальника.
      const singleSupplierId =
        itemsBySupplier.size === 1 ? [...itemsBySupplier.keys()][0] : null;

      const totalWholesaleSum = Number(totalWholesale.toFixed(2));
      const totalRetailSum = Number(totalRetail.toFixed(2));

      const order = manager.create(Order, {
        ...orderBase,
        placedById: buyer.placedById,
        supplierId: singleSupplierId ?? undefined,
        storeId: store!.id,
        dropshipperId: store!.ownerId,
        source,
        totalWholesale: totalWholesaleSum,
        totalRetail: totalRetailSum,
        profit: Number(Math.max(totalRetailSum - totalWholesaleSum, 0).toFixed(2)),
        isDropship: false,
        b2bOrderId: null,
        parentOrderId: null,
      });

      const savedOrder = await manager.save(Order, order);

      await manager.insert(
        OrderItem,
        orderItemsToSave.map((item) => ({
          productId: item.productId,
          quantity: Number(item.quantity ?? 0),
          priceAtOrder: Number(item.priceAtOrder ?? 0),
          wholesalePriceAtOrder: Number(item.wholesalePriceAtOrder ?? 0),
          orderId: savedOrder.id,
        })),
      );

      await this.decrementStock(manager, items, store?.id, false);

      if (Number(savedOrder.profit) > 0) {
        await manager
          .createQueryBuilder()
          .update(User)
          .set({ balance: () => `balance + ${Number(savedOrder.profit)}` })
          .where('id = :id', { id: store!.ownerId })
          .execute();
      }

      let firstChildOrderId: string | null = null;

      for (const [supplierId, supplierItems] of itemsBySupplier) {
        if (!supplierId) {
          continue;
        }

        const b2bWholesaleSum = Number(
          supplierItems
            .reduce(
              (sum, si) => sum + Number(si.wholesalePriceAtOrder ?? 0) * Number(si.quantity ?? 0),
              0,
            )
            .toFixed(2),
        );

        const b2bOrder = manager.create(Order, {
          ...orderBase,
          placedById: store!.ownerId,
          supplierId,
          storeId: null,
          dropshipperId: store!.ownerId,
          source: ORDER_SOURCE.B2B,
          notes: `Dropshipping: auto-created from B2C order ${savedOrder.id.slice(0, 8)}`,
          trackingNumber: null,
          totalWholesale: b2bWholesaleSum,
          totalRetail: b2bWholesaleSum,
          profit: 0,
          isDropship: true,
          b2bOrderId: null,
          parentOrderId: savedOrder.id,
        });

        const savedB2BOrder = await manager.save(Order, b2bOrder);

        await manager.insert(
          OrderItem,
          supplierItems.map((si) => ({
            productId: si.productId,
            quantity: Number(si.quantity ?? 0),
            priceAtOrder: Number(si.wholesalePriceAtOrder ?? 0),
            wholesalePriceAtOrder: Number(si.wholesalePriceAtOrder ?? 0),
            orderId: savedB2BOrder.id,
          })),
        );

        if (!firstChildOrderId) {
          firstChildOrderId = savedB2BOrder.id;
        }
      }

      if (firstChildOrderId) {
        savedOrder.b2bOrderId = firstChildOrderId;
        await manager.save(Order, savedOrder);
      }

      await queryRunner.commitTransaction();

      return this.getOrderById(savedOrder.id, Roles.admin, buyer.placedById);
    } catch (error) {
      await queryRunner.rollbackTransaction();
      if (error instanceof HttpException) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new BadRequestException(`Order creation error: ${message}`);
    } finally {
      await queryRunner.release();
    }
  }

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
        'Select Nova Poshta delivery type: branch or postomat',
      );
    }

    if (!NP_UUID_RE.test(cityRef) || !city) {
      throw new BadRequestException('Select Nova Poshta city');
    }

    if (!NP_UUID_RE.test(warehouseRef) || !warehouse) {
      throw new BadRequestException(
        'Select Nova Poshta branch or postomat',
      );
    }

    return {
      customerAddress: `Nova Poshta: ${city}, ${warehouse}`,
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
        const result = await manager
          .createQueryBuilder()
          .update(Product)
          .set({ stock: () => `stock - ${Number(item.quantity)}` })
          .where('id = :id', { id: item.productId })
          .andWhere('stock >= :quantity', { quantity: item.quantity })
          .execute();

        if (!result.affected) {
          throw new BadRequestException(
            'Insufficient stock. Refresh cart and try again.',
          );
        }
      } else if (storeId) {
        const spResult = await this.storeProductsService.decrementVirtualStock(storeId, [
          { productId: item.productId, quantity: item.quantity },
        ]).then(() => true).catch(() => false);
        if (!spResult) {
          throw new BadRequestException(
            'Insufficient stock in store. Refresh cart and try again.',
          );
        }
      }
    }
  }

  async findByUser(userId: string, role: Roles): Promise<Order[]> {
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

    // Дропшипер бачить лише клієнтські замовлення свого магазину.
    // Внутрішні B2B-замовлення постачальникам (auto-created children)
    // не дублюються в його списку — вони потрібні постачальнику.
    const visible =
      role === Roles.dropshipper
        ? orders.filter(
            (order) =>
              !(
                order.isDropship &&
                order.source === ORDER_SOURCE.B2B &&
                order.parentOrderId
              ),
          )
        : orders;

    return visible.map((order) => this.forViewer(order, role));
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

    const view = this.forViewer(order, role);

    // Для клієнтського B2C-замовлення показуємо окремі посилки
    // постачальників: у кожного свій статус, трек-номер і позиції.
    if (order.source === ORDER_SOURCE.B2C) {
      const shipments = await this.ordersRepository.find({
        where: { parentOrderId: order.id },
        relations: { supplier: true, items: { product: true } },
        order: { createdAt: 'ASC' },
      });

      if (shipments.length > 0) {
        (view as Record<string, any>).shipments = shipments.map((shipment) =>
          this.shipmentView(shipment, role),
        );
      }
    }

    return view;
  }

  private shipmentView(order: Order, role: Roles): Record<string, any> {
    const view: Record<string, any> = {
      id: order.id,
      status: order.status,
      trackingNumber: order.trackingNumber,
      items: (order.items ?? []).map((item) => ({
        id: item.id,
        name: item.product?.name ?? 'Товар',
        quantity: item.quantity,
      })),
    };

    if (role !== Roles.customer) {
      view.supplier = order.supplier
        ? { id: order.supplier.id, name: order.supplier.name }
        : null;
      view.totalWholesale = Number(order.totalWholesale);
    }

    return view;
  }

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

    if (role === Roles.supplier && order.isDropship) {
    } else if (role === Roles.supplier && !order.isDropship) {
      view.customerName = 'Dropshipper (recipient)';
      view.customerPhone = '-';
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
    status: ORDER_STATUS,
    trackingNumber?: string,
  ): Promise<Order> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const manager = queryRunner.manager;

      const order = await manager.findOne(Order, {
        where: { id: orderId },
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

      if (order.supplierId !== supplierId) {
        throw new ForbiddenException('You cannot update this order');
      }

      const prevStatus = order.status;
      order.status = status;

      if (trackingNumber !== undefined) {
        order.trackingNumber = trackingNumber.trim() || null;
      }

      const saved = await manager.save(Order, order);

      if (prevStatus !== ORDER_STATUS.SHIPPED && status === ORDER_STATUS.SHIPPED) {
        for (const item of order.items) {
          await manager
            .createQueryBuilder()
            .update(Product)
            .set({ stock: () => `stock - ${Number(item.quantity)}` })
            .where('id = :id', { id: item.productId })
            .andWhere('stock >= :quantity', { quantity: item.quantity })
            .execute();
        }
      }

      if (order.dropshipperId) {
        const supplierItems = (order.items ?? [])
          .filter((i) => i.productId)
          .map((i) => ({ productId: i.productId!, quantity: i.quantity }));
        await this.storeProductsService.confirmReceipt(order.dropshipperId, supplierItems);
      }

      if (order.isDropship && order.source === ORDER_SOURCE.B2B && saved.trackingNumber) {
        const parentOrder =
          (order.parentOrderId
            ? await manager.findOne(Order, {
                where: { id: order.parentOrderId },
              })
            : null) ??
          (await manager.findOne(Order, {
            where: { b2bOrderId: order.id },
          }));

        if (parentOrder) {
          const siblings = await manager.find(Order, {
            where: { parentOrderId: parentOrder.id },
            order: { createdAt: 'ASC' },
          });

          // Перебудовуємо агрегований трек із актуальних треків посилок:
          // так виправлений постачальником номер замінює старий, а не дублюється.
          const trackingNumbers = siblings
            .filter((child) => child.id !== saved.id)
            .map((child) => child.trackingNumber?.trim())
            .filter(Boolean);

          if (saved.trackingNumber) {
            trackingNumbers.push(saved.trackingNumber);
          }

          parentOrder.trackingNumber =
            trackingNumbers.length > 0 ? trackingNumbers.join(', ') : null;

          if (parentOrder.status !== ORDER_STATUS.CANCELLED) {
            const statuses = siblings
              .filter((child) => child.id !== saved.id)
              .map((child) => child.status);
            statuses.push(status);

            const active = statuses.filter(
              (childStatus) => childStatus !== ORDER_STATUS.CANCELLED,
            );

            if (
              active.length > 0 &&
              active.every((childStatus) => childStatus === ORDER_STATUS.DELIVERED)
            ) {
              parentOrder.status = ORDER_STATUS.DELIVERED;
            } else if (
              active.length > 0 &&
              active.every(
                (childStatus) =>
                  childStatus === ORDER_STATUS.SHIPPED ||
                  childStatus === ORDER_STATUS.DELIVERED,
              )
            ) {
              parentOrder.status = ORDER_STATUS.SHIPPED;
            } else if (
              active.some(
                (childStatus) =>
                  childStatus === ORDER_STATUS.SHIPPED ||
                  childStatus === ORDER_STATUS.DELIVERED,
              )
            ) {
              parentOrder.status = ORDER_STATUS.PROCESSING;
            }
          }

          await manager.save(Order, parentOrder);

          // Лист має йти покупцю батьківського B2C-замовлення,
          // а не дропшиперу, який вказаний у B2B-замовленні.
          if (parentOrder.placedById) {
            const customer = await this.usersRepository.findOne({
              where: { id: parentOrder.placedById },
            });

            if (customer) {
              await this.mailService.sendOrderStatusEmail(
                customer.email,
                ORDER_STATUS_LABELS[status] || status,
                saved.trackingNumber,
              );
            }
          }
        }

        await queryRunner.commitTransaction();

        return this.getOrderById(saved.id, Roles.admin, supplierId);
      }

      // Non-dropship or no tracking number - still return updated order
      await queryRunner.commitTransaction();
      return this.getOrderById(saved.id, Roles.admin, supplierId);
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async cancelOrder(
    orderId: string,
    userId: string,
    role: Roles,
  ): Promise<Order> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const manager = queryRunner.manager;

      const order = await manager.findOne(Order, {
        where: { id: orderId },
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
        throw new ForbiddenException('You cannot cancel this order');
      }

      if (order.status === ORDER_STATUS.CANCELLED) {
        throw new BadRequestException('Order already cancelled');
      }

      if (order.status === ORDER_STATUS.SHIPPED || order.status === ORDER_STATUS.DELIVERED) {
        throw new BadRequestException('Cannot cancel shipped/delivered order');
      }

      order.status = ORDER_STATUS.CANCELLED;
      const saved = await manager.save(Order, order);

      const isWholesalePurchase = order.source === ORDER_SOURCE.B2B;
      const items = (order.items ?? []).map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      }));

      for (const item of items) {
        if (item.productId) {
          await manager.increment(
            Product,
            { id: item.productId },
            'stock',
            item.quantity,
          );
        }
      }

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

      await queryRunner.commitTransaction();

      return this.getOrderById(saved.id, Roles.admin, userId);
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async remove(orderId: string, userId: string, role: Roles): Promise<Order> {
    return this.cancelOrder(orderId, userId, role);
  }
}