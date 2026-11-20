'use strict';

/**
 * Swiftly Desktop — Electron main process.
 *
 * Архітектура:
 *   1. У директорії даних застосунку (userData) створюється файл SQLite.
 *   2. У цьому ж процесі піднімається вбудований NestJS API + роздача
 *      зібраного React-застосунку (server/dist/main.js).
 *   3. Вікно відкриває http://127.0.0.1:<port> — тобто все працює офлайн,
 *      без Postgres, без зовнішнього сервера й без браузерної оболонки.
 */

const {
  app,
  BrowserWindow,
  Menu,
  Notification,
  dialog,
  ipcMain,
  session,
  shell,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const crypto = require('node:crypto');

const APP_NAME = 'Swiftly';
const APP_ID = 'com.swiftly.desktop';
const DEFAULT_PORT = 3005;
const IS_SMOKE_TEST = process.argv.includes('--smoke-test');
const DEV_URL = process.env.ELECTRON_START_URL || '';
const IS_DEV = Boolean(DEV_URL);

let mainWindow = null;
let serverHandle = null;
let serverUrl = '';
let quitting = false;
let userDataDir = '';
let logStream = null;
let saveBoundsTimer = null;
const smokeConsole = [];

app.setName(APP_NAME);
app.setAppUserModelId(APP_ID);

// ──────────────────────────────────────────────────────────────
//  Файли застосунку
// ──────────────────────────────────────────────────────────────

function ensureDirectories() {
  userDataDir = app.getPath('userData');
  fs.mkdirSync(path.join(userDataDir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(userDataDir, 'logs'), { recursive: true });
}

/** Дублює stdout/stderr у файл — у зібраному застосунку консолі немає. */
function setupLogging() {
  const logFile = path.join(userDataDir, 'logs', 'swiftly.log');

  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5 * 1024 * 1024) {
      fs.renameSync(logFile, `${logFile}.old`);
    }
  } catch {
    /* не критично */
  }

  logStream = fs.createWriteStream(logFile, { flags: 'a' });

  const patch = (method) => {
    const original = process[method].write.bind(process[method]);

    process[method].write = (chunk, encoding, callback) => {
      try {
        logStream.write(
          typeof chunk === 'string' ? chunk : Buffer.from(chunk),
        );
      } catch {
        /* не зриваємо застосунок через лог */
      }

      return original(chunk, encoding, callback);
    };
  };

  patch('stdout');
  patch('stderr');
}

function configPath() {
  return path.join(userDataDir, 'config.json');
}

function loadConfig() {
  let config = {};

  try {
    config = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    config = {};
  }

  // Секрети JWT генеруються один раз і зберігаються поруч з базою.
  config.jwtSecret ||= crypto.randomBytes(48).toString('hex');
  config.jwtRefreshSecret ||= crypto.randomBytes(48).toString('hex');
  config.window ||= { width: 1360, height: 860 };
  config.port ||= DEFAULT_PORT;

  saveConfig(config);

  return config;
}

function saveConfig(config) {
  try {
    fs.writeFileSync(configPath(), JSON.stringify(config, null, 2), 'utf8');
  } catch (error) {
    console.error('Cannot save config:', error);
  }
}

// ──────────────────────────────────────────────────────────────
//  Порти та оточення для вбудованого API
// ──────────────────────────────────────────────────────────────

function isPortFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();

    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

