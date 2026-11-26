'use strict';

/**
 * E2E runner для Swiftly Desktop.
 *
 * 1. Створює окрему БД swiftly_e2e (реальна swiftly не чіпається).
 * 2. Запускає міграції та реалістичний seed.
 * 3. Стартує Electron з --e2e на цій БД та ізольованим профілем.
 * 4. Після успіху видаляє тестову БД; після падіння залишає для дебагу.
 */

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('pg');

const desktopDir = path.resolve(__dirname, '..');
const TEST_DB = 'swiftly_e2e';

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5433),
  user: process.env.DB_USERNAME || 'swiftly',
  password: process.env.DB_PASSWORD || 'swiftly',
};

const baseDbEnv = {
  DB_HOST: String(dbConfig.host),
  DB_PORT: String(dbConfig.port),
  DB_USERNAME: dbConfig.user,
  DB_PASSWORD: dbConfig.password,
  DB_DATABASE: TEST_DB,
};

async function recreateDatabase() {
  const client = new Client({ ...dbConfig, database: 'postgres' });

  await client.connect();

  try {
    await client.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${TEST_DB}`);
    console.log(`E2E database recreated: ${TEST_DB}`);
  } finally {
    await client.end();
  }
}

async function dropDatabase() {
  const client = new Client({ ...dbConfig, database: 'postgres' });

  await client.connect();

  try {
    await client.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    console.log(`E2E database removed: ${TEST_DB}`);
  } finally {
    await client.end();
  }
}

function initializeDatabase() {
  console.log('E2E: running migrations and seed...');

  const result = spawnSync(
    process.execPath,
    ['server/dist/scripts/init-db.js', '--seed'],
    {
      cwd: desktopDir,
      env: { ...process.env, NODE_ENV: 'production', ...baseDbEnv },
      stdio: 'inherit',
    },
  );

  if (result.status !== 0) {
    throw new Error(`Database initialization failed (exit ${result.status})`);
  }
}

async function runElectron() {
  const electronPath = require('electron');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swiftly-e2e-'));

  console.log(`E2E: isolated profile ${userDataDir}`);
  console.log('E2E: launching Electron...');

  const child = spawn(electronPath, ['.', '--e2e'], {
    cwd: desktopDir,
    env: {
      ...process.env,
      ...baseDbEnv,
      SWIFTLY_USER_DATA_DIR: userDataDir,
      E2E_CUSTOMER_SUFFIX: String(Date.now()),
    },
    stdio: 'inherit',
  });

  const code = await new Promise((resolve) => {
    child.once('error', (error) => {
      console.error('E2E: failed to launch Electron:', error);
      resolve(1);
    });
    child.once('exit', (exitCode) => resolve(exitCode ?? 1));
  });

  if (code === 0) {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } else {
    console.error(`E2E: isolated profile kept for debugging: ${userDataDir}`);
  }

  return code;
}

async function main() {
  await recreateDatabase();
  initializeDatabase();

  const code = await runElectron();

  if (code === 0) {
    await dropDatabase();
    console.log('E2E: ALL SCENARIOS PASSED');
  } else {
    console.error(
      `E2E: FAILED. Test database "${TEST_DB}" was kept for debugging.`,
    );
  }

  process.exit(code);
}

main().catch((error) => {
  console.error('E2E runner failed:', error);
  process.exit(1);
});
