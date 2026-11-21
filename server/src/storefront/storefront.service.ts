import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { ValidationError } from 'class-validator';
import { Product } from '../products/entities/product.entity';
import { CreateOrderDto } from '../orders/dto/create-order.dto';
import { OrdersService } from '../orders/orders.service';
import { StoresService } from '../stores/stores.service';
import { Store } from '../stores/entities/store.entity';
import { NovaposhtaService } from '../novaposhta/novaposhta.service';
import type { NovaPoshtaWarehouseType } from '../novaposhta/novaposhta.service';
import {
  normalizeMarkup,
  resolveRetailPriceFor,
} from '../utils/pricing';
import { renderStorefrontPage } from './storefront-page';

interface LanAddress {
  label: string;
  address: string;
}

interface StorefrontStatus {
  active: boolean;
  store: {
    id: string;
    name: string;
    slug: string;
    isActive: boolean;
  } | null;
  port: number | null;
  urls: Array<{ label: string; url: string; address: string }>;
  primaryUrl: string | null;
  qrDataUrl: string | null;
  startedAt: string | null;
  warning: string | null;
}

/**
 * Локальна вітрина по Wi-Fi.
 *
 * Дропшипер натискає «Відкрити вітрину» — у застосунку піднімається
 * окремий HTTP-сервер, доступний лише в локальній мережі. Він віддає
 * мобільну сторінку магазину та два API-методи (каталог і замовлення).
 *
 * Навіщо окремий сервер, а не основний Nest:
 *  - основний API слухає 127.0.0.1 і містить адмінку, замовлення всіх
 *    ролей тощо. Виставляти його в мережу небезпечно.
 *  - вітрина — єдина публічна поверхня, і вона обмежена одним магазином
 *    та секретним токеном у шляху.
 */
@Injectable()
export class StorefrontService implements OnModuleDestroy {
  private readonly logger = new Logger(StorefrontService.name);

  private server: Server | null = null;
  private currentStoreId: string | null = null;
  private currentPort: number | null = null;
  private startedAt: string | null = null;

  constructor(
    private readonly storesService: StoresService,
    private readonly ordersService: OrdersService,
    private readonly novaposhtaService: NovaposhtaService,
    private readonly dataSource: DataSource,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.stopServer();
  }

  async status(ownerId: string): Promise<StorefrontStatus> {
    const store = await this.storesService.findByOwner(ownerId);

    if (!store) {
      throw new NotFoundException('У вас ще немає магазину');
    }

    const active = this.server !== null && this.currentStoreId === store.id;
    const urls = active ? this.buildUrls(store) : [];

    return {
      active,
      store: {
        id: store.id,
        name: store.name,
        slug: store.slug,
        isActive: store.isActive,
      },
      port: active ? this.currentPort : null,
      urls,
      primaryUrl: urls[0]?.url ?? null,
      qrDataUrl: urls[0]
        ? await this.toQrDataUrl(urls[0].url)
        : null,
      startedAt: active ? this.startedAt : null,
      warning: active && !urls.some((url) => url.address !== '127.0.0.1')
        ? 'Не знайдено мережевого інтерфейсу. Підключіть комп’ютер до Wi-Fi.'
        : null,
    };
  }

