import { registerAs } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import * as path from 'path';

export default registerAs('database', (): TypeOrmModuleOptions => {
  const isDev = process.env.NODE_ENV === 'development';
  const isTest = process.env.NODE_ENV === 'test';

  // Для тестів використовуємо SQLite в пам'яті
  if (isTest) {
    return {
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      dropSchema: true,
      entities: [path.join(__dirname, '..', '**', '*.entity{.ts,.js}')],
    } as unknown as TypeOrmModuleOptions;
  }

  // Для розробки і продакшну - PostgreSQL
  return {
    type: 'postgres',
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5433', 10),
    username: process.env.DB_USERNAME || 'swiftly',
    password: process.env.DB_PASSWORD || 'swiftly',
    database: process.env.DB_DATABASE || 'swiftly',
    synchronize: false, // Завжди false, використовуємо міграції
    logging: isDev ? ['query', 'error', 'warn'] : ['error'],
    entities: [path.join(__dirname, '..', '**', '*.entity{.ts,.js}')],
    migrations: [path.join(__dirname, '..', 'migrations', '*{.ts,.js}')],
    migrationsTableName: 'migrations',
    migrationsRun: true, // Автоматично запускати міграції при старті
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    poolSize: parseInt(process.env.DB_POOL_SIZE || '10', 10),
    extra: {
      max: parseInt(process.env.DB_POOL_SIZE || '10', 10),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    },
  };
});