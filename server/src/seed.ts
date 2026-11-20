import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from './users/entities/user.entity';
import { Category } from './categories/entities/category.entity';
import { Product } from './products/entities/product.entity';
import { Order } from './orders/entities/order.entity';
import { Roles } from './utils/roles';
import { ORDER_SOURCE } from './utils/orderSource';
import { ORDER_STATUS } from './utils/orderStatus';

const logger = new Logger('Seed');

/**
 * Перший запуск десктопного застосунку: створює демо-акаунти,
 * каталог і кілька замовлень, щоб панелі не були порожні.
 * Повторний запуск нічого не змінює (перевірка за кількістю користувачів).
 */
export async function seedIfEmpty(dataSource: DataSource): Promise<boolean> {
  const users = dataSource.getRepository(User);

  if ((await users.count()) > 0) {
    return false;
  }

  const categories = dataSource.getRepository(Category);
  const products = dataSource.getRepository(Product);
  const orders = dataSource.getRepository(Order);

  const password = await bcrypt.hash('password123', 10);

  const accounts: Array<{
    email: string;
    name: string;
    role: Roles;
    balance?: number;
  }> = [
    { email: 'admin@swiftly.com', name: 'Admin', role: Roles.admin },
    { email: 'supplier@swiftly.com', name: 'Supplier', role: Roles.supplier },
    {
      email: 'dropshipper@swiftly.com',
      name: 'Dropshipper',
      role: Roles.dropshipper,
      balance: 0,
    },
    { email: 'customer@swiftly.com', name: 'Customer', role: Roles.customer },
  ];

  const created = new Map<Roles, User>();

  for (const account of accounts) {
    const user = await users.save(
      users.create({
        email: account.email,
        name: account.name,
        password,
        role: account.role,
        isApproved: true,
        isBlocked: false,
        activationToken: null,
        balance: account.balance ?? 0,
      }),
    );

    created.set(account.role, user);
  }

  const categoryRows: Array<[string, string]> = [
    ['Electronics', 'Електроніка та гаджети'],
    ['Clothing', 'Одяг і аксесуари'],
    ['Home', 'Дім і побут'],
    ['Beauty', 'Краса та догляд'],
  ];

  const createdCategories: Category[] = [];

  for (const [name, description] of categoryRows) {
    createdCategories.push(
      await categories.save(
        categories.create({
          name,
          slug: name.toLowerCase(),
          description,
        }),
      ),
    );
  }

  const supplier = created.get(Roles.supplier)!;

  const catalogue: Array<[string, number, number, number, string]> = [
    ['Wireless Headphones', 45, 79, 25, 'Бездротові навушники з активним шумозаглушенням'],
    ['Smart Watch', 90, 149, 15, 'Смарт-годинник із пульсометром і GPS'],
    ['Running Shoes', 30, 59, 40, 'Легкі бігові кросівки для щоденних тренувань'],
    ['Cotton T-Shirt', 8, 19, 80, 'Базова футболка зі 100% бавовни'],
    ['Ceramic Mug', 5, 12, 60, 'Керамічна чашка 350 мл, ручна робота'],
    ['Scented Candle', 7, 15, 35, 'Ароматична свічка з соєвого воску'],
  ];

  const createdProducts: Product[] = [];

  for (const [index, item] of catalogue.entries()) {
    const [name, wholesale, retail, stock, description] = item;

    createdProducts.push(
      await products.save(
        products.create({
          name,
          description,
          wholesalePrice: wholesale,
          retailPrice: retail,
          stock,
          images: [],
          isActive: true,
          supplierId: supplier.id,
          categoryId: createdCategories[index % createdCategories.length].id,
        }),
      ),
    );
  }

  const customer = created.get(Roles.customer)!;
  const dropshipper = created.get(Roles.dropshipper)!;

  const makeOrder = async (options: {
    placedBy: User;
    source: ORDER_SOURCE;
    status: ORDER_STATUS;
    items: Array<{ product: Product; quantity: number }>;
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    trackingNumber?: string | null;
    notes?: string | null;
  }) => {
    const totalWholesale = Number(
      options.items
        .reduce(
          (sum, item) => sum + Number(item.product.wholesalePrice) * item.quantity,
          0,
        )
        .toFixed(2),
    );
    const totalRetail = Number(
      options.items
        .reduce(
          (sum, item) => sum + Number(item.product.retailPrice) * item.quantity,
          0,
        )
        .toFixed(2),
    );

    const order = orders.create({
      status: options.status,
      source: options.source,
      customerName: options.customerName,
      customerPhone: options.customerPhone,
      customerAddress: options.customerAddress,
      trackingNumber: options.trackingNumber ?? null,
      notes: options.notes ?? null,
      totalWholesale,
      totalRetail,
      profit: Number((totalRetail - totalWholesale).toFixed(2)),
      placedById: options.placedBy.id,
      supplierId: supplier.id,
      items: options.items.map((item) => ({
        productId: item.product.id,
        quantity: item.quantity,
        priceAtOrder: Number(item.product.retailPrice),
        wholesalePriceAtOrder: Number(item.product.wholesalePrice),
      })),
    });

    return orders.save(order);
  };

  await makeOrder({
    placedBy: customer,
    source: ORDER_SOURCE.B2C,
    status: ORDER_STATUS.DELIVERED,
    items: [
      { product: createdProducts[0], quantity: 1 },
      { product: createdProducts[4], quantity: 2 },
    ],
    customerName: 'Customer',
    customerPhone: '+380 50 111 22 33',
    customerAddress: 'Київ, вул. Хрещатик 1',
    trackingNumber: 'SW-100001',
  });

  await makeOrder({
    placedBy: customer,
    source: ORDER_SOURCE.B2C,
    status: ORDER_STATUS.PROCESSING,
    items: [{ product: createdProducts[2], quantity: 1 }],
    customerName: 'Customer',
    customerPhone: '+380 50 111 22 33',
    customerAddress: 'Київ, вул. Хрещатик 1',
    notes: 'Зателефонувати за годину до доставки',
  });

  const b2bOrder = await makeOrder({
    placedBy: dropshipper,
    source: ORDER_SOURCE.B2B,
    status: ORDER_STATUS.SHIPPED,
    items: [{ product: createdProducts[1], quantity: 2 }],
    customerName: 'Олена Ковальчук',
    customerPhone: '+380 67 444 55 66',
    customerAddress: 'Львів, вул. Соборна 12',
    trackingNumber: 'SW-100002',
  });

  // Дропшиперський баланс = прибуток з B2B-замовлення.
  dropshipper.balance = Number(
    (Number(dropshipper.balance ?? 0) + Number(b2bOrder.profit)).toFixed(2),
  );
  await users.save(dropshipper);

  logger.log(`Demo data created: ${createdProducts.length} products`);

  return true;
}
