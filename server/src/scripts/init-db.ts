#!/usr/bin/env npx ts-node --transpile-only --project tsconfig.json
/**
 * Скрипт ініціалізації бази даних PostgreSQL.
 * Виконує міграції та (опціонально) заповнює тестовими даними.
 *
 * Використання:
 *   npx ts-node --transpile-only --project tsconfig.json src/scripts/init-db.ts [--seed]
 */

import { AppDataSource } from '../config/data-source';
import { seedRealistic } from '../seed-realistic';
import * as process from 'process';

async function main() {
  const shouldSeed = process.argv.includes('--seed');
  const isTest = process.env.NODE_ENV === 'test';

  console.log('🔌 Connecting to database...');

  try {
    await AppDataSource.initialize();
    console.log('✅ Database connected');

    if (!isTest) {
      console.log('🔄 Running migrations...');
      await AppDataSource.runMigrations();
      console.log('✅ Migrations completed');
    }

    if (shouldSeed) {
      console.log('🌱 Seeding realistic data...');
      await seedRealistic(AppDataSource);
      console.log('✅ Seeding completed');
    }

    await AppDataSource.destroy();
    console.log('✅ Database initialization completed');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  }
}

main();