  async start(ownerId: string): Promise<StorefrontStatus> {
    const store = await this.storesService.findByOwner(ownerId);

    if (!store) {
      throw new NotFoundException('У вас ще немає магазину');
    }

    if (!store.isActive) {
      throw new BadRequestException(
        'Магазин вимкнено. Увімкніть його в налаштуваннях і спробуйте ще раз.',
      );
    }

    if (this.server && this.currentStoreId === store.id) {
      return this.status(ownerId);
    }

    await this.stopServer();

    const app = this.createApp();
    const server = createServer(app);

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '0.0.0.0', () => resolve());
    });

    const address = server.address() as AddressInfo;

    this.server = server;
    this.currentStoreId = store.id;
    this.currentPort = address.port;
    this.startedAt = new Date().toISOString();

    this.logger.log(
      `Storefront for "${store.slug}" started on port ${address.port}`,
    );

    return this.status(ownerId);
  }

  async stop(ownerId: string): Promise<StorefrontStatus> {
    const store = await this.storesService.findByOwner(ownerId);

    if (!store) {
      throw new NotFoundException('У вас ще немає магазину');
    }

    await this.stopServer();

    return this.status(ownerId);
  }

  private async stopServer(): Promise<void> {
    if (!this.server) {
      return;
    }

    const server = this.server;

    this.server = null;
    this.currentStoreId = null;
    this.currentPort = null;
    this.startedAt = null;

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      // Якщо якийсь телефон тримає keep-alive з'єднання — не чекаємо вічно.
      setTimeout(resolve, 1500);
    });
  }

  private buildUrls(store: Store): Array<{
    label: string;
    url: string;
    address: string;
  }> {
    const port = this.currentPort;
    const path = `/s/${store.slug}/${store.publicToken}`;

    if (!port) {
      return [];
    }

    const addresses = this.lanAddresses();

    return [
      ...addresses.map((entry) => ({
        label: entry.label,
        address: entry.address,
        url: `http://${entry.address}:${port}${path}`,
      })),
      {
        label: 'Цей комп’ютер',
        address: '127.0.0.1',
        url: `http://127.0.0.1:${port}${path}`,
      },
    ];
  }

  private lanAddresses(): LanAddress[] {
    const result: LanAddress[] = [];

    for (const [iface, entries] of Object.entries(networkInterfaces())) {
      for (const entry of entries ?? []) {
        if (entry.family !== 'IPv4' || entry.internal) {
          continue;
        }

        result.push({
          label: `${iface} · ${entry.address}`,
          address: entry.address,
        });
      }
    }

    // Найімовірніше телефон у тій самій мережі бачить 192.168.x.x.
    const score = (address: string): number => {
      if (address.startsWith('192.168.')) return 0;
      if (address.startsWith('10.')) return 1;
      if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return 2;
      return 3;
    };

    return result.sort((a, b) => score(a.address) - score(b.address));
  }

  private async toQrDataUrl(url: string): Promise<string> {
    return QRCode.toDataURL(url, {
      margin: 1,
      width: 320,
      errorCorrectionLevel: 'M',
      color: { dark: '#0A0A0A', light: '#FFFFFF' },
    });
  }

  private createApp(): express.Express {
    const app = express();

    app.disable('x-powered-by');

    app.use((_req: Request, res: Response, next: NextFunction) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data: https:; " +
          "style-src 'unsafe-inline'; script-src 'unsafe-inline'; " +
          "connect-src 'self'; base-uri 'none'; form-action 'self'",
      );
      next();
    });

    app.use(express.json({ limit: '128kb' }));

    // ── Сторінка вітрини ──────────────────────────────────────
    app.get(
      '/s/:slug/:token',
      this.limit(60, 60_000),
      async (req: Request, res: Response) => {
        const store = await this.resolveStore(
          String(req.params.slug),
          String(req.params.token),
        );

        if (!store) {
          this.notFound(res);
          return;
        }

        res.setHeader('Cache-Control', 'no-store');
        res.type('html').send(renderStorefrontPage());
      },
    );

    // ── Каталог магазину ──────────────────────────────────────
    app.get(
      '/s/:slug/:token/api/products',
      this.limit(180, 60_000),
      async (req: Request, res: Response) => {
        try {
          const store = await this.resolveStore(
            String(req.params.slug),
            String(req.params.token),
          );

          if (!store) {
            this.notFound(res);
            return;
          }

          const markup = normalizeMarkup(store.markupPercent);
          const products = await this.dataSource.getRepository(Product).find({
            where: { isActive: true },
            relations: { category: true },
            order: { createdAt: 'DESC' },
          });

          res.setHeader('Cache-Control', 'no-store');
          res.json({
            store: {
              name: store.name,
              slug: store.slug,
              description: store.description,
            },
            products: products.map((product) => ({
              id: product.id,
              name: product.name,
              description: product.description,
              image: product.images?.[0] ?? null,
              retailPrice: resolveRetailPriceFor(
                product.wholesalePrice,
                markup,
                store.markupRules,
              ),
              stock: product.stock,
              categoryName: product.category?.name ?? null,
            })),
          });
        } catch (error) {
          this.fail(res, error, 'products');
        }
      },
    );

    // ── Довідники Нової Пошти для вітрини ────────────────────
    app.get(
      '/s/:slug/:token/api/novaposhta/cities',
      this.limit(120, 60_000),
      async (req: Request, res: Response) => {
        try {
          const store = await this.resolveStore(
            String(req.params.slug),
            String(req.params.token),
          );

          if (!store) {
            this.notFound(res);
            return;
          }

          const result = await this.novaposhtaService.searchCities(
            String(req.query.q ?? ''),
          );

          res.setHeader('Cache-Control', 'no-store');
          res.json(result);
        } catch (error) {
          this.fail(res, error, 'np-cities');
        }
      },
    );

    app.get(
      '/s/:slug/:token/api/novaposhta/warehouses',
      this.limit(180, 60_000),
      async (req: Request, res: Response) => {
        try {
          const store = await this.resolveStore(
            String(req.params.slug),
            String(req.params.token),
          );

          if (!store) {
            this.notFound(res);
            return;
          }

          const typeParam = String(req.query.type ?? 'all');
          const type: NovaPoshtaWarehouseType = (
            ['branch', 'postomat', 'all'] as const
          ).includes(typeParam as NovaPoshtaWarehouseType)
            ? (typeParam as NovaPoshtaWarehouseType)
            : 'all';

          const result = await this.novaposhtaService.getWarehouses(
            String(req.query.cityRef ?? ''),
            type,
            String(req.query.q ?? ''),
          );

          res.setHeader('Cache-Control', 'no-store');
          res.json(result);
        } catch (error) {
          this.fail(res, error, 'np-warehouses');
        }
      },
    );

    // ── Замовлення з вітрини ──────────────────────────────────
    app.post(
      '/s/:slug/:token/api/orders',
      this.limit(20, 60_000),
      async (req: Request, res: Response) => {
        try {
          const store = await this.resolveStore(
            String(req.params.slug),
            String(req.params.token),
          );

          if (!store) {
            this.notFound(res);
            return;
          }

          const dto = plainToInstance(CreateOrderDto, req.body ?? {});
          const errors = await validate(dto, {
            whitelist: true,
            forbidNonWhitelisted: true,
          });

          if (errors.length > 0) {
            res.status(400).json({ message: firstError(errors) });
            return;
          }

          if (!dto.notes) {
            dto.notes = 'Замовлення з вітрини (Wi-Fi)';
          }

          const order = await this.ordersService.createForStore(
            dto,
            store.id,
            null,
          );

          this.logger.log(
            `Storefront order ${order.id.slice(0, 8)} from "${store.slug}" — ₴${order.totalRetail}`,
          );

          res.status(201).json({
            id: order.id,
            total: Number(order.totalRetail),
            storeName: store.name,
          });
        } catch (error) {
          this.fail(res, error, 'orders');
        }
      },
    );

    app.get('/', (_req: Request, res: Response) => {
      res
        .status(404)
        .type('text')
        .send('Відкрийте посилання або QR-код із застосунку Swiftly.');
    });

    app.use((_req: Request, res: Response) => {
      res.status(404).type('text').send('Not found');
    });

    return app;
  }

  private async resolveStore(
    slug: string,
    token: string,
  ): Promise<Store | null> {
    if (!slug || !token) {
      return null;
    }

    const store = await this.storesService.findBySlug(slug);

    if (!store || !store.isActive || !store.publicToken) {
      return null;
    }

    const expected = Buffer.from(store.publicToken);
    const actual = Buffer.from(token);

    if (
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    ) {
      return null;
    }

    return store;
  }

  private notFound(res: Response): void {
    res
      .status(404)
      .type('text')
      .send('Вітрину не знайдено. Відкрийте актуальне посилання із застосунку.');
  }

  private fail(res: Response, error: unknown, scope: string): void {
    if (error instanceof HttpException) {
      const status = error.getStatus();
      const payload = error.getResponse();
      const message =
        typeof payload === 'string'
          ? payload
          : ((payload as { message?: string | string[] }).message ??
            'Не вдалося обробити запит');

      this.logger.warn(
        `Storefront ${scope}: ${status} ${Array.isArray(message) ? message.join('; ') : message}`,
      );

      if (!res.headersSent) {
        res.status(status).json({ message });
      }

      return;
    }

    this.logger.error(
      `Storefront ${scope} failed: ${error instanceof Error ? error.message : String(error)}`,
    );

    if (!res.headersSent) {
      res.status(500).json({ message: 'Внутрішня помилка магазину' });
    }
  }

  /** Простий ліміт запитів на IP — захист від випадкового флуду. */
  private limit(limit: number, windowMs: number) {
    const buckets = new Map<string, { count: number; resetAt: number }>();

    return (req: Request, res: Response, next: NextFunction): void => {
      const key = req.socket.remoteAddress ?? 'unknown';
      const now = Date.now();
      const bucket = buckets.get(key);

      if (!bucket || bucket.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        next();
        return;
      }

      bucket.count += 1;

      if (bucket.count > limit) {
        res
          .status(429)
          .json({ message: 'Забагато запитів. Спробуйте за хвилину.' });
        return;
      }

      if (buckets.size > 500) {
        for (const [bucketKey, value] of buckets) {
          if (value.resetAt <= now) {
            buckets.delete(bucketKey);
          }
        }
      }

      next();
    };
  }
}

function firstError(errors: ValidationError[]): string {
  for (const error of errors) {
    if (error.constraints) {
      return Object.values(error.constraints)[0] ?? 'Некоректні дані';
    }

    if (error.children?.length) {
      const nested = firstError(error.children);

      if (nested) {
        return nested;
      }
    }
  }

  return 'Некоректні дані замовлення';
}
