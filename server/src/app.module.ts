import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { AuthModule } from './auth/auth.module';
import { AdminModule } from './admin/admin.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { HealthModule } from './health/health.module';
import { MailModule } from './mail/mail.module';
import { UsersModule } from './users/users.module';
import { TokensModule } from './tokens/tokens.module';
import { CategoriesModule } from './categories/categories.module';
import { ProductsModule } from './products/products.module';
import { CartsModule } from './carts/carts.module';
import { OrdersModule } from './orders/orders.module';
import { StoresModule } from './stores/stores.module';
import { StorefrontModule } from './storefront/storefront.module';
import { NovaposhtaModule } from './novaposhta/novaposhta.module';

/**
 * Десктопна версія працює на вбудованій базі SQLite (драйвер sql.js),
 * тому Postgres не потрібен. Файл бази лежить у директорії даних
 * застосунку (Electron userData) — шлях передається через DB_PATH.
 */
function resolveSqlJsFile(file: string): string {
  // require.resolve('sql.js') -> node_modules/sql.js/dist/sql-wasm.js
  const distDir = path.dirname(require.resolve('sql.js'));

  return path.join(distDir, file).replace('app.asar', 'app.asar.unpacked');
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Десктопний застосунок не читає .env з диска: усі змінні
      // виставляє Electron main process перед стартом API.
      envFilePath: [],
      ignoreEnvFile: true,
    }),

    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),

    JwtModule.registerAsync({
      global: true,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
      }),
    }),

    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const location =
          config.get<string>('DB_PATH') ||
          path.join(process.cwd(), 'data', 'swiftly.sqlite');

        fs.mkdirSync(path.dirname(location), { recursive: true });

        return {
          type: 'sqljs' as const,
          location,
          autoSave: true,
          // wasm-файл sql.js має бути доступний і всередині asar-архіву
          sqlJsConfig: { locateFile: resolveSqlJsFile },
          autoLoadEntities: true,
          // Локальна одноосібна база — схему тримає synchronize.
          // Для цього застосунку окремі міграції не потрібні.
          synchronize: true,
          logging: ['error'] as const,
        };
      },
    }),

    MailModule,
    AuthModule,
    AdminModule,
    AnalyticsModule,
    HealthModule,
    UsersModule,
    TokensModule,
    CategoriesModule,
    ProductsModule,
    CartsModule,
    OrdersModule,
    StoresModule,
    StorefrontModule,
    NovaposhtaModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
