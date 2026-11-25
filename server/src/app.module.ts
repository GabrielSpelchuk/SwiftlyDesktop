import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as path from 'node:path';
import databaseConfig from './config/database.config';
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
 * Десктопна версія працює на PostgreSQL.
 * З'єднання налаштовується через змінні середовища:
 * DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD, DB_DATABASE
 * Electron main process виставляє ці змінні перед стартом API.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Десктопний застосунок не читає .env з диска: усі змінні
      // виставляє Electron main process перед стартом API.
      envFilePath: [],
      ignoreEnvFile: true,
      load: [databaseConfig],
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
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const isTest = config.get<string>('NODE_ENV') === 'test';

        if (config.get<string>('DB_TYPE') === 'sqlite' || isTest) {
          // Для тестів - SQLite в пам'яті
          return {
            type: 'sqlite',
            database: ':memory:',
            synchronize: true,
            dropSchema: true,
            entities: ['dist/**/*.entity{.ts,.js}'],
          } as any;
        }

        // PostgreSQL конфігурація
        return {
          type: 'postgres',
          host: config.get<string>('DB_HOST') || 'localhost',
          port: parseInt(String(config.get<string>('DB_PORT') || '5433'), 10),
          username: config.get<string>('DB_USERNAME') || 'swiftly',
          password: config.get<string>('DB_PASSWORD') || 'swiftly',
          database: config.get<string>('DB_DATABASE') || 'swiftly',
          synchronize: false, // Завжди false, використовуємо міграції
          logging: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
          entities: [path.join(__dirname, '**', '*.entity{.ts,.js}')],
          migrations: [path.join(__dirname, 'migrations', '*{.ts,.js}')],
          migrationsTableName: 'migrations',
          migrationsRun: true, // Автоматично запускати міграції при старті
          ssl: config.get<string>('DB_SSL') === 'true' ? { rejectUnauthorized: false } : false,
          poolSize: config.get<number>('DB_POOL_SIZE') || 10,
          extra: {
            max: config.get<number>('DB_POOL_SIZE') || 10,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 5000,
          },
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
