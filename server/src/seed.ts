import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { User } from './users/entities/user.entity';
import { Category } from './categories/entities/category.entity';
import { Product } from './products/entities/product.entity';
import { Order } from './orders/entities/order.entity';
import { Store } from './stores/entities/store.entity';
import { StoreProduct } from './store-products/entities/store-product.entity';
import { Roles } from './utils/roles';
import { ORDER_SOURCE } from './utils/orderSource';
import { ORDER_STATUS } from './utils/orderStatus';
import { resolveRetailPrice } from './utils/pricing';

const logger = new Logger('Seed');

const DEMO_MARKUP_PERCENT = 40;

/**
 * Перший запуск десктопного застосунку: створює демо-акаунти,
 * магазин дропшипера, каталог і кілька замовлень, щоб панелі не були порожні.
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
  const stores = dataSource.getRepository(Store);
  const storeProducts = dataSource.getRepository(StoreProduct);

  const password = await bcrypt.hash('password123', 10);

  const accounts: Array<{
    email: string;
    name: string;
    role: Roles;
    balance?: number;
  }> = [
    { email: 'admin@swiftly.com', name: 'Адмін', role: Roles.admin },
    {
      email: 'supplier@swiftly.com',
      name: 'ТОВ "ЕлектроТорг"',
      role: Roles.supplier,
    },
    {
      email: 'supplier2@swiftly.com',
      name: 'ФОП МодаСтиль',
      role: Roles.supplier,
    },
    {
      email: 'dropshipper@swiftly.com',
      name: 'Дропшипер',
      role: Roles.dropshipper,
      balance: 0,
    },
    {
      email: 'customer@swiftly.com',
      name: 'Покупець',
      role: Roles.customer,
    },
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

  // ── Магазин дропшипера: саме він є публічною вітриною ──────────
  const dropshipper = created.get(Roles.dropshipper)!;
  const customer = created.get(Roles.customer)!;

  const store = await stores.save(
    stores.create({
      ownerId: dropshipper.id,
      name: 'Демо-магазин Swiftly',
      slug: 'swiftly-demo',
      description: 'Демонстраційний магазин дропшипера',
      markupPercent: DEMO_MARKUP_PERCENT,
      publicToken: randomBytes(12).toString('hex'),
      isActive: true,
    }),
  );

  customer.storeId = store.id;
  await users.save(customer);

  const categoryRows: Array<[string, string, string]> = [
    ['Електроніка', 'electronics', 'Електроніка та гаджети'],
    ['Одяг', 'clothing', 'Одяг і аксесуари'],
    ['Дім', 'home', 'Дім і побут'],
    ['Краса', 'beauty', 'Краса та догляд'],
  ];

  const createdCategories: Category[] = [];

  for (const [name, slug, description] of categoryRows) {
    createdCategories.push(
      await categories.save(
        categories.create({
          name,
          slug,
          description,
        }),
      ),
    );
  }

  const supplier1 = created.get(Roles.supplier)!;
  const supplier2 = await users.findOne({ where: { email: 'supplier2@swiftly.com' } });
  const categoryBySlug = new Map(
    createdCategories.map((category) => [category.slug, category]),
  );

  // Товари від першого постачальника (ЕлектроТорг) — електроніка
  const electronicsCatalogue: Array<[string, string, number, number, string, string]> = [
    ['WH-1001', 'Бездротові навушники', 45, 25, 'Бездротові навушники з активним шумозаглушенням', 'electronics'],
    ['WH-1002', 'Смарт-годинник', 90, 15, 'Смарт-годинник із пульсометром і GPS', 'electronics'],
    ['WH-1007', 'Портативна колонка', 35, 20, 'Bluetooth колонка з басом, 10 год автономності', 'electronics'],
    ['WH-1008', 'Зарядний пристрій 65W', 22, 30, 'GaN зарядка USB-C PD 3.0', 'electronics'],
  ];

  // Товари від другого постачальника (МодаСтиль) — одяг та побут
  const fashionCatalogue: Array<[string, string, number, number, string, string]> = [
    ['WH-1003', 'Бігові кросівки', 30, 40, 'Легкі бігові кросівки для щоденних тренувань', 'clothing'],
    ['WH-1004', 'Бавовняна футболка', 8, 80, 'Базова футболка зі 100% бавовни', 'clothing'],
    ['WH-1009', 'Джинси чоловічі', 25, 50, 'Класичні джинси прямий крій', 'clothing'],
    ['WH-1010', 'Худі жіноче', 20, 35, 'Тепле худі з капюшоном', 'clothing'],
    ['WH-1005', 'Керамічна чашка', 5, 60, 'Керамічна чашка 350 мл, ручна робота', 'home'],
    ['WH-1006', 'Ароматична свічка', 7, 35, 'Ароматична свічка з соєвого воску', 'beauty'],
  ];

  const createdProducts: Product[] = [];

  // Створюємо товари від першого постачальника
  for (const item of electronicsCatalogue) {
    const [sku, name, wholesale, stock, description, categorySlug] = item;

    createdProducts.push(
      await products.save(
        products.create({
          sku,
          name,
          description,
          wholesalePrice: wholesale,
          stock,
          images: [],
          isActive: true,
          supplierId: supplier1.id,
          categoryId: (categoryBySlug.get(categorySlug) ?? createdCategories[0]).id,
        }),
      ),
    );
  }

  // Створюємо товари від другого постачальника
  if (supplier2) {
    for (const item of fashionCatalogue) {
      const [sku, name, wholesale, stock, description, categorySlug] = item;

      createdProducts.push(
        await products.save(
          products.create({
            sku,
            name,
            description,
            wholesalePrice: wholesale,
            stock,
            images: [],
            isActive: true,
            supplierId: supplier2.id,
            categoryId: (categoryBySlug.get(categorySlug) ?? createdCategories[0]).id,
          }),
        ),
      );
    }
  }

  // ── Призначення товарів магазину дропшипера ──────────────────────
  // У реальному дропшипінгу дропшипер обирає, що продавати.
  // Тут для демо призначаємо всі товари з віртуальними залишками.
  for (const product of createdProducts) {
    await storeProducts.save(
      storeProducts.create({
        storeId: store.id,
        productId: product.id,
        virtualStock: product.stock, // Початково дорівнює глобальному
        isActive: true,
      }),
    );
  }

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
    const isWholesalePurchase = options.source === ORDER_SOURCE.B2B;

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
        .reduce((sum, item) => {
          const wholesale = Number(item.product.wholesalePrice);
          const price = isWholesalePurchase
            ? wholesale
            : resolveRetailPrice(wholesale, DEMO_MARKUP_PERCENT);

          return sum + price * item.quantity;
        }, 0)
        .toFixed(2),
    );

    const profit = isWholesalePurchase
      ? 0
      : Number((totalRetail - totalWholesale).toFixed(2));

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
      profit,
      placedById: options.placedBy.id,
      supplierId: supplier1.id,
      storeId: store.id,
      dropshipperId: dropshipper.id,
      items: options.items.map((item) => ({
        productId: item.product.id,
        quantity: item.quantity,
        priceAtOrder: isWholesalePurchase
          ? Number(item.product.wholesalePrice)
          : resolveRetailPrice(
              item.product.wholesalePrice,
              DEMO_MARKUP_PERCENT,
            ),
        wholesalePriceAtOrder: Number(item.product.wholesalePrice),
      })),
    });

    return orders.save(order);
  };

  const firstOrder = await makeOrder({
    placedBy: customer,
    source: ORDER_SOURCE.B2C,
    status: ORDER_STATUS.DELIVERED,
    items: [
      { product: createdProducts[0], quantity: 1 },
      { product: createdProducts[4], quantity: 2 },
    ],
    customerName: 'Покупець Демо',
    customerPhone: '+380 50 111 22 33',
    customerAddress: 'Київ, вул. Хрещатик 1',
    trackingNumber: 'SW-100001',
  });

  const secondOrder = await makeOrder({
    placedBy: customer,
    source: ORDER_SOURCE.B2C,
    status: ORDER_STATUS.PROCESSING,
    items: [{ product: createdProducts[2], quantity: 1 }],
    customerName: 'Покупець Демо',
    customerPhone: '+380 50 111 22 33',
    customerAddress: 'Київ, вул. Хрещатик 1',
    notes: 'Зателефонувати за годину до доставки',
  });

  // Дропшипер докуповує товар у постачальника за оптовою ціною (B2B).
  await makeOrder({
    placedBy: dropshipper,
    source: ORDER_SOURCE.B2B,
    status: ORDER_STATUS.SHIPPED,
    items: [{ product: createdProducts[1], quantity: 2 }],
    customerName: 'Олена Ковальчук',
    customerPhone: '+380 67 444 55 66',
    customerAddress: 'Львів, вулиця Соборна 12',
    trackingNumber: 'SW-100002',
  });

  // Баланс дропшипера = прибуток з роздрібних продажів його магазину.
  dropshipper.balance = Number(
    (Number(dropshipper.balance ?? 0) +
      Number(firstOrder.profit) +
      Number(secondOrder.profit)).toFixed(2),
  );
  await users.save(dropshipper);

  logger.log(
    `Demo data created: ${createdProducts.length} products, store "${store.slug}"`,
  );

  return true;
}