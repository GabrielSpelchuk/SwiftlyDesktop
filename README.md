# Swiftly Desktop

Офлайн-десктопний застосунок для дропшипінгу: та сама платформа, що й веб-версія
(`backend-nest/` + `frontend/`), але упакована в Electron з локальною базою даних.
Мережа не потрібна — усе працює на комп'ютері користувача.

![Каталог](docs/screenshots/catalog.png)

![Панель адміністратора](docs/screenshots/dashboard.png)

---

## Що всередині

| Шар | Технології |
| --- | --- |
| Оболонка | Electron 38 (Node 22, Chromium) |
| Інтерфейс | React 18, Vite 6, React Router 6, Redux Toolkit, react-toastify |
| API | NestJS 11 + Express 5, JWT + refresh-cookie, Swagger |
| База даних | SQLite через TypeORM (`sqljs` — WASM, без нативних збірок) |
| Пакування | electron-builder (NSIS для Windows, DMG, AppImage) |

### Архітектура

```
┌────────────────────────── Electron ──────────────────────────┐
│  main process                                                │
│   ├─ вибирає вільний порт (3005 або випадковий)              │
│   ├─ піднімає NestJS API на 127.0.0.1:<порт>                 │
│   │    └─ SQLite-файл у userData/data/swiftly.sqlite         │
│   └─ роздає зібраний React (renderer/dist) + SPA-fallback    │
│                                                              │
│  BrowserWindow → http://127.0.0.1:<порт>                     │
│   └─ React звертається до /api — той самий origin,           │
│      тому cookie й авторизація працюють без CORS             │
└──────────────────────────────────────────────────────────────┘
```

Ключове рішення: вікно вантажить не `file://`, а локальний HTTP-сервер.
Це дає однакову поведінку з веб-версією (роутинг, cookie, завантаження),
але без інтернету й без зовнішнього бекенду.

## Структура проєкту

```
desktop/
├─ electron/
│  ├─ main.js          # вікно, запуск API, меню, IPC, smoke-тест
│  └─ preload.js       # contextBridge → window.swiftlyDesktop
├─ server/             # копія backend-nest/, адаптована під SQLite
│  ├─ src/
│  │  ├─ main.ts       # startServer({port, host, staticDir})
│  │  ├─ app.module.ts # конфігурація TypeORM (sqljs)
│  │  └─ seed.ts       # демо-дані при першому запуску
│  ├─ nest-cli.json
│  └─ tsconfig.json
├─ renderer/           # копія frontend/
│  ├─ index.html       # CSP, підключення шрифтів
│  ├─ vite.config.js
│  └─ src/             # React-код + локальні шрифти (Manrope, Inter)
├─ build/icon.png      # іконка для electron-builder
├─ assets/icon.png     # іконка вікна
├─ docs/screenshots/   # скріншоти для README
└─ scripts/
   ├─ make-icons.js    # генерація PNG-іконок
   └─ download-fonts.js
```

Оригінальні `backend-nest/` і `frontend/` не змінюються — це окрема копія.

## Встановлення

Потрібен Node.js 20.19+ або 22+ (рекомендовано 22, як у Electron 38).

```powershell
cd desktop
npm install
```

## Команди

| Команда | Що робить |
| --- | --- |
| `npm run dev` | Режим розробки: Nest у watch-режимі (3005), Vite (5173), Electron з гарячим перезавантаженням |
| `npm run build` | Збирає React у `renderer/dist` і Nest у `server/dist` |
| `npm start` | Запускає застосунок у продакшн-режимі (потрібен `build`) |
| `npm run preview` | `build` + `start` однією командою |
| `npm run dist:win` | Збирає інсталятор Windows у `release/` |
| `npm run dist` | Пакує під поточну платформу |
| `npm run typecheck` | Перевірка типів сервера (`tsc --noEmit`) |
| `npm run icons` | Перегенеровує іконки |
| `npm start -- --smoke-test` | Автотест: рендер, каталог, вхід, панель, скріншоти |

### Режим розробки

`npm run dev` піднімає три процеси одночасно:

1. **api** — NestJS на `http://127.0.0.1:3005`, база `.dev/swiftly.sqlite`,
   Swagger на `/api/docs`;
2. **web** — Vite на `http://localhost:5173` з проксі `/api` → 3005;
3. **app** — Electron, який вантажить `http://localhost:5173`.

У цьому режимі вбудований сервер не запускається — Electron лише відкриває
вікно. Зміни в React застосовуються миттєво, зміни в Nest перезапускають API.

## Демо-акаунти

Створюються автоматично при першому запуску (порожня база).
Пароль у всіх — `password123`.

