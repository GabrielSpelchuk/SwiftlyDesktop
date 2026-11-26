import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Order } from '../orders/entities/order.entity';
import { Product } from '../products/entities/product.entity';
import { Store } from '../stores/entities/store.entity';
import { Roles } from '../utils/roles';
import { ORDER_SOURCE } from '../utils/orderSource';
import { ORDER_STATUS } from '../utils/orderStatus';
import { DROPSHIPPER_REVIEW_STATUS } from './dto/review-dropshipper.dto';
import { StoresService } from '../stores/stores.service';

@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(Order)
    private readonly ordersRepository: Repository<Order>,
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    @InjectRepository(Store)
    private readonly storesRepository: Repository<Store>,
    private readonly storesService: StoresService,
  ) {}

  async findAll() {
    const [users, stores] = await Promise.all([
      this.usersRepository.find({ order: { createdAt: 'DESC' } }),
      this.storesService.list(),
    ]);

    const byOwner = new Map(stores.map((store) => [store.ownerId, store]));
    const byId = new Map(stores.map((store) => [store.id, store]));

    return users.map((user) => ({
      ...user,
      store:
        byOwner.get(user.id) ??
        (user.storeId ? (byId.get(user.storeId) ?? null) : null),
    }));
  }

  async getById(id: string): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { id } });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async setBlocked(id: string, blocked: boolean): Promise<User> {
    const user = await this.getById(id);

    if (user.role === Roles.admin) {
      throw new ForbiddenException('Cannot block another admin');
    }

    user.isBlocked = blocked;

    return this.usersRepository.save(user);
  }

  async remove(id: string): Promise<string> {
    const user = await this.getById(id);

    if (user.role === Roles.admin) {
      throw new ForbiddenException('Cannot delete another admin');
    }

    const [ordersCount, productsCount, store] = await Promise.all([
      this.ordersRepository.count({
        where: [{ placedById: id }, { supplierId: id }, { dropshipperId: id }],
      }),
      this.productsRepository.count({ where: { supplierId: id } }),
      this.storesRepository.findOne({ where: { ownerId: id } }),
    ]);

    if (ordersCount > 0 || productsCount > 0 || store) {
      throw new BadRequestException(
        'Cannot delete a user with orders, products, or a store. Block the account instead.',
      );
    }

    await this.usersRepository.remove(user);

    return user.id;
  }

  findPendingDropshippers(): Promise<User[]> {
    // activationToken: null — розглядаємо лише тих, хто вже підтвердив пошту.
    // Підтверджувати заявку людини, яка навіть не активувала акаунт, безглуздо.
    return this.usersRepository.find({
      where: {
        role: Roles.dropshipper,
        isApproved: false,
        activationToken: IsNull(),
      },
      order: { createdAt: 'DESC' },
    });
  }

  async reviewDropshipper(
    id: string,
    status: DROPSHIPPER_REVIEW_STATUS,
  ): Promise<{ message: string; user: User }> {
    const user = await this.getById(id);

    if (user.role !== Roles.dropshipper) {
      throw new BadRequestException('User is not a dropshipper');
    }

    if (status === DROPSHIPPER_REVIEW_STATUS.approve) {
      user.isApproved = true;
      user.isBlocked = false;
    } else if (status === DROPSHIPPER_REVIEW_STATUS.reject) {
      // Відхилення = заявку знято, але обліковий запис лишається живим.
      // Користувач стає звичайним покупцем, а дані заявки очищуються.
      //
      // Ключовий момент: role більше не 'dropshipper', а isApproved = true.
      // Саме тому запис зникає зі списку pending. Якщо залишити
      // isApproved = false, картка так і лишалась би на екрані
      // і виглядало б, що кнопка "відхилити" не спрацьовує.
      user.role = Roles.customer;
      user.shopUrl = null;
      user.phone = null;
      user.salesChannel = null;
      user.experience = null;
      user.isApproved = true;
      user.isBlocked = false;
      // Відхилений дропшипер стає покупцем без магазину. Прив'язувати
      // його до «першого» магазину не можна: покупець має приєднатися
      // лише через реєстраційне посилання конкретного магазину.
      user.storeId = null;
    } else {
      throw new BadRequestException('Incorrect review status');
    }

    await this.usersRepository.save(user);

    // Схвалений дропшипер отримує власний магазин — без нього він
    // не може ні продавати, ні показувати роздрібні ціни.
    if (status === DROPSHIPPER_REVIEW_STATUS.approve) {
      await this.storesService.getOrCreateForOwner(user);
    }

    return {
      message:
        status === DROPSHIPPER_REVIEW_STATUS.approve
          ? 'Dropshipper approved'
          : 'Dropshipper rejected',
      user,
    };
  }

  async findAllOrders(params: {
    source?: 'b2b' | 'b2c';
    status?: string;
    search?: string;
    limit?: number;
    page?: number;
  }): Promise<{ orders: Order[]; total: number; page: number; totalPages: number }> {
    const { source, status, search, limit = 20, page = 1 } = params;

    const query = this.ordersRepository.createQueryBuilder('order')
      .leftJoinAndSelect('order.placedBy', 'placedBy')
      .leftJoinAndSelect('order.supplier', 'supplier')
      .leftJoinAndSelect('order.store', 'store')
      .leftJoinAndSelect('order.items', 'items')
      .leftJoinAndSelect('items.product', 'product')
      .orderBy('order.createdAt', 'DESC');

    if (source) {
      query.andWhere('order.source = :source', { source });
    }

    if (status) {
      query.andWhere('order.status = :status', { status });
    }

    if (search) {
      query.andWhere(
        '(order.id ILIKE :search OR order.customerName ILIKE :search OR order.customerPhone ILIKE :search)',
        { search: `%${search}%` },
      );
    }

    const total = await query.getCount();

    query.skip((page - 1) * limit).take(limit);

    const orders = await query.getMany();

    return {
      orders,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    };
  }
}
