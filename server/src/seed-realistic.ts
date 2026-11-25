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
import { OwnProduct } from './own-products/entities/own-product.entity';
import { OrderItem } from './order-items/entities/order-item.entity';
import { Roles } from './utils/roles';
import { ORDER_SOURCE } from './utils/orderSource';
import { ORDER_STATUS } from './utils/orderStatus';
import { resolveRetailPrice } from './utils/pricing';

const logger = new Logger('RealisticSeed');

const DEMO_MARKUP_PERCENT = 40;

/**
 * Створює максимально правдоподібні тестові дані для ручного тестування та демо.
 * Повністю очищує базу і створює новий набір даних.
 */
export async function seedRealistic(dataSource: DataSource): Promise<boolean> {
  const users = dataSource.getRepository(User);
  const categories = dataSource.getRepository(Category);
  const products = dataSource.getRepository(Product);
  const orders = dataSource.getRepository(Order);
  const orderItems = dataSource.getRepository(OrderItem);
  const stores = dataSource.getRepository(Store);
  const storeProducts = dataSource.getRepository(StoreProduct);
  const ownProducts = dataSource.getRepository(OwnProduct);

  // ── ОЧИСТКА БАЗИ ДАНИХ ─────────────────────────────────────────────
  logger.log('Cleaning database...');
  await dataSource.query('DELETE FROM order_items');
  await dataSource.query('DELETE FROM orders');
  await dataSource.query('DELETE FROM store_products');
  await dataSource.query('DELETE FROM own_products');
  await dataSource.query('DELETE FROM products');
  await dataSource.query('DELETE FROM categories');
  await dataSource.query('DELETE FROM stores');
  await dataSource.query('DELETE FROM users');
  logger.log('Database cleaned');

  const password = await bcrypt.hash('password123', 10);

  // ── КОРИСТУВАЧІ ────────────────────────────────────────────────────
  const accounts: Array<{
    email: string;
    name: string;
    role: Roles;
    balance?: number;
    phone?: string;
    isApproved?: boolean;
  }> = [
    // Адміністратори
    { email: 'admin@swiftly.com', name: 'Олександр Адміністратор', role: Roles.admin },
    { email: 'admin2@swiftly.com', name: 'Марія Менеджер', role: Roles.admin },

    // Постачальники
    {
      email: 'supplier@swiftly.com',
      name: 'ТОВ "ЕлектроТорг"',
      role: Roles.supplier,
      phone: '+380442223344',
    },
    {
      email: 'supplier2@swiftly.com',
      name: 'ФОП Іваненко Петро',
      role: Roles.supplier,
      phone: '+380445556677',
    },
    {
      email: 'supplier3@swiftly.com',
      name: 'ТОВ "МодаСтиль"',
      role: Roles.supplier,
      phone: '+380443334455',
    },

    // Дропшипери
    {
      email: 'dropshipper@swiftly.com',
      name: 'Андрій Дропшипер',
      role: Roles.dropshipper,
      balance: 1250.75,
      phone: '+380501112233',
      isApproved: true,
    },
    {
      email: 'dropshipper2@swiftly.com',
      name: 'Олена Онлайн',
      role: Roles.dropshipper,
      balance: 3420.50,
      phone: '+380502223344',
      isApproved: true,
    },
    {
      email: 'dropshipper3@swiftly.com',
      name: 'Максим Маркетплейс',
      role: Roles.dropshipper,
      balance: 890.00,
      phone: '+380503334455',
      isApproved: true,
    },

    // Покупці
    {
      email: 'customer@swiftly.com',
      name: 'Олена Ковальчук',
      role: Roles.customer,
      phone: '+380501112233',
    },
    {
      email: 'customer2@swiftly.com',
      name: 'Іван Петренко',
      role: Roles.customer,
      phone: '+380504445566',
    },
    {
      email: 'customer3@swiftly.com',
      name: 'Марія Сидоренко',
      role: Roles.customer,
      phone: '+380505556677',
    },
    {
      email: 'customer4@swiftly.com',
      name: 'Андрій Бондаренко',
      role: Roles.customer,
      phone: '+380506667788',
    },
  ];

  const created = new Map<string, User>();

  for (const account of accounts) {
    const user = await users.save(
      users.create({
        email: account.email,
        name: account.name,
        password,
        role: account.role,
        isApproved: account.isApproved ?? true,
        isBlocked: false,
        activationToken: null,
        balance: account.balance ?? 0,
        phone: account.phone ?? null,
      }),
    );
    created.set(account.email, user);
  }

  // ── КАТЕГОРІЇ ──────────────────────────────────────────────────────
  const categoryData: Array<{ name: string; slug: string; description: string }> = [
    { name: 'Електроніка', slug: 'electronics', description: 'Смартфони, навушники, гаджети, аксесуари' },
    { name: 'Одяг', slug: 'clothing', description: 'Одяг для чоловіків, жінок та дітей' },
    { name: 'Взуття', slug: 'footwear', description: 'Кросівки, черевики, сандалі, ботинки' },
    { name: 'Дім та сад', slug: 'home-garden', description: 'Побутова техніка, декор, інструменти, меблі' },
    { name: 'Краса та здоров\'я', slug: 'beauty-health', description: 'Косметика, парфум, БАД, гігієна' },
    { name: 'Спорт та відпочинок', slug: 'sport', description: 'Спорядження, одяг, аксесуари для спорту' },
    { name: 'Автотовар', slug: 'auto', description: 'Автозапчастки, аксесуари, автокосметика' },
    { name: 'Дитячі товари', slug: 'kids', description: 'Іграшки, дитячий одяг, кормлення, гігієна' },
  ];

  const createdCategories: Category[] = [];
  for (const cat of categoryData) {
    createdCategories.push(
      await categories.save(categories.create(cat)),
    );
  }
  const categoryBySlug = new Map(createdCategories.map((c) => [c.slug, c]));

  // ── ПОСТАЧАЛЬНИКИ ─────────────────────────────────────────────────
  const supplier1 = created.get('supplier@swiftly.com')!;
  const supplier2 = created.get('supplier2@swiftly.com')!;
  const supplier3 = created.get('supplier3@swiftly.com')!;

  // ── КАТАЛОГ ТОВАРІВ (реалістичні дані) ─────────────────────────────
  // [sku, name, wholesalePrice, stock, description, categorySlug, supplierEmail]
  const catalogue: Array<[string, string, number, number, string, string, string]> = [
    // Електроніка (supplier1)
    ['WH-E001', 'Бездротові навушники Sony WH-1000XM5', 8500, 45, 'Преміальні навушники з активним шумозаглушенням, 30 год автономності', 'electronics', 'supplier@swiftly.com'],
    ['WH-E002', 'Смарт-годинник Apple Watch Series 9', 12500, 20, 'GPS + Cellular, 45мм, спортовий ремешок', 'electronics', 'supplier@swiftly.com'],
    ['WH-E003', 'Портативна колонка JBL Charge 5', 3200, 60, 'Водонепроникна, 20 год відтворення, пауербанк', 'electronics', 'supplier@swiftly.com'],
    ['WH-E004', 'Мікрофон Blue Yeti USB', 4800, 30, 'Професійний USB мікрофон для стрімінгу та подкастів', 'electronics', 'supplier@swiftly.com'],
    ['WH-E005', 'Робот-пилосос Xiaomi Robot Vacuum S10', 15000, 15, 'Лазерна навігація, миття, 4000 Pa смолення', 'electronics', 'supplier@swiftly.com'],
    ['WH-E006', 'Електрозубна щітка Oral-B iO 9', 6500, 25, 'Магнітна технологія, 7 режимів, AI чистка', 'electronics', 'supplier@swiftly.com'],

    // Одяг (supplier2)
    ['WH-C001', 'Худі оверсайз бавовняне Unisex', 450, 120, '100% бавовна, густа тканина 320 г/м², розміри XS-XXL', 'clothing', 'supplier2@swiftly.com'],
    ['WH-C002', 'Джинси чоловічі Slim Fit', 680, 80, 'Стреч-денім, класичний крій, 5 кишень', 'clothing', 'supplier2@swiftly.com'],
    ['WH-C003', 'Куртка пухова жіноча довга', 2200, 35, 'Натуральний пух 90/10, водовідштовхуюче покриття', 'clothing', 'supplier2@swiftly.com'],
    ['WH-C004', 'Футболка базовка 100% бавовна пак 3 шт', 320, 200, 'Преміальна бавовна, не сїдає, не витягується', 'clothing', 'supplier2@swiftly.com'],
    ['WH-C005', 'Светр вовняний меріносові чоловічий', 1450, 50, '100% меріноса, терморегуляція, не колеться', 'clothing', 'supplier2@swiftly.com'],
    ['WH-C006', 'Шорти спортивні з кишеньми', 380, 150, 'Швидковисихаюча тканина, еластичний пояс', 'clothing', 'supplier2@swiftly.com'],

    // Взуття (supplier2)
    ['WH-F001', 'Кросівки бігові Nike Air Zoom Pegasus 40', 3200, 40, 'React пінна, Zoom Air, дихаюча верха', 'footwear', 'supplier2@swiftly.com'],
    ['WH-F002', 'Кросівкиповсякденні Adidas Ultraboost 23', 4100, 30, 'Boost пінна, Primeknit верха, Continental підошва', 'footwear', 'supplier2@swiftly.com'],
    ['WH-F003', 'Черевики чоловичі шкіряні Chelsea', 2800, 25, 'Натуральна шкіра, гумова підошва, еластичні вставки', 'footwear', 'supplier2@swiftly.com'],
    ['WH-F004', 'Сандалі жіночі ортопедичні', 1200, 60, 'Амортизуюча підошва, регулювані стрічки', 'footwear', 'supplier2@swiftly.com'],

    // Дім та сад (supplier1)
    ['WH-H001', 'Повітряонагрівач керамічний 2000W', 1800, 35, '2 режими нагріву, термостат, захист від перегріву', 'home-garden', 'supplier@swiftly.com'],
    ['WH-H002', 'Робот-пилосос Xiaomi Robot Vacuum S10+', 18500, 12, 'Лазерна навігація, база з автоматичним збором пилу', 'home-garden', 'supplier@swiftly.com'],
    ['WH-H003', 'Вологорегулятор ультразвуковий 4.5L', 1650, 50, 'Тихий режим, гігростат, аромадифузор', 'home-garden', 'supplier@swiftly.com'],
    ['WH-H004', 'Набір посуду Tefal 16 предметів', 2200, 28, 'Титанове покриття, індукція, витримує митку в ПММ', 'home-garden', 'supplier@swiftly.com'],
    ['WH-H005', 'Праска парова Philips PerfectCare 7000', 3500, 22, 'OptimalTemp технологія, не потрібно регулювати температуру', 'home-garden', 'supplier@swiftly.com'],

    // Краса (supplier3)
    ['WH-B001', 'Крем для обличчя La Roche-Posay Toleriane', 850, 80, 'Для чутливої шкіри, без парфену, SPF 20', 'beauty-health', 'supplier3@swiftly.com'],
    ['WH-B002', 'Шампунь Kerastase Nutritive 1000ml', 1800, 45, 'Для сухого волосся, ліпідне відновлення', 'beauty-health', 'supplier3@swiftly.com'],
    ['WH-B003', 'Парфум Dior Sauvage EDP 100ml', 4200, 20, 'Аромат: бергамот, перець, амбра, кедр', 'beauty-health', 'supplier3@swiftly.com'],
    ['WH-B004', 'Сир для обличчя The Ordinary Niacinamide 10%', 450, 120, 'Звужує пори, регулює сало, 30ml', 'beauty-health', 'supplier3@swiftly.com'],

    // Спорт (supplier2)
    ['WH-S001', 'Гантелі регульовані 2x24кг', 3200, 18, 'Швидке перемикання ваги 2-24 кг, міцний замок', 'sport', 'supplier2@swiftly.com'],
    ['WH-S002', 'Коврик для йоги професійний 6мм', 650, 70, 'TPE матеріал, не ковзає, еко-матеріал', 'sport', 'supplier2@swiftly.com'],
    ['WH-S003', 'Еспандер набір 5 рівнів опору', 380, 100, 'Латекс, ручки з пінного матеріалу, сумка для переносу', 'sport', 'supplier2@swiftly.com'],

    // Авто (supplier1)
    ['WH-A001', 'ДВР передній+задній 4K+1080P', 2800, 30, 'Sony IMX415, GPS, WiFi, G-сенсор, паркувальний режим', 'auto', 'supplier@swiftly.com'],
    ['WH-A002', 'Компресор авто цифровий 150 PSI', 950, 45, 'Автовимкнення, підсвітка, набір насадок', 'auto', 'supplier@swiftly.com'],

    // Дитячі товари (supplier3)
    ['WH-K001', 'Конструктор LEGO Classic 900 деталей', 2800, 22, 'Від 4 років, сумісний з усіма наборами LEGO', 'kids', 'supplier3@swiftly.com'],
    ['WH-K002', 'Автокріслення груп 0/1/2/3 ISOFIX', 4500, 15, 'Від 0 до 12 років, 360° оберт, боковий захист', 'kids', 'supplier3@swiftly.com'],
  ];

  const supplierByEmail = {
    'supplier@swiftly.com': supplier1,
    'supplier2@swiftly.com': supplier2,
    'supplier3@swiftly.com': supplier3,
  };

  const createdProducts: Product[] = [];
  for (const item of catalogue) {
    const [sku, name, wholesale, stock, description, categorySlug, supplierEmail] = item;
    const supplier = supplierByEmail[supplierEmail]!;
    const category = categoryBySlug.get(categorySlug)!;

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
          supplierId: supplier.id,
          categoryId: category.id,
        }),
      ),
    );
  }

  // ── ДРОПШИПЕРИ ТА ЇХНІ МАГАЗИНИ ───────────────────────────────────
  const dropshipper1 = created.get('dropshipper@swiftly.com')!;
  const dropshipper2 = created.get('dropshipper2@swiftly.com')!;
  const dropshipper3 = created.get('dropshipper3@swiftly.com')!;

  const dropshippers = [dropshipper1, dropshipper2, dropshipper3];
  const storeNames = ['ТехноСвіт', 'StyleHub', 'ДімКомфорт'];
  const storeSlugs = ['techno-svit', 'style-hub', 'dom-comfort'];
  const storeDescriptions = [
    'Сучасні гаджети та електроніка з доставкою по Україні',
    'Модний одяг, взуття та аксесуари для кожного дня',
    'Все для затишного дому: техніка, декор, текстиль',
  ];

  const createdStores: Store[] = [];
  for (let i = 0; i < dropshippers.length; i++) {
    const ds = dropshippers[i];
    const store = await stores.save(
      stores.create({
        ownerId: ds.id,
        name: storeNames[i],
        slug: storeSlugs[i],
        description: storeDescriptions[i],
        markupPercent: DEMO_MARKUP_PERCENT + i * 5, // 40%, 45%, 50%
        publicToken: randomBytes(12).toString('hex'),
        isActive: true,
      }),
    );
    createdStores.push(store);
  }

  // ── ПРИЗНАЧЕННЯ ТОВАРІВ МАГАЗИНАМ (StoreProduct) ──────────────────
  const storeAssignments: Array<{ storeIndex: number; productSkus: string[] }> = [
    { storeIndex: 0, productSkus: ['WH-E001', 'WH-E002', 'WH-E003', 'WH-E004', 'WH-E005', 'WH-E006', 'WH-A001', 'WH-A002', 'WH-S001', 'WH-S002', 'WH-S003'] },
    { storeIndex: 1, productSkus: ['WH-C001', 'WH-C002', 'WH-C003', 'WH-C004', 'WH-C005', 'WH-C006', 'WH-F001', 'WH-F002', 'WH-F003', 'WH-F004', 'WH-B001', 'WH-B002', 'WH-B003', 'WH-B004'] },
    { storeIndex: 2, productSkus: ['WH-H001', 'WH-H002', 'WH-H003', 'WH-H004', 'WH-H005', 'WH-S001', 'WH-S002', 'WH-S003', 'WH-B001', 'WH-B002', 'WH-K001', 'WH-K002'] },
  ];

  for (const assignment of storeAssignments) {
    const store = createdStores[assignment.storeIndex];
    for (const sku of assignment.productSkus) {
      const product = createdProducts.find((p) => p.sku === sku);
      if (!product) continue;

      const virtualStock = Math.floor(product.stock * (0.6 + Math.random() * 0.3));
      const incomingStock = Math.floor(Math.random() * 20);
      const reorderPoint = Math.max(5, Math.floor(virtualStock * 0.2));
      const retailPrice = Math.random() > 0.3
        ? Number((product.wholesalePrice * (1 + (DEMO_MARKUP_PERCENT + assignment.storeIndex * 5) / 100) * (0.95 + Math.random() * 0.1)).toFixed(2))
        : null;

      await storeProducts.save(
        storeProducts.create({
          storeId: store.id,
          productId: product.id,
          virtualStock,
          incomingStock,
          reorderPoint,
          retailPrice,
          isActive: true,
        }),
      );
    }
  }

  // ── ВЛАСНІ ТОВАРИ ДРОПШИПЕРІВ (OwnProduct) ────────────────────────
  const ownProductsData: Array<{ storeIndex: number; name: string; retailPrice: number; stock: number; description: string; categorySlug: string }> = [
    { storeIndex: 0, name: 'Чохол для iPhone 15 Pro магнітний', retailPrice: 450, stock: 80, description: 'MagSafe сумісний, тонкий, захист камери', categorySlug: 'electronics' },
    { storeIndex: 0, name: 'Кабель USB-C на USB-C 100W 2м', retailPrice: 320, stock: 150, description: 'PD 3.0, екранування, нлонове плетіння', categorySlug: 'electronics' },
    { storeIndex: 1, name: 'Рюкзак міський водостійкий 20L', retailPrice: 1200, stock: 40, description: 'Ноутбук 15.6", водостійка тканина, USB порт', categorySlug: 'clothing' },
    { storeIndex: 1, name: 'Кепка бейсболка унісекс бавовна', retailPrice: 280, stock: 100, description: 'Регулювання, дихаюча тканина, логотип вишивка', categorySlug: 'clothing' },
    { storeIndex: 2, name: 'Набір постільної білизни сатин 3D', retailPrice: 1800, stock: 30, description: 'Європейське білизно, гіпоалергенне, не зморщується', categorySlug: 'home-garden' },
    { storeIndex: 2, name: 'Свічка ароматична соєва "Лаванда-Ваніль"', retailPrice: 350, stock: 60, description: '40 год горіння, натуральні олії, скляна банка', categorySlug: 'home-garden' },
  ];

  for (const item of ownProductsData) {
    const store = createdStores[item.storeIndex];
    const category = categoryBySlug.get(item.categorySlug)!;
    await ownProducts.save(
      ownProducts.create({
        storeId: store.id,
        name: item.name,
        description: item.description,
        retailPrice: item.retailPrice,
        stock: item.stock,
        categoryId: category.id,
        isActive: true,
        images: [],
        sku: `OWN-${randomBytes(4).toString('hex').toUpperCase()}`,
      }),
    );
  }

  // ── КЛІЄНТИ ───────────────────────────────────────────────────────
  const customer1 = created.get('customer@swiftly.com')!;
  const customer2 = created.get('customer2@swiftly.com')!;
  const customer3 = created.get('customer3@swiftly.com')!;
  const customer4 = created.get('customer4@swiftly.com')!;

  customer1.storeId = createdStores[0].id;
  customer2.storeId = createdStores[1].id;
  customer3.storeId = createdStores[2].id;
  customer4.storeId = createdStores[0].id;
  await users.save([customer1, customer2, customer3, customer4]);

  // ── ФУНКЦІЯ СТВОРЕННЯ ЗАМОВЛЕННЯ ──────────────────────────────────
  const makeOrder = async (options: {
    placedBy: User | null;
    source: ORDER_SOURCE;
    status: ORDER_STATUS;
    items: Array<{ product: Product; quantity: number }>;
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    deliveryProvider?: 'novaposhta' | 'manual';
    deliveryType?: 'branch' | 'postomat';
    deliveryCity?: string;
    deliveryWarehouse?: string;
    trackingNumber?: string | null;
    notes?: string | null;
    isDropship?: boolean;
    b2bOrderId?: string | null;
    storeId?: string | null;
  }) => {
    const isWholesalePurchase = options.source === ORDER_SOURCE.B2B;

    let store: Store | null = null;
    if (options.storeId) {
      store = await stores.findOne({ where: { id: options.storeId } });
    } else if (options.placedBy) {
      store = await stores.findOne({ where: { ownerId: options.placedBy.id } });
    }

    const markupPercent = store ? store.markupPercent : DEMO_MARKUP_PERCENT;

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
          let price: number;
          if (isWholesalePurchase) {
            price = wholesale;
          } else if (item.product.id.startsWith?.('OWN-')) {
            price = wholesale;
          } else {
            price = resolveRetailPrice(wholesale, markupPercent);
          }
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
      deliveryProvider: options.deliveryProvider ?? 'novaposhta',
      deliveryType: options.deliveryType ?? 'branch',
      deliveryCity: options.deliveryCity ?? 'Київ',
      deliveryWarehouse: options.deliveryWarehouse ?? 'Відділення №1',
      trackingNumber: options.trackingNumber ?? null,
      notes: options.notes ?? null,
      totalWholesale,
      totalRetail,
      profit,
      placedById: options.placedBy?.id ?? null,
      supplierId: options.items[0].product.supplierId,
      storeId: options.storeId ?? store?.id ?? null,
      dropshipperId: store?.ownerId ?? null,
      isDropship: options.isDropship ?? false,
      b2bOrderId: options.b2bOrderId ?? null,
      items: options.items.map((item) => {
        const wholesale = Number(item.product.wholesalePrice);
        let retail: number;
        if (isWholesalePurchase) {
          retail = wholesale;
        } else if (item.product.id.startsWith?.('OWN-')) {
          retail = wholesale;
        } else {
          retail = resolveRetailPrice(wholesale, markupPercent);
        }
        return {
          productId: item.product.id,
          quantity: item.quantity,
          priceAtOrder: retail,
          wholesalePriceAtOrder: wholesale,
        };
      }),
    });

    return orders.save(order);
  };

  // ── ЗАМОВЛЕННЯ B2C (клієнти купують на вітринах) ──────────────────
  customer1.storeId = createdStores[0].id;
  customer2.storeId = createdStores[1].id;
  customer3.storeId = createdStores[2].id;
  customer4.storeId = createdStores[0].id;
  await users.save([customer1, customer2, customer3, customer4]);

  // Замовлення 1: customer1 -> TechnoSvit (DELIVERED)
  await makeOrder({
    placedBy: customer1,
    source: ORDER_SOURCE.B2C,
    status: ORDER_STATUS.DELIVERED,
    storeId: createdStores[0].id,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-E001')!, quantity: 1 },
      { product: createdProducts.find((p) => p.sku === 'WH-E003')!, quantity: 1 },
    ],
    customerName: 'Олена Ковальчук',
    customerPhone: '+380501112233',
    customerAddress: 'Київ, вул. Хрещатик 1, кв. 15',
    deliveryCity: 'Київ',
    deliveryWarehouse: 'Відділення №1: вул. Хрещатик 15',
    trackingNumber: 'NP-20400012345678',
  });

  // Замовлення 2: customer2 -> StyleHub (SHIPPED)
  await makeOrder({
    placedBy: customer2,
    source: ORDER_SOURCE.B2C,
    status: ORDER_STATUS.SHIPPED,
    storeId: createdStores[1].id,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-C001')!, quantity: 2 },
      { product: createdProducts.find((p) => p.sku === 'WH-F001')!, quantity: 1 },
    ],
    customerName: 'Іван Петренко',
    customerPhone: '+380504445566',
    customerAddress: 'Львів, вул. Шептицького 12, кв. 45',
    deliveryCity: 'Львів',
    deliveryWarehouse: 'Поштомат №12: ТЦ "Форум", вул. Франка 50',
    trackingNumber: 'NP-20400012345679',
  });

  // Замовлення 3: customer3 -> DomComfort (PROCESSING)
  await makeOrder({
    placedBy: customer3,
    source: ORDER_SOURCE.B2C,
    status: ORDER_STATUS.PROCESSING,
    storeId: createdStores[2].id,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-H002')!, quantity: 1 },
    ],
    customerName: 'Марія Сидоренко',
    customerPhone: '+380505556677',
    customerAddress: 'Одеса, вул. Дерибасівська 10, кв. 8',
    deliveryCity: 'Одеса',
    deliveryWarehouse: 'Відділення №5: вул. Пушкінська 25',
    trackingNumber: null,
  });

  // Замовлення 4: customer4 -> TechnoSvit (NEW)
  await makeOrder({
    placedBy: customer4,
    source: ORDER_SOURCE.B2C,
    status: ORDER_STATUS.NEW,
    storeId: createdStores[0].id,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-E002')!, quantity: 1 },
    ],
    customerName: 'Андрій Бондаренко',
    customerPhone: '+380506667788',
    customerAddress: 'Київ, вул. Лесі Українки 5, кв. 100',
    deliveryCity: 'Київ',
    deliveryWarehouse: 'Поштомат №7: ТЦ "Океан", пр. Перемоги 40',
    trackingNumber: null,
  });

  // Замовлення 5: гістьовий (без акаунта) -> StyleHub (DELIVERED)
  await makeOrder({
    placedBy: null,
    source: ORDER_SOURCE.B2C,
    status: ORDER_STATUS.DELIVERED,
    storeId: createdStores[1].id,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-C004')!, quantity: 3 },
    ],
    customerName: 'Гість Демо',
    customerPhone: '+380509998877',
    customerAddress: 'Харків, вул. Сумська 20, офіс 305',
    deliveryCity: 'Харків',
    deliveryWarehouse: 'Відділення №10: ТЦ "Дафі", вул. Харківська 150',
    trackingNumber: 'NP-20400012345680',
  });

  // ── АВТО-B2B ДЛЯ DROPSHIP ЗАМОВЛЕНЬ ────────────────────────────────
  // Авто-B2B для замовлення 1 (customer1 -> TechnoSvit)
  const b2bOrder1 = await makeOrder({
    placedBy: dropshipper1,
    source: ORDER_SOURCE.B2B,
    status: ORDER_STATUS.SHIPPED,
    storeId: null,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-E001')!, quantity: 1 },
      { product: createdProducts.find((p) => p.sku === 'WH-E003')!, quantity: 1 },
    ],
    customerName: 'Олена Ковальчук',
    customerPhone: '+380501112233',
    customerAddress: 'Київ, вул. Хрещатик 1, кв. 15',
    deliveryCity: 'Київ',
    deliveryWarehouse: 'Відділення №1: вул. Хрещатик 15',
    trackingNumber: 'NP-20400012345678',
    isDropship: true,
    b2bOrderId: null,
  });

  // Авто-B2B для замовлення 2 (customer2 -> StyleHub)
  const b2bOrder2 = await makeOrder({
    placedBy: dropshipper2,
    source: ORDER_SOURCE.B2B,
    status: ORDER_STATUS.SHIPPED,
    storeId: null,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-C001')!, quantity: 2 },
      { product: createdProducts.find((p) => p.sku === 'WH-F001')!, quantity: 1 },
    ],
    customerName: 'Іван Петренко',
    customerPhone: '+380504445566',
    customerAddress: 'Львів, вул. Шептицького 12, кв. 45',
    deliveryCity: 'Львів',
    deliveryWarehouse: 'Поштомат №12: ТЦ "Форум", вул. Франка 50',
    trackingNumber: 'NP-20400012345679',
    isDropship: true,
    b2bOrderId: null,
  });

  // Авто-B2B для замовлення 3 (customer3 -> DomComfort)
  const b2bOrder3 = await makeOrder({
    placedBy: dropshipper3,
    source: ORDER_SOURCE.B2B,
    status: ORDER_STATUS.NEW,
    storeId: null,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-H002')!, quantity: 1 },
    ],
    customerName: 'Марія Сидоренко',
    customerPhone: '+380505556677',
    customerAddress: 'Одеса, вул. Дерибасівська 10, кв. 8',
    deliveryCity: 'Одеса',
    deliveryWarehouse: 'Відділення №5: вул. Пушкінська 25',
    trackingNumber: null,
    isDropship: true,
    b2bOrderId: null,
  });

  // Авто-B2B для замовлення 5 (гість -> StyleHub)
  const b2bOrder5 = await makeOrder({
    placedBy: dropshipper2,
    source: ORDER_SOURCE.B2B,
    status: ORDER_STATUS.DELIVERED,
    storeId: null,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-C004')!, quantity: 3 },
    ],
    customerName: 'Гість Демо',
    customerPhone: '+380509998877',
    customerAddress: 'Харків, вул. Сумська 20, офіс 305',
    deliveryCity: 'Харків',
    deliveryWarehouse: 'Відділення №10: ТЦ "Дафі", вул. Харківська 150',
    trackingNumber: 'NP-20400012345680',
    isDropship: true,
    b2bOrderId: null,
  });

  // ── РУЧНІ B2B ЗАКУПІВЛІ (RESTOCK) ДРОПШИПЕРАМИ ────────────────────
  await makeOrder({
    placedBy: dropshipper1,
    source: ORDER_SOURCE.B2B,
    status: ORDER_STATUS.SHIPPED,
    storeId: null,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-E001')!, quantity: 10 },
      { product: createdProducts.find((p) => p.sku === 'WH-E002')!, quantity: 5 },
      { product: createdProducts.find((p) => p.sku === 'WH-E005')!, quantity: 8 },
    ],
    customerName: 'Андрій Дропшипер (TechnoSvit)',
    customerPhone: '+380501112233',
    customerAddress: 'Київ, вул. Бориспатоська 50, склад TechnoSvit',
    deliveryCity: 'Київ',
    deliveryWarehouse: 'Відділення №50: вул. Бориспатоська 50',
    trackingNumber: 'NP-20400012345681',
    isDropship: false,
  });

  await makeOrder({
    placedBy: dropshipper2,
    source: ORDER_SOURCE.B2B,
    status: ORDER_STATUS.DELIVERED,
    storeId: null,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-C001')!, quantity: 20 },
      { product: createdProducts.find((p) => p.sku === 'WH-F001')!, quantity: 10 },
      { product: createdProducts.find((p) => p.sku === 'WH-B001')!, quantity: 15 },
    ],
    customerName: 'Олена Онлайн (StyleHub)',
    customerPhone: '+380502223344',
    customerAddress: 'Львів, вул. Городоцька 120, склад StyleHub',
    deliveryCity: 'Львів',
    deliveryWarehouse: 'Відділення №25: вул. Городоцька 120',
    trackingNumber: 'NP-20400012345682',
    isDropship: false,
  });

  await makeOrder({
    placedBy: dropshipper3,
    source: ORDER_SOURCE.B2B,
    status: ORDER_STATUS.SHIPPED,
    storeId: null,
    items: [
      { product: createdProducts.find((p) => p.sku === 'WH-H002')!, quantity: 5 },
      { product: createdProducts.find((p) => p.sku === 'WH-S001')!, quantity: 10 },
    ],
    customerName: 'Максим Маркетплейс (ДімКомфорт)',
    customerPhone: '+380503334455',
    customerAddress: 'Одеса, вул. Французький бульвар 30, склад ДімКомфорт',
    deliveryCity: 'Одеса',
    deliveryWarehouse: 'Відділення №15: вул. Французький бульвар 30',
    trackingNumber: 'NP-20400012345683',
    isDropship: false,
  });

  // ── ОНОВЛЕННЯ B2B ORDER ID У B2C ЗАМОВЛЕННЯХ ──────────────────────
  const b2cOrders = await orders.find({
    where: { source: ORDER_SOURCE.B2C },
    relations: { items: true },
  });

  const b2bOrders = await orders.find({
    where: { source: ORDER_SOURCE.B2B, isDropship: true },
    relations: { items: true },
  });

  for (const b2c of b2cOrders) {
    const matchingB2B = b2bOrders.find((b2b) =>
      b2b.customerName === b2c.customerName &&
      b2b.customerPhone === b2c.customerPhone &&
      b2b.items.length === b2c.items.length
    );
    if (matchingB2B) {
      b2c.b2bOrderId = matchingB2B.id;
      await orders.save(b2c);
    }
  }

  // ── ОНОВЛЕННЯ БАЛАНСУ ДРОПШИПЕРІВ ─────────────────────────────────
  for (const ds of dropshippers) {
    const dsB2COrders = await orders.find({
      where: { source: ORDER_SOURCE.B2C, dropshipperId: ds.id },
    });
    const totalProfit = dsB2COrders.reduce((sum, o) => sum + Number(o.profit), 0);
    ds.balance = Number((Number(ds.balance ?? 0) + totalProfit).toFixed(2));
    await users.save(ds);
  }

  logger.log(`
===========================================
REALISTIC SEED COMPLETED
===========================================
Users: 12 (2 admin, 3 supplier, 3 dropshipper, 4 customer)
Categories: 8
Products: 32
Stores: 3
StoreProducts: ~37
OwnProducts: 6
Orders: B2C=5, B2B dropship=4, B2B restock=3
===========================================
  `);

  return true;
}