async function pickPort(preferred) {
  if (await isPortFree(preferred)) {
    return preferred;
  }

  return new Promise((resolve, reject) => {
    const probe = net.createServer();

    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function configureEnvironment(port, config) {
  const env = process.env;

  env.NODE_ENV = 'production';
  env.API_PREFIX = 'api';
  env.PORT = String(port);
  env.HOST = '127.0.0.1';
  env.CLIENT_HOST = `http://127.0.0.1:${port}`;
  env.APP_URL = `http://127.0.0.1:${port}`;

  env.DB_PATH = path.join(userDataDir, 'data', 'swiftly.sqlite');
  env.JWT_SECRET = config.jwtSecret;
  env.JWT_REFRESH_SECRET = config.jwtRefreshSecret;
  env.JWT_EXPIRES_IN = '1d';
  env.JWT_REFRESH_EXPIRES_IN = '90d';
  env.COOKIE_SECURE = 'false';
  env.AUTO_ACTIVATE = 'true';
  env.SWAGGER_ENABLED = 'false';
  env.CORS_ORIGIN = '';
  env.STATIC_DIR = path.join(app.getAppPath(), 'renderer', 'dist');

  // Пошта в десктопі не використовується: акаунти активуються одразу,
  // а пароль змінюється у профілі.
  env.RESEND_API_KEY = '';
  env.MAIL_HOST = '';
  env.MAIL_PORT = '';
  env.MAIL_USER = '';
  env.MAIL_PASSWORD = '';
  env.MAIL_FROM = 'no-reply@swiftly.local';
}

async function startEmbeddedServer(port) {
  const entry = path.join(
    app.getAppPath(),
    'server',
    'dist',
    'main.js',
  );

  if (!fs.existsSync(entry)) {
    throw new Error(
      `Не знайдено зібраний API: ${entry}\nСпочатку виконайте: npm run build`,
    );
  }

  const { startServer } = require(entry);

  return startServer({
    port,
    host: '127.0.0.1',
    staticDir: path.join(app.getAppPath(), 'renderer', 'dist'),
  });
}

// ──────────────────────────────────────────────────────────────
//  Вікно
// ──────────────────────────────────────────────────────────────

function createWindow(config, url) {
  const bounds = config.window || {};
  const iconPath = path.join(app.getAppPath(), 'build', 'icon.png');

  const options = {
    width: bounds.width || 1360,
    height: bounds.height || 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#0A0A0A',
    title: APP_NAME,
    autoHideMenuBar: true,
    ...(bounds.x !== undefined && bounds.y !== undefined
      ? { x: bounds.x, y: bounds.y }
      : {}),
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  };

  // Власна смуга заголовка: система малює лише кнопки керування вікном.
  if (process.platform === 'win32') {
    options.titleBarStyle = 'hidden';
    options.titleBarOverlay = {
      color: '#111111',
      symbolColor: '#F0EDE8',
      height: 36,
    };
  } else if (process.platform === 'darwin') {
    options.titleBarStyle = 'hiddenInset';
  }

  const window = new BrowserWindow(options);

  mainWindow = window;

  if (IS_SMOKE_TEST) {
    window.webContents.on(
      'console-message',
      (_event, level, message, line, sourceId) => {
        smokeConsole.push({ level, message, line, sourceId });
      },
    );
  }

  window.once('ready-to-show', () => {
    // У smoke-тесті вікно показуємо без фокусу: приховане вікно не
    // перемальовується, і capturePage віддає застарілий кадр.
    if (IS_SMOKE_TEST) {
      window.showInactive();
      return;
    }

    window.show();
  });

  window.on('resize', () => scheduleBoundsSave());
  window.on('move', () => scheduleBoundsSave());

  window.on('close', () => {
    persistBounds();
  });

  window.on('closed', () => {
    mainWindow = null;
  });

  // Зовнішні посилання — у системний браузер, а не в застосунок.
  window.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) {
      shell.openExternal(target);
    }

    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, target) => {
    const current = window.webContents.getURL();
    const sameOrigin =
      current && new URL(target, current).origin === new URL(current).origin;

    if (!sameOrigin && /^https?:\/\//i.test(target)) {
      event.preventDefault();
      shell.openExternal(target);
    }
  });

  window.webContents.on('render-process-gone', (_event, details) => {
    console.error('Renderer process gone:', details);
  });

  window.loadURL(url);

  return window;
}

function persistBounds() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) {
    return;
  }

  const bounds = mainWindow.getNormalBounds();
  const config = loadConfig();

  config.window = {
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
  };

  saveConfig(config);
}

