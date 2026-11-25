import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { seedIfEmpty } from './seed';
import { StoresService } from './stores/stores.service';

export interface StartServerOptions {
  port?: number;
  host?: string;
  /** Директорія зі зібраним React-застосунком (renderer/dist). */
  staticDir?: string;
}

export interface StartedServer {
  app: INestApplication;
  port: number;
  url: string;
  seeded: boolean;
  close: () => Promise<void>;
}

const logger = new Logger('DesktopApi');

/**
 * Запускає вбудований API всередині Electron main process.
 * Той самий NestJS-код, що й у веб-версії, але з PostgreSQL та
 * роздачею статики — тож застосунок працює в локальній мережі.
 */
export async function startServer(
  options: StartServerOptions = {},
): Promise<StartedServer> {
  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  const config = app.get(ConfigService);
  const prefix = config.get<string>('API_PREFIX', 'api');
  const port = options.port ?? Number(config.get<string>('PORT', '3005'));
  const host = options.host ?? '127.0.0.1';

  // Локальний застосунок: стандартна CSP Helmet блокує inline-стилі React,
  // а сторонній контент сюди не потрапляє (CSP задано в index.html).
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(cookieParser());
  app.setGlobalPrefix(prefix);

  const corsOrigin = config.get<string>('CORS_ORIGIN');

  if (corsOrigin) {
    app.enableCors({
      origin: corsOrigin.split(',').map((origin) => origin.trim()),
      credentials: true,
    });
  }

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();

  // ── Статика: React-збірка + SPA-fallback ────────────────────────
  const staticDir = options.staticDir ?? config.get<string>('STATIC_DIR');

  if (staticDir && fs.existsSync(path.join(staticDir, 'index.html'))) {
    const indexHtml = path.join(staticDir, 'index.html');
    const server = app.getHttpAdapter().getInstance();

    server.use(
      express.static(staticDir, {
        index: 'index.html',
        setHeaders: (response, filePath) => {
          if (filePath.endsWith('index.html')) {
            response.setHeader('Cache-Control', 'no-store');
          }
        },
      }),
    );

    // Будь-який GET поза /api — це маршрут React Router.
    server.use((request, response, next) => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return next();
      }

      if (request.path === `/${prefix}` || request.path.startsWith(`/${prefix}/`)) {
        return next();
      }

      return response.sendFile(indexHtml);
    });
  }

  if (
    config.get<string>('NODE_ENV') !== 'production' ||
    config.get<string>('SWAGGER_ENABLED') === 'true'
  ) {
    const swagger = new DocumentBuilder()
      .setTitle('Swiftly Desktop API')
      .setDescription('Локальний API десктопного застосунку Swiftly')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    SwaggerModule.setup(
      `${prefix}/docs`,
      app,
      SwaggerModule.createDocument(app, swagger),
    );
  }

  await app.init();

  // Перший запуск: створюємо демо-акаунти й каталог.
  let seeded = false;

  try {
    seeded = await seedIfEmpty(app.get(DataSource));
  } catch (error) {
    logger.error(
      `Seed failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  // Старі бази (до появи магазинів) самовідновлюються: дропшиперу
  // створюється магазин. Покупці без store_id не прив'язуються
  // автоматично — лише через реєстраційне посилання магазину.
  try {
    await app.get(StoresService).ensureSetup();
  } catch (error) {
    logger.error(
      `Store setup failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  await app.listen(port, host);

  const url = `http://${host}:${port}`;
  logger.log(`Swiftly API: ${url}/${prefix}`);
  logger.log(
    `Database:    postgres://${config.get<string>('DB_HOST') || 'localhost'}:${config.get<string>('DB_PORT') || '5433'}/${config.get<string>('DB_DATABASE') || 'swiftly'}`,
  );
  if (seeded) {
    logger.log('Demo data created (password for all accounts: password123)');
  }

  return {
    app,
    port,
    url,
    seeded,
    close: () => app.close(),
  };
}

/* Запуск без Electron — зручно для налагодження:
 *   node server/dist/main.js
 */
if (require.main === module) {
  startServer({
    port: Number(process.env.PORT ?? 3005),
    host: process.env.HOST ?? '127.0.0.1',
  })
    .then(() => {
      process.on('SIGINT', () => process.exit(0));
      process.on('SIGTERM', () => process.exit(0));
    })
    .catch((error) => {
      logger.error(error);
      process.exit(1);
    });
}
