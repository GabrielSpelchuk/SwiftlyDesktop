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
import { renderCustomerRegisterPage } from './storefront-register-page';
import { UsersService } from '../users/users.service';
import { MailService } from '../mail/mail.service';
import { CreateCustomerDto } from '../users/dto/create-customer.dto';
import { StoreProductsService } from '../store-products/store-products.service';
import { OwnProductsService } from '../own-products/own-products.service';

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
  registrationUrl: string | null;
  qrDataUrl: string | null;
  startedAt: string | null;
  warning: string | null;
}

/**
 * Р›РѕРєР°Р»СЊРЅР° РІС–С‚СЂРёРЅР° РїРѕ Wi-Fi.
 *
 * Р”СЂРѕРїС€РёРїРµСЂ РЅР°С‚РёСЃРєР°С” В«Р’С–РґРєСЂРёС‚Рё РІС–С‚СЂРёРЅСѓВ» вЂ” Сѓ Р·Р°СЃС‚РѕСЃСѓРЅРєСѓ РїС–РґРЅС–РјР°С”С‚СЊСЃСЏ
 * РѕРєСЂРµРјРёР№ HTTP-СЃРµСЂРІРµСЂ, РґРѕСЃС‚СѓРїРЅРёР№ Р»РёС€Рµ РІ Р»РѕРєР°Р»СЊРЅС–Р№ РјРµСЂРµР¶С–. Р’С–РЅ РІС–РґРґР°С”
 * РјРѕР±С–Р»СЊРЅСѓ СЃС‚РѕСЂС–РЅРєСѓ РјР°РіР°Р·РёРЅСѓ С‚Р° РґРІР° API-РјРµС‚РѕРґРё (РєР°С‚Р°Р»РѕРі С– Р·Р°РјРѕРІР»РµРЅРЅСЏ).
 *
 * РќР°РІС–С‰Рѕ РѕРєСЂРµРјРёР№ СЃРµСЂРІРµСЂ, Р° РЅРµ РѕСЃРЅРѕРІРЅРёР№ Nest:
 *  - РѕСЃРЅРѕРІРЅРёР№ API СЃР»СѓС…Р°С” 127.0.0.1 С– РјС–СЃС‚РёС‚СЊ Р°РґРјС–РЅРєСѓ, Р·Р°РјРѕРІР»РµРЅРЅСЏ РІСЃС–С…
 *    СЂРѕР»РµР№ С‚РѕС‰Рѕ. Р’РёСЃС‚Р°РІР»СЏС‚Рё Р№РѕРіРѕ РІ РјРµСЂРµР¶Сѓ РЅРµР±РµР·РїРµС‡РЅРѕ.
 *  - РІС–С‚СЂРёРЅР° вЂ” С”РґРёРЅР° РїСѓР±Р»С–С‡РЅР° РїРѕРІРµСЂС…РЅСЏ, С– РІРѕРЅР° РѕР±РјРµР¶РµРЅР° РѕРґРЅРёРј РјР°РіР°Р·РёРЅРѕРј
 *    С‚Р° СЃРµРєСЂРµС‚РЅРёРј С‚РѕРєРµРЅРѕРј Сѓ С€Р»СЏС…Сѓ.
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
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
    private readonly storeProductsService: StoreProductsService,
    private readonly ownProductsService: OwnProductsService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.stopServer();
  }

  async status(ownerId: string): Promise<StorefrontStatus> {
    const store = await this.storesService.findByOwner(ownerId);

    if (!store) {
      throw new NotFoundException('РЈ РІР°СЃ С‰Рµ РЅРµРјР°С” РјР°РіР°Р·РёРЅСѓ');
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
      registrationUrl: urls[0] ? `${urls[0].url}/register` : null,
      qrDataUrl: urls[0]
        ? await this.toQrDataUrl(urls[0].url)
        : null,
      startedAt: active ? this.startedAt : null,
      warning: active && !urls.some((url) => url.address !== '127.0.0.1')
        ? 'РќРµ Р·РЅР°Р№РґРµРЅРѕ РјРµСЂРµР¶РµРІРѕРіРѕ С–РЅС‚РµСЂС„РµР№СЃСѓ. РџС–РґРєР»СЋС‡С–С‚СЊ РєРѕРјРївЂ™СЋС‚РµСЂ РґРѕ Wi-Fi.'
        : null,
    };
  }

  async start(ownerId: string): Promise<StorefrontStatus> {
    const store = await this.storesService.findByOwner(ownerId);

    if (!store) {
      throw new NotFoundException('РЈ РІР°СЃ С‰Рµ РЅРµРјР°С” РјР°РіР°Р·РёРЅСѓ');
    }

    if (!store.isActive) {
      throw new BadRequestException(
        'РњР°РіР°Р·РёРЅ РІРёРјРєРЅРµРЅРѕ. РЈРІС–РјРєРЅС–С‚СЊ Р№РѕРіРѕ РІ РЅР°Р»Р°С€С‚СѓРІР°РЅРЅСЏС… С– СЃРїСЂРѕР±СѓР№С‚Рµ С‰Рµ СЂР°Р·.',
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
      throw new NotFoundException('РЈ РІР°СЃ С‰Рµ РЅРµРјР°С” РјР°РіР°Р·РёРЅСѓ');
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
      // РЇРєС‰Рѕ СЏРєРёР№СЃСЊ С‚РµР»РµС„РѕРЅ С‚СЂРёРјР°С” keep-alive Р·'С”РґРЅР°РЅРЅСЏ вЂ” РЅРµ С‡РµРєР°С”РјРѕ РІС–С‡РЅРѕ.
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
        label: 'Р¦РµР№ РєРѕРјРївЂ™СЋС‚РµСЂ',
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
          label: `${iface} В· ${entry.address}`,
          address: entry.address,
        });
      }
    }

    // РќР°Р№С–РјРѕРІС–СЂРЅС–С€Рµ С‚РµР»РµС„РѕРЅ Сѓ С‚С–Р№ СЃР°РјС–Р№ РјРµСЂРµР¶С– Р±Р°С‡РёС‚СЊ 192.168.x.x.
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

    // в”Ђв”Ђ РЎС‚РѕСЂС–РЅРєР° РІС–С‚СЂРёРЅРё в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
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

    // в”Ђв”Ђ РљР°С‚Р°Р»РѕРі РјР°РіР°Р·РёРЅСѓ в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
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
          // Товари постачальників, призначені магазину
          const assignedLinks = await this.storeProductsService.findAssignedForStore(store.id);
          // Власні товари дропшипера
          const ownProducts = await this.ownProductsService.findActiveForStore(store.id);

          res.setHeader('Cache-Control', 'no-store');
          res.json({
            store: {
              name: store.name,
              slug: store.slug,
              description: store.description,
            },
            products: [
              ...assignedLinks.map((link) => ({
                id: link.product.id,
                name: link.product.name,
                description: link.product.description,
                image: link.product.images?.[0] ?? null,
                retailPrice: link.retailPrice !== null
                  ? Number(link.retailPrice)
                  : resolveRetailPriceFor(
                      link.product.wholesalePrice,
                      markup,
                      store.markupRules,
                    ),
                stock: link.virtualStock,
                categoryName: link.product.category?.name ?? null,
              })),
              ...ownProducts.map((own) => ({
                id: own.id,
                name: own.name,
                description: own.description,
                image: own.images?.[0] ?? null,
                retailPrice: Number(own.retailPrice),
                stock: own.stock,
                categoryName: own.category?.name ?? null,
              })),
            ],
          });
        } catch (error) {
          this.fail(res, error, 'products');
        }
      },
    );

    // в”Ђв”Ђ Р”РѕРІС–РґРЅРёРєРё РќРѕРІРѕС— РџРѕС€С‚Рё РґР»СЏ РІС–С‚СЂРёРЅРё в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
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

    // в”Ђв”Ђ Р РµС”СЃС‚СЂР°С†С–СЏ РїРѕРєСѓРїС†СЏ Р·Р° РїРѕСЃРёР»Р°РЅРЅСЏРј РјР°РіР°Р·РёРЅСѓ в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
    app.get(
      '/s/:slug/:token/register',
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
        res
          .type('html')
          .send(renderCustomerRegisterPage(store.name));
      },
    );

    // в”Ђв”Ђ Р—Р°РјРѕРІР»РµРЅРЅСЏ Р· РІС–С‚СЂРёРЅРё в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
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

    // в”Ђв”Ђ Р РµС”СЃС‚СЂР°С†С–СЏ РїРѕРєСѓРїС†СЏ С‡РµСЂРµР· РІС–С‚СЂРёРЅСѓ в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
    // РџРѕРєСѓРїРµС†СЊ СЂРµС”СЃС‚СЂСѓС”С‚СЊСЃСЏ СЃР°РјРµ Р·Р° storefront-РїРѕСЃРёР»Р°РЅРЅСЏРј, С‚РѕРјСѓ
    // Р°РІС‚РѕРјР°С‚РёС‡РЅРѕ РїСЂРёРІвЂ™СЏР·СѓС”С‚СЊСЃСЏ РґРѕ С†СЊРѕРіРѕ РјР°РіР°Р·РёРЅСѓ. РЈ РіРѕР»РѕРІРЅРѕРјСѓ API С‚Р°РєСѓ
    // СЂРµС”СЃС‚СЂР°С†С–СЋ РїСЂРёС…РѕРІР°РЅРѕ: С‚Р°Рј РґРѕСЃС‚СѓРїРЅС– Р»РёС€Рµ РґСЂРѕРїС€РёРїРµСЂРё Р№ РїРѕСЃС‚Р°С‡Р°Р»СЊРЅРёРєРё.
    app.post(
      '/s/:slug/:token/api/auth/register',
      this.limit(5, 60_000),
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

          const dto = plainToInstance(CreateCustomerDto, req.body ?? {});

          const errors = await validate(dto, {
            whitelist: true,
            forbidNonWhitelisted: true,
          });

          if (errors.length > 0) {
            res.status(400).json({ message: firstError(errors) });
            return;
          }

          const user = await this.usersService.registerCustomer(dto, store.id);
          const activationToken = user.activationToken;

          if (activationToken) {
            await this.mailService.sendActivationEmail(user.email, activationToken);
          }

          res.status(201).json({
            message: activationToken
              ? 'Р РµС”СЃС‚СЂР°С†С–СЏ СѓСЃРїС–С€РЅР°. РџРµСЂРµРІС–СЂС‚Рµ РїРѕС€С‚Сѓ РґР»СЏ Р°РєС‚РёРІР°С†С–С—.'
              : `Р РµС”СЃС‚СЂР°С†С–СЏ СѓСЃРїС–С€РЅР°. РђРєР°СѓРЅС‚ РїСЂРёРІвЂ™СЏР·Р°РЅРѕ РґРѕ РјР°РіР°Р·РёРЅСѓ В«${store.name}В».`,
            activationRequired: Boolean(activationToken),
            user: {
              id: user.id,
              email: user.email,
              name: user.name,
              storeId: store.id,
            },
          });
        } catch (error) {
          this.fail(res, error, 'auth-register');
        }
      },
    );

    app.get('/', (_req: Request, res: Response) => {
      res
        .status(404)
        .type('text')
        .send('Р’С–РґРєСЂРёР№С‚Рµ РїРѕСЃРёР»Р°РЅРЅСЏ Р°Р±Рѕ QR-РєРѕРґ С–Р· Р·Р°СЃС‚РѕСЃСѓРЅРєРєСѓ Swiftly.');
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
      .send('Р’С–С‚СЂРёРЅСѓ РЅРµ Р·РЅР°Р№РґРµРЅРѕ. Р’С–РґРєСЂРёР№С‚Рµ Р°РєС‚СѓР°Р»СЊРЅРµ РїРѕСЃРёР»Р°РЅРЅСЏ С–Р· Р·Р°СЃС‚РѕСЃСѓРЅРєСѓ.');
  }

  private fail(res: Response, error: unknown, scope: string): void {
    if (error instanceof HttpException) {
      const status = error.getStatus();
      const payload = error.getResponse();
      const message =
        typeof payload === 'string'
          ? payload
          : ((payload as { message?: string | string[] }).message ??
            'РќРµ РІРґР°Р»РѕСЃСЏ РѕР±СЂРѕР±РёС‚Рё Р·Р°РїРёС‚');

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
      res.status(500).json({ message: 'Р’РЅСѓС‚СЂС–С€РЅСЏ РїРѕРјРёР»РєР° РјР°РіР°Р·РёРЅСѓ' });
    }
  }

  /** РџСЂРѕСЃС‚РёР№ Р»С–РјС–С‚ Р·Р°РїРёС‚С–РІ РЅР° IP вЂ” Р·Р°С…РёСЃС‚ РІС–Рґ РІРёРїР°РґРєРѕРІРѕРіРѕ С„Р»СѓРґСѓ. */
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
          .json({ message: 'Р—Р°Р±Р°РіР°С‚Рѕ Р·Р°РїРёС‚С–РІ. РЎРїСЂРѕР±СѓР№С‚Рµ Р·Р° С…РІРёР»РёРЅСѓ.' });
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
      return Object.values(error.constraints)[0] ?? 'РќРµРєРѕСЂРµРєС‚РЅС– РґР°РЅС–';
    }

    if (error.children?.length) {
      const nested = firstError(error.children);

      if (nested) {
        return nested;
      }
    }
  }

  return 'РќРµРєРѕСЂРµРєС‚РЅС– РґР°РЅС– Р·Р°РјРѕРІР»РµРЅРЅСЏ';
}