function scheduleBoundsSave() {
  clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(persistBounds, 400);
}

// ──────────────────────────────────────────────────────────────
//  Меню, IPC, дозволи
// ──────────────────────────────────────────────────────────────

function openDataFolder() {
  const target = path.join(userDataDir, 'data');
  fs.mkdirSync(target, { recursive: true });
  return shell.openPath(target);
}

function buildMenu() {
  const template = [
    ...(process.platform === 'darwin'
      ? [{ role: 'appMenu', label: APP_NAME }]
      : []),
    {
      label: 'Файл',
      submenu: [
        {
          label: 'Відкрити папку даних',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: openDataFolder,
        },
        { type: 'separator' },
        { role: 'quit', label: 'Вихід' },
      ],
    },
    {
      label: 'Редагування',
      submenu: [
        { role: 'undo', label: 'Скасувати' },
        { role: 'redo', label: 'Повторити' },
        { type: 'separator' },
        { role: 'cut', label: 'Вирізати' },
        { role: 'copy', label: 'Копіювати' },
        { role: 'paste', label: 'Вставити' },
        { role: 'selectAll', label: 'Виділити все' },
      ],
    },
    {
      label: 'Вигляд',
      submenu: [
        { role: 'reload', label: 'Перезавантажити' },
        { role: 'forceReload', label: 'Перезавантажити без кешу' },
        ...(IS_DEV
          ? [{ role: 'toggleDevTools', label: 'Інструменти розробника' }]
          : []),
        { type: 'separator' },
        { role: 'resetZoom', label: 'Масштаб 100%' },
        { role: 'zoomIn', label: 'Збільшити' },
        { role: 'zoomOut', label: 'Зменшити' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Повний екран' },
      ],
    },
    {
      label: 'Довідка',
      submenu: [
        {
          label: 'Папка з базою даних',
          click: openDataFolder,
        },
        {
          label: 'Про Swiftly',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Про Swiftly',
              message: `Swiftly Desktop ${app.getVersion()}`,
              detail: [
                'Офлайн-застосунок для дропшипінгу.',
                '',
                `Electron ${process.versions.electron}`,
                `Chromium ${process.versions.chrome}`,
                `Node ${process.versions.node}`,
                '',
                `Дані: ${path.join(userDataDir, 'data')}`,
                serverUrl ? `API: ${serverUrl}/api` : 'API: зупинено',
              ].join('\n'),
              buttons: ['OK'],
            });
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpc() {
  ipcMain.on('app:info-sync', (event) => {
    event.returnValue = {
      platform: process.platform,
      appVersion: app.getVersion(),
      versions: {
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
      },
      userDataDir,
    };
  });

  ipcMain.handle('app:info', () => ({
    platform: process.platform,
    appVersion: app.getVersion(),
    versions: {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
    },
    userDataDir,
    apiUrl: serverUrl ? `${serverUrl}/api` : null,
    isPackaged: app.isPackaged,
  }));

  ipcMain.handle('app:open-data-folder', async () => {
    await openDataFolder();
    return path.join(userDataDir, 'data');
  });

  ipcMain.handle('app:open-external', async (_event, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      await shell.openExternal(url);
      return true;
    }

    return false;
  });

  ipcMain.handle('app:notify', (_event, payload) => {
    if (!Notification.isSupported()) {
      return false;
    }

    new Notification({
      title: String(payload?.title || APP_NAME),
      body: String(payload?.body || ''),
      silent: false,
    }).show();

    return true;
  });
}

function lockDownSession() {
  // Застосунок не потребує камери/мікрофона/геолокації.
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, _permission, callback) => callback(false),
  );
}

// ──────────────────────────────────────────────────────────────
//  Smoke-тест (npm start -- --smoke-test)
// ──────────────────────────────────────────────────────────────

function waitForLoad(window, timeoutMs = 20_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Window load timeout')),
      timeoutMs,
    );

    window.webContents.once('did-finish-load', () => {
      clearTimeout(timer);
      resolve();
    });

    window.webContents.once(
      'did-fail-load',
      (_event, code, description) => {
        clearTimeout(timer);
        reject(new Error(`did-fail-load ${code}: ${description}`));
      },
    );
  });
}

