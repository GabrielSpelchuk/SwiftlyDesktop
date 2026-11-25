import { DataSource, DataSourceOptions } from 'typeorm';
import * as path from 'path';
import * as dotenv from 'dotenv';

// CLI-команди (міграції, seed) запускаються з теку server/,
// тому .env шукаємо в корені desktop/.
dotenv.config({ path: path.resolve(__dirname, '..', '..', '..', '.env') });

/**
 * DataSource для TypeORM CLI (міграції, seed).
 * Використовує змінні середовища з .env файлу.
 */
export const dataSourceOptions: DataSourceOptions = {
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5433', 10),
  username: process.env.DB_USERNAME || 'swiftly',
  password: process.env.DB_PASSWORD || 'swiftly',
  database: process.env.DB_DATABASE || 'swiftly',
  synchronize: false,
  logging: process.env.NODE_ENV === 'development',
  entities: [path.join(__dirname, '..', '**', '*.entity{.ts,.js}')],
  migrations: [path.join(__dirname, '..', 'migrations', '*{.ts,.js}')],
  migrationsTableName: 'migrations',
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
};

export const AppDataSource = new DataSource(dataSourceOptions);