| Email | Роль | Що бачить |
| --- | --- | --- |
| `admin@swiftly.com` | Адміністратор | Усі користувачі, замовлення, аналітика |
| `supplier@swiftly.com` | Постачальник | Свої товари, замовлення на відправку |
| `dropshipper@swiftly.com` | Дропшипер | Каталог з оптовими цінами, свої замовлення, баланс |
| `customer@swiftly.com` | Покупець | Каталог з роздрібними цінами, кошик, історія замовлень |

Демо-каталог: 4 категорії, 6 товарів, 3 замовлення (B2C + B2B).
Повторний запуск нічого не дублює — перевіряється кількість користувачів.

## Де зберігаються дані

| Що | Windows | macOS | Linux |
| --- | --- | --- | --- |
| База | `%APPDATA%\Swiftly\data\swiftly.sqlite` | `~/Library/Application Support/Swiftly/data/` | `~/.config/Swiftly/data/` |
| Налаштування | `%APPDATA%\Swiftly\config.json` | те саме | те саме |
| Логи | `%APPDATA%\Swiftly\logs\swiftly.log` | те саме | те саме |

`config.json` зберігає секрети JWT (генеруються один раз), порт і розміри вікна.
Папку з даними можна відкрити з меню: **Файл → Відкрити папку даних**
(`Ctrl+Shift+D`).

**Скидання даних:** закрити застосунок і видалити `data/swiftly.sqlite` —
при наступному запуску база й демо-дані створяться заново.

## Відмінності від веб-версії

| Веб-версія | Десктоп |
| --- | --- |
| PostgreSQL | SQLite (sql.js, файл у userData) |
| Міграції TypeORM | `synchronize: true` (схема створюється сама) |
| Реєстрація з листом-активацією | `AUTO_ACTIVATE=true` — акаунт активний одразу |
| Resend / SMTP для листів | вимкнено, пошта не потрібна |
| CORS між доменами | не потрібен: усе на одному origin |
| Google Fonts | локальні Manrope + Inter (з кирилицею) |
| Браузерний хром | власна смуга заголовка, меню, системні сповіщення |
| — | автоматичний вибір вільного порту, один екземпляр застосунку |
| — | Swagger вимкнено у продакшн-режимі |

Типи колонок теж змінені під SQLite: `enum` → `simple-enum`, `uuid` → `varchar`,
пошук через `Like` замість `ILike` (регістр обробляється на рівні запиту).

## Безпека

- Контекст ізоляції увімкнений, `nodeIntegration: false`, `sandbox: true`;
  renderer бачить лише вузький міст `window.swiftlyDesktop`.
- Зовнішні посилання відкриваються в системному браузері, навігація за межі
  застосунку блокується.
- Запити на камеру, мікрофон, геолокацію відхиляються.
- CSP задано в `renderer/index.html`; Helmet не перевизначає її, щоб не ламати
  inline-стилі React.
- API слухає тільки `127.0.0.1`, cookie не `secure` (локальний HTTP), але
  `httpOnly` + `sameSite=lax`.

## Пакування

```powershell
npm run dist:win     # release/Swiftly Setup 1.0.0.exe (NSIS)
```

Конфігурація — у полі `build` файлу `package.json`:

- `appId`: `com.swiftly.desktop`, `productName`: `Swiftly`;
- у пакет потрапляють `electron/`, `server/dist/`, `renderer/dist/`;
- `sql.js` розпаковується з asar (`asarUnpack`), бо WASM-файл читається з диска;
- інсталятор не one-click: користувач обирає теку, створюється ярлик.

Для macOS/Linux збірку треба робити на відповідній платформі (підпис і
нотаризація не налаштовані).

## Діагностика

**Вікно порожнє або «Не знайдено зібраний API»** — не виконано `npm run build`.
`npm start` працює лише з готовими `server/dist` і `renderer/dist`.

**Порт 3005 зайнятий** — застосунок сам візьме вільний порт і запише його в
`config.json`. Якщо потрібен фіксований — задайте `port` у `config.json`.

**Потрібно подивитися логи** — `logs/swiftly.log` у папці даних (файл
ротується у `.old` після 5 МБ). Там же логи Nest і помилки старту.

**Перевірити, що все живе** — `npm start -- --smoke-test`: застосунок
стартує, перевіряє health, рендер React, перехід у каталог, вхід адміністратором
і зберігає два скріншоти в `logs/`. Код виходу `0` — успіх.

**Забутий пароль** — у десктопі листи не надсилаються. Після запиту на
відновлення посилання (`/reset-password?token=…`) пишеться в
`logs/swiftly.log` рядком «Посилання для ручної активації: …» — його можна
скопіювати й відкрити. Для демо-бази простіше видалити `swiftly.sqlite`
й дочекатися пересіду.