async function runSmokeTest(healthUrl, appUrl) {
  const script = (code) => mainWindow.webContents.executeJavaScript(code);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const shot = async (name) => {
    // Даємо композитору домалювати кадр, інакше PNG буде від попереднього кроку.
    mainWindow.webContents.invalidate();
    await wait(400);
    const image = await mainWindow.webContents.capturePage();
    const file = path.join(userDataDir, 'logs', name);
    fs.writeFileSync(file, image.toPNG());
    return file;
  };

  const poll = async (code, predicate, timeoutMs = 10_000) => {
    const deadline = Date.now() + timeoutMs;
    let last = await script(code);

    while (!predicate(last) && Date.now() < deadline) {
      await wait(250);
      last = await script(code);
    }

    return last;
  };

  try {
    await waitForLoad(mainWindow);

    const response = await fetch(healthUrl);

    if (!response.ok) {
      throw new Error(`Health check failed: ${response.status}`);
    }

    const health = await response.json();

    // Перевіряємо, що React справді відрендерився, що шрифти локальні
    // і що renderer може ходити у власний API (CSP не блокує).
    const renderer = await script(`
      (async () => {
        const bodyStyle = getComputedStyle(document.body);
        let apiHealth = null;
        try {
          apiHealth = await fetch('/api/health').then((r) => r.json());
        } catch (error) {
          apiHealth = { error: String(error) };
        }

        return {
          title: document.title,
          rootChildren: document.getElementById('root')?.children.length ?? 0,
          navbar: Boolean(document.querySelector('.navbar')),
          desktopTitlebar: Boolean(document.querySelector('.desktop-titlebar')),
          footer: Boolean(document.querySelector('.footer')),
          heroTitle: document.querySelector('.home__hero-title')?.innerText?.replace(/\\s+/g, ' ').trim() ?? null,
          bodyFont: bodyStyle.fontFamily,
          apiHealth,
        };
      })()
    `);

    // SPA-навігація в каталог — перевіряємо дані з локальної бази.
    await script(`
      (() => {
        const link = document.querySelector('a[href="/catalog"]');
        if (link) link.click();
        return Boolean(link);
      })()
    `);

    const catalogCode = `
      (() => ({
        url: location.pathname,
        page: Boolean(document.querySelector('.catalog-page')),
        cards: document.querySelectorAll('.product-card').length,
        heading: document.querySelector('.catalog-page__title')?.textContent ?? null,
      }))()
    `;

    const catalogue = await poll(catalogCode, (state) => state.cards > 0);
    const catalogueShot = await shot('smoke-catalog.png');

    // Вхід адміністратором — перевіряємо cookie, Redux і рендер панелі.
    await script(`
      (() => {
        const link = document.querySelector('.navbar a[href="/login"]');
        if (link) link.click();
        return Boolean(link);
      })()
    `);

    const loginForm = await poll(
      `(() => ({
        form: Boolean(document.querySelector('.auth-form')),
        purpose: document.querySelector('.auth-title')?.textContent ?? null,
      }))()`,
      (state) => Boolean(state.form),
      5_000,
    );

    if (!loginForm.form) {
      throw new Error(
        `Login form not found (url: ${await script('location.pathname')})`,
      );
    }

    await script(`
      (() => {
        const form = document.querySelector('.auth-form');
        if (!form) return { ok: false, reason: 'no form' };

        const setValue = (element, value) => {
          const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
          descriptor.set.call(element, value);
          element.dispatchEvent(new Event('input', { bubbles: true }));
        };

        setValue(form.querySelector('input[type="email"]'), 'admin@swiftly.com');
        setValue(form.querySelector('input[type="password"]'), 'password123');
        form.requestSubmit();

        return { ok: true };
      })()
    `);

    const dashboardCode = `
      (() => {
        const statValues = [...document.querySelectorAll('.stat-card__value')]
          .map((node) => node.textContent.trim())
          .filter(Boolean);

        return {
          url: location.pathname,
          title: document.querySelector('.dashboard__title')?.textContent ?? null,
          tabs: [...document.querySelectorAll('.dashboard__tab')].map((node) => node.textContent.trim()),
          stats: statValues,
          error: document.querySelector('.auth-error')?.textContent ?? null,
          loggedInUser: document.querySelector('.navbar__username')?.textContent ?? null,
        };
      })()
    `;

    const dashboard = await poll(
      dashboardCode,
      (state) =>
        state.url === '/dashboard/admin' &&
        Boolean(state.loggedInUser) &&
        state.stats.length > 0,
    );

    const dashboardShot = await shot('smoke-dashboard.png');

    const errors = smokeConsole.filter((entry) => entry.level >= 2);

    console.log(
      'SMOKE_TEST_OK',
      JSON.stringify({
        appUrl,
        health,
        renderer,
        catalogue,
        dashboard,
        consoleErrors: errors,
        screenshots: { catalogueShot, dashboardShot },
      }),
    );

    quitting = true;

    if (serverHandle) {
      // Якщо закриття API зависне, тест все одно має завершитися.
      await Promise.race([
        serverHandle.close().catch(() => undefined),
        wait(3_000),
      ]);
      serverHandle = null;
    }

    const failed =
      errors.length > 0 ||
      !catalogue.page ||
      catalogue.cards === 0 ||
      dashboard.url !== '/dashboard/admin' ||
      !dashboard.loggedInUser;

    app.exit(failed ? 1 : 0);
  } catch (error) {
    console.error('SMOKE_TEST_FAILED', error);
    app.exit(1);
  }
}

// ──────────────────────────────────────────────────────────────
//  Старт
// ──────────────────────────────────────────────────────────────

async function bootstrap() {
  ensureDirectories();
  setupLogging();
  lockDownSession();
  registerIpc();

  // Тест має стартувати з чистого профілю: інакше збережені cookie
  // попереднього запуску приховують форму входу.
  if (IS_SMOKE_TEST) {
    await session.defaultSession.clearStorageData();
  }

  const config = loadConfig();
  buildMenu();

  if (IS_DEV) {
    // Dev: окремо запущені Vite (5173) + Nest (3005).
    serverUrl = DEV_URL.replace(/\/$/, '');
    createWindow(config, DEV_URL);

    if (IS_SMOKE_TEST) {
      await runSmokeTest('http://127.0.0.1:3005/api/health', DEV_URL);
    }

    return;
  }

  const port = await pickPort(Number(config.port) || DEFAULT_PORT);
  configureEnvironment(port, config);

  serverHandle = await startEmbeddedServer(port);
  serverUrl = serverHandle.url;

  config.port = port;
  saveConfig(config);

  createWindow(config, serverUrl);

  if (IS_SMOKE_TEST) {
    await runSmokeTest(`${serverUrl}/api/health`, serverUrl);
  }
}

function handleFatal(error) {
  console.error('Fatal error:', error);

  const message = error instanceof Error ? error.message : String(error);

  if (!IS_SMOKE_TEST) {
    dialog.showErrorBox(
      'Swiftly не вдалося запустити',
      `${message}\n\nЛоги: ${path.join(userDataDir, 'logs', 'swiftly.log')}`,
    );
  }

  app.exit(1);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) {
      return;
    }

    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }

    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(bootstrap).catch(handleFatal);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverUrl) {
      createWindow(loadConfig(), serverUrl);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', async (event) => {
    if (!serverHandle || quitting) {
      return;
    }

    event.preventDefault();
    quitting = true;

    try {
      persistBounds();
      await serverHandle.close();
    } catch (error) {
      console.error('Error while stopping API:', error);
    } finally {
      serverHandle = null;
      app.quit();
    }
  });
}
