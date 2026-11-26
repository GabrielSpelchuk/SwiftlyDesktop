'use strict';

/**
 * Swiftly Desktop — E2E сценарії.
 *
 * Запускається з electron/main.js прапорцем --e2e на окремій тестовій БД
 * (scripts/e2e-run.js створює, мігрує й сідить її перед запуском).
 * Перевіряє реальні UI-кліки у renderer та бізнес-правила через API.
 */

function waitForLoad(window, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    if (window.webContents.isLoadingMainFrame() === false) {
      resolve();
      return;
    }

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

function normalizeMoney(value) {
  const cleaned = String(value)
    .replace(/[\s\u00A0]/g, '')
    .replace(',', '.')
    .replace(/[^\d.-]/g, '');

  return Number(cleaned);
}

async function runE2E({ app, mainWindow, appUrl }) {
  const results = [];
  const consoleErrors = [];
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const script = (code) => mainWindow.webContents.executeJavaScript(code);
  const navigate = async (url) => {
    await mainWindow.loadURL(url);
  };
  const poll = async (code, predicate, timeoutMs = 15_000, interval = 250) => {
    const deadline = Date.now() + timeoutMs;
    let last;

    do {
      last = await script(code);
      if (predicate(last)) {
        return last;
      }
      await wait(interval);
    } while (Date.now() < deadline);

    return last;
  };
  const expect = (condition, message) => {
    if (!condition) {
      throw new Error(message);
    }
  };
  const record = async (name, fn) => {
    try {
      const info = await fn();
      results.push({ name, ok: true, info });
      console.log('E2E_PASS', name);
      return info;
    } catch (error) {
      const message = String(error?.message ?? error);
      results.push({ name, ok: false, error: message });
      console.error('E2E_FAIL', name, '—', message);
      return null;
    }
  };
  const api = async (pathname, options = {}) => {
    const { method = 'GET', token, body } = options;
    const headers = {};

    if (token) {
      headers.authorization = `Bearer ${token}`;
    }
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }

    const response = await fetch(appUrl + pathname, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data = null;

    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }

    return { status: response.status, data };
  };
  const loginApi = async (email) => {
    const response = await api('/api/auth/login', {
      method: 'POST',
      body: { email, password: 'password123' },
    });
    expect(
      response.status === 200,
      `API login failed for ${email}: HTTP ${response.status}`,
    );
    return response.data;
  };
  const addProductToStorefrontCart = async (name) => {
    const added = await script(`(() => {
      const card = [...document.querySelectorAll('.card')]
        .find((node) => node.innerText.includes(${JSON.stringify(name)}));
      const button = card?.querySelector('[data-add]');
      if (!button) return false;
      button.click();
      return true;
    })()`);

    expect(added, `storefront add button not found for "${name}"`);
  };

  mainWindow.webContents.on(
    'console-message',
    (_event, level, message, _line, sourceId) => {
      if (level >= 3) {
        consoleErrors.push({ level, message, sourceId });
      }
    },
  );

  const context = {};

  try {
    await waitForLoad(mainWindow);

    const health = await fetch(`${appUrl}/api/health`).then((response) =>
      response.json(),
    );

    expect(
      health.status === 'ok' && health.database === 'up',
      `health check failed: ${JSON.stringify(health)}`,
    );

    // ── 1. Гість не бачить глобальний каталог ──────────────────
    await record('guest: catalog hidden + /catalog redirects to login', async () => {
      await navigate(appUrl);

      const home = await poll(
        `(() => ({
          path: location.pathname,
          catalogLinks: document.querySelectorAll('a[href="/catalog"]').length,
          loginLink: Boolean(document.querySelector('.navbar a[href="/login"]')),
          hero: Boolean(document.querySelector('.home__hero-title')),
          navbar: Boolean(document.querySelector('.navbar')),
        }))()`,
        (state) => state.hero && state.navbar,
        15_000,
      );

      expect(home.catalogLinks === 0, `guest has ${home.catalogLinks} catalog links`);
      expect(home.loginLink, 'guest login link is missing');

      await navigate(`${appUrl}/catalog`);

      const redirected = await poll(
        `(() => ({
          path: location.pathname,
          form: Boolean(document.querySelector('.auth-form')),
          catalog: Boolean(document.querySelector('.catalog-page')),
        }))()`,
        (state) => state.path === '/login' && state.form,
        15_000,
      );

      expect(
        redirected.path === '/login',
        `guest /catalog stayed on ${redirected.path}`,
      );
      expect(!redirected.catalog, 'guest catalog page was rendered');

      return { home, redirected };
    });

    // ── 2. Дропшипер: сторінка товарів магазину + RBAC ─────────
    await record('dropshipper: store products UI + RBAC', async () => {
      await navigate(appUrl);

      const token = await script(`(async () => {
        const response = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            email: 'dropshipper@swiftly.com',
            password: 'password123',
          }),
        });
        const data = await response.json();
        if (!response.ok) return '';
        localStorage.setItem('accessToken', data.accessToken);
        return data.accessToken;
      })()`);

      expect(Boolean(token), 'dropshipper page login failed');
      context.dropshipperToken = token;

      const forbidden = await api('/api/admin/orders', { token });
      expect(
        forbidden.status === 403,
        `dropshipper should not read admin orders (got ${forbidden.status})`,
      );

      const guestOrders = await api('/api/orders');
      expect(
        guestOrders.status === 401,
        `guest should not read orders (got ${guestOrders.status})`,
      );

      const storeResponse = await api('/api/stores/mine', { token });
      expect(
        storeResponse.status === 200 && storeResponse.data?.id,
        'dropshipper store not found',
      );
      context.store = storeResponse.data;

      await navigate(`${appUrl}/dashboard/dropshipper/store/products`);

      const page = await poll(
        `(() => ({
          heading: document.querySelector('.dashboard__title')?.textContent ?? null,
          tabs: [...document.querySelectorAll('.dashboard__tab')].map((node) => node.textContent.trim()),
          rows: document.querySelectorAll('.products-table__row').length,
          navbar: Boolean(document.querySelector('.navbar')),
          crashed: document.body.innerText.includes('Сталася помилка на цій сторінці'),
        }))()`,
        (state) => Boolean(state.heading) && state.rows > 0,
        20_000,
      );

      expect(
        (page.heading || '').includes('Товари магазину'),
        `unexpected store products heading: ${page.heading}`,
      );
      expect(page.rows > 0, 'store products table is empty');
      expect(!page.crashed, 'store products page crashed');
      expect(
        page.tabs.some((tab) => tab.startsWith('У магазині')),
        `assigned tab missing: ${page.tabs.join(' | ')}`,
      );

      return {
        rows: page.rows,
        tabs: page.tabs,
        rbac: { adminOrders: forbidden.status, guestOrders: guestOrders.status },
      };
    });

    // ── 3. Вітрина: гостьове замовлення з 2 постачальників ─────
    await record('storefront: guest order from 2 suppliers, one honest total', async () => {
      const start = await api('/api/storefront/start', {
        method: 'POST',
        token: context.dropshipperToken,
      });

      expect(
        start.status === 200 || start.status === 201,
        `storefront start failed: ${start.status}`,
      );

      const storefrontUrl = start.data?.urls?.find(
        (entry) => entry.address === '127.0.0.1',
      )?.url;

      expect(Boolean(storefrontUrl), 'storefront localhost URL missing');
      context.storefrontUrl = storefrontUrl;

      const storefrontCatalog = await fetch(
        `${storefrontUrl}/api/products`,
      ).then((response) => response.json());

      const pick = (namePart) => {
        const product = (storefrontCatalog.products || []).find((entry) =>
          entry.name.includes(namePart),
        );
        expect(Boolean(product), `storefront product not found: ${namePart}`);
        return product;
      };

      const first = pick('Компресор авто цифровий 150 PSI'); // ЕлектроТорг
      const second = pick('Коврик для йоги професійний 6мм'); // ФОП Іваненко
      const expectedTotal = Number(
        (Number(first.retailPrice) + Number(second.retailPrice)).toFixed(2),
      );

      context.multi = { first, second, expectedTotal };

      await navigate(storefrontUrl);
      await poll(
        `document.querySelectorAll('.card').length`,
        (count) => count >= 2,
        15_000,
      );

      await addProductToStorefrontCart(first.name);
      await poll(
        `document.getElementById('cartCount')?.textContent ?? ''`,
        (value) => value === '1',
        5_000,
      );

      await addProductToStorefrontCart(second.name);
      await script(`(() => { document.getElementById('openCart')?.click(); return true; })()`);
      await poll(
        `document.getElementById('cartCount')?.textContent ?? ''`,
        (value) => value === '2',
        5_000,
      );

      const cart = await poll(
        `(() => ({
          total: document.getElementById('cartTotal')?.textContent ?? '',
          lines: document.querySelectorAll('#panelBody .line').length,
        }))()`,
        (state) => state.lines >= 2,
        10_000,
      );

      expect(cart.lines >= 2, `cart has ${cart.lines} lines instead of 2`);
      expect(
        normalizeMoney(cart.total) === expectedTotal,
        `cart total ${cart.total} != expected ${expectedTotal}`,
      );

      await script(`(() => {
        const manual = [...document.querySelectorAll('#panelBody button')]
          .find((node) => node.textContent.trim() === 'Вручну');
        if (manual) manual.click();
        return Boolean(manual);
      })()`);

      await poll(
        `Boolean(document.getElementById('npManual'))`,
        Boolean,
        5_000,
      );

      const guestName = `E2E Guest ${Date.now().toString().slice(-6)}`;
      const guestPhone = '+380501230099';

      await script(`(() => {
        const set = (element, value) => {
          element.value = value;
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
        };
        set(document.getElementById('fName'), ${JSON.stringify(guestName)});
        set(document.getElementById('fPhone'), ${JSON.stringify(guestPhone)});
        set(document.getElementById('npManual'), 'Київ, вул. Хрещатик 10');
        document.getElementById('checkoutForm').requestSubmit();
        return true;
      })()`);

      const successText = await poll(
        `(() => {
          const node = document.querySelector('.success');
          return node ? node.innerText.replace(/\\s+/g, ' ') : null;
        })()`,
        Boolean,
        20_000,
      );

      expect(Boolean(successText), 'storefront success screen missing');

      const totalMatch = successText.match(/Сума:\s*₴?\s*([\d\s\u00A0.,]+)/);
      expect(Boolean(totalMatch), `cannot parse success total: ${successText}`);
      const successTotal = normalizeMoney(totalMatch[1]);

      expect(
        Math.abs(successTotal - expectedTotal) < 0.01,
        `success total ${successTotal} != expected ${expectedTotal}`,
      );

      context.multi.guestName = guestName;
      context.multi.guestPhone = guestPhone;
      context.multi.successTotal = successTotal;
      context.multi.successText = successText;

      await navigate(appUrl);

      const dropshipperOrders = await api('/api/orders', {
        token: context.dropshipperToken,
      });
      expect(
        dropshipperOrders.status === 200,
        `dropshipper orders -> ${dropshipperOrders.status}`,
      );

      const visible = (dropshipperOrders.data || []).filter(
        (order) => order.customerName === guestName,
      );

      expect(
        visible.length === 1,
        `dropshipper sees ${visible.length} orders for one purchase (expected 1)`,
      );

      const mainOrder = visible[0];
      expect(
        mainOrder.items?.length === 2,
        `main order has ${mainOrder.items?.length} items (expected 2)`,
      );
      expect(
        mainOrder.supplierId == null,
        'multi-supplier order must not be assigned to a single supplier',
      );
      expect(
        Math.abs(Number(mainOrder.totalRetail) - expectedTotal) < 0.01,
        `order total ${mainOrder.totalRetail} != ${expectedTotal}`,
      );

      const priceFor = (namePart) => {
        const item = (mainOrder.items || []).find((entry) =>
          entry.product?.name.includes(namePart),
        );
        expect(Boolean(item), `order item missing: ${namePart}`);
        return Number(item.priceAtOrder);
      };

      expect(
        Math.abs(priceFor('Компресор') - Number(first.retailPrice)) < 0.01,
        'compressor price in order differs from storefront',
      );
      expect(
        Math.abs(priceFor('Коврик') - Number(second.retailPrice)) < 0.01,
        'yoga mat price in order differs from storefront',
      );

      context.multi.mainOrder = mainOrder;

      const parentDetail = await api(`/api/orders/${mainOrder.id}`, {
        token: context.dropshipperToken,
      });

      expect(parentDetail.status === 200, `parent order detail -> ${parentDetail.status}`);
      expect(
        parentDetail.data?.shipments?.length === 2,
        `order detail has ${parentDetail.data?.shipments?.length} shipments (expected 2)`,
      );
      expect(
        parentDetail.data.shipments.every(
          (shipment) =>
            shipment.status === 'new' &&
            !shipment.trackingNumber &&
            shipment.items?.length === 1 &&
            Boolean(shipment.supplier?.name),
        ),
        'initial shipments are not one-new-parcel-per-supplier',
      );

      context.adminToken = (await loginApi('admin@swiftly.com')).accessToken;
      context.supplierAToken = (await loginApi('supplier@swiftly.com')).accessToken;
      context.supplierBToken = (await loginApi('supplier2@swiftly.com')).accessToken;

      const allOrders = await api('/api/admin/orders?limit=200', {
        token: context.adminToken,
      });
      expect(allOrders.status === 200, `admin orders -> ${allOrders.status}`);

      const related = (allOrders.data?.orders || []).filter(
        (order) => order.customerName === guestName,
      );
      const children = related.filter((order) => order.source === 'b2b');

      expect(
        related.length === 3,
        `admin sees ${related.length} related rows (expected 3: 1 B2C + 2 B2B)`,
      );
      expect(
        children.length === 2 &&
          children.every((child) => child.parentOrderId === mainOrder.id),
        'supplier B2B children are not linked to the parent order',
      );
      expect(
        children.every((child) => child.isDropship === true),
        'supplier children must be dropship orders',
      );

      const supplierAOrders = await api('/api/orders', {
        token: context.supplierAToken,
      });
      const supplierBOrders = await api('/api/orders', {
        token: context.supplierBToken,
      });

      const aOrders = (supplierAOrders.data || []).filter(
        (order) => order.customerName === guestName,
      );
      const bOrders = (supplierBOrders.data || []).filter(
        (order) => order.customerName === guestName,
      );

      expect(aOrders.length === 1, `supplier A sees ${aOrders.length} orders (expected 1)`);
      expect(bOrders.length === 1, `supplier B sees ${bOrders.length} orders (expected 1)`);
      expect(
        aOrders[0].items?.length === 1 && bOrders[0].items?.length === 1,
        'each supplier must see only their own item',
      );
      expect(
        aOrders[0].items[0].product.name.includes('Компресор') &&
          bOrders[0].items[0].product.name.includes('Коврик'),
        'supplier item distribution is wrong',
      );
      expect(
        aOrders[0].customerPhone === guestPhone &&
          aOrders[0].customerName === guestName,
        'supplier must see customer contact details for dropshipping',
      );

      context.multi.children = children;
      context.multi.supplierAOrder = aOrders[0];
      context.multi.supplierBOrder = bOrders[0];

      return {
        expectedTotal,
        successTotal,
        guestName,
        orderId: mainOrder.id,
        childOrders: children.map((child) => ({
          id: child.id,
          supplier: child.supplier?.name ?? null,
          total: Number(child.totalWholesale),
        })),
      };
    });

    // ── 4. Трек-номер постачальника доходить до клієнта ────────
    await record('dropship: supplier tracking reaches the customer order', async () => {
      expect(Boolean(context.multi?.mainOrder), 'order scenario did not complete');

      const child = (context.multi.children || []).find((entry) =>
        entry.supplier?.name?.includes('ЕлектроТорг'),
      );
      expect(Boolean(child), 'ЕлектроТорг child order not found');

      const tracking = `E2E-TRK-${Date.now()}`;
      const updated = await api(`/api/orders/${child.id}/status`, {
        method: 'PATCH',
        token: context.supplierAToken,
        body: { status: 'shipped', trackingNumber: tracking },
      });

      expect(updated.status === 200, `supplier status update -> ${updated.status}`);
      expect(
        updated.data?.trackingNumber === tracking,
        'supplier tracking number was not saved',
      );

      const parent = await api(`/api/orders/${context.multi.mainOrder.id}`, {
        token: context.dropshipperToken,
      });

      expect(parent.status === 200, `parent order read -> ${parent.status}`);
      expect(
        String(parent.data?.trackingNumber || '').includes(tracking),
        'tracking number did not reach the customer order',
      );
      expect(
        parent.data?.status === 'processing',
        `parent order status is ${parent.data?.status} instead of processing`,
      );

      const shipmentsAfterFirst = parent.data?.shipments || [];
      const firstSupplierShipment = shipmentsAfterFirst.find((shipment) =>
        shipment.supplier?.name?.includes('ЕлектроТорг'),
      );
      const secondSupplierShipment = shipmentsAfterFirst.find((shipment) =>
        shipment.supplier?.name?.includes('Іваненко'),
      );

      expect(
        firstSupplierShipment?.status === 'shipped' &&
          firstSupplierShipment.trackingNumber === tracking,
        'first supplier tracking missing in shipments',
      );
      expect(
        secondSupplierShipment?.status === 'new' &&
          !secondSupplierShipment.trackingNumber,
        'second supplier parcel changed before it was shipped',
      );

      const supplierBOrders = await api('/api/orders', {
        token: context.supplierBToken,
      });
      const bOrder = (supplierBOrders.data || []).find(
        (order) => order.customerName === context.multi.guestName,
      );
      expect(bOrder?.status === 'new', 'other supplier order was changed unexpectedly');

      // Другий постачальник відправляє свою окрему посилку.
      const trackingB = `E2E-TRK-B-${Date.now()}`;
      const updatedB = await api(
        `/api/orders/${context.multi.supplierBOrder.id}/status`,
        {
          method: 'PATCH',
          token: context.supplierBToken,
          body: { status: 'shipped', trackingNumber: trackingB },
        },
      );

      expect(updatedB.status === 200, `supplier B status update -> ${updatedB.status}`);

      const parentAfter = await api(`/api/orders/${context.multi.mainOrder.id}`, {
        token: context.dropshipperToken,
      });

      expect(
        parentAfter.data?.status === 'shipped',
        `parent status is ${parentAfter.data?.status} after both parcels shipped`,
      );
      expect(
        String(parentAfter.data?.trackingNumber || '').includes(tracking) &&
          String(parentAfter.data?.trackingNumber || '').includes(trackingB),
        'parent order does not contain both tracking numbers',
      );

      const finalShipments = parentAfter.data?.shipments || [];
      const finalFirst = finalShipments.find((shipment) =>
        shipment.supplier?.name?.includes('ЕлектроТорг'),
      );
      const finalSecond = finalShipments.find((shipment) =>
        shipment.supplier?.name?.includes('Іваненко'),
      );

      expect(
        finalShipments.length === 2 &&
          finalShipments.every(
            (shipment) => shipment.status === 'shipped' && shipment.trackingNumber,
          ),
        'parent order does not show two shipped parcels',
      );
      expect(
        finalFirst?.trackingNumber === tracking &&
          finalSecond?.trackingNumber === trackingB,
        'parcels have the wrong tracking numbers',
      );

      const forbidden = await api(`/api/orders/${context.multi.mainOrder.id}`, {
        token: context.supplierAToken,
      });
      expect(
        forbidden.status === 403,
        `supplier must not read the full customer order (got ${forbidden.status})`,
      );

      // UI: дропшипер бачить дві окремі посилки з різними треками.
      await navigate(`${appUrl}/orders/${context.multi.mainOrder.id}`);

      const shipmentsUi = await poll(
        `(() => {
          const section = [...document.querySelectorAll('.order-detail__section')]
            .find((node) =>
              (node.textContent || '').includes('Відправлення постачальників'),
            );
          if (!section) return { found: false, parcels: 0, text: '' };
          const text = (section.textContent || '').replace(/\\s+/g, ' ');
          return {
            found: true,
            parcels: (text.match(/Посилка \\d+/g) || []).length,
            text,
          };
        })()`,
        (state) => state.found && state.parcels === 2,
        15_000,
      );

      expect(shipmentsUi.found, 'shipments UI section is missing');
      expect(shipmentsUi.parcels === 2, `UI shows ${shipmentsUi.parcels} parcels`);
      expect(
        shipmentsUi.text.includes(tracking) && shipmentsUi.text.includes(trackingB),
        'UI does not show both tracking numbers',
      );
      expect(
        shipmentsUi.text.includes('ЕлектроТорг') &&
          shipmentsUi.text.includes('Іваненко'),
        'UI does not show supplier names per parcel',
      );

      return {
        tracking,
        trackingB,
        parentStatus: parentAfter.data.status,
        uiParcels: shipmentsUi.parcels,
        shipments: finalShipments.map((shipment) => ({
          supplier: shipment.supplier?.name ?? null,
          tracking: shipment.trackingNumber,
          status: shipment.status,
        })),
      };
    });

    // ── 5. Ресток B2B: постачальник бачить замовлення, але без PII ──
    await record('restock: supplier sees masked customer data', async () => {
      const products = await api('/api/products?page=1&limit=50', {
        token: context.dropshipperToken,
      });
      expect(products.status === 200, `products -> ${products.status}`);

      const product = (products.data?.products || []).find((entry) =>
        entry.name.includes('Компресор авто цифровий 150 PSI'),
      );
      expect(Boolean(product), 'restock product not found');

      const marker = `E2E Restock ${Date.now()}`;
      const created = await api('/api/orders', {
        method: 'POST',
        token: context.dropshipperToken,
        body: {
          customerName: 'E2E Дропшипер Склад',
          customerPhone: '+380501230066',
          customerAddress: 'Київ, вул. Складська 1',
          notes: marker,
          items: [{ productId: product.id, quantity: 1 }],
        },
      });

      expect(created.status === 201, `restock order -> ${created.status}`);
      expect(
        created.data?.source === 'b2b',
        `restock source is ${created.data?.source}`,
      );

      const supplierOrders = await api('/api/orders', {
        token: context.supplierAToken,
      });
      expect(
        supplierOrders.status === 200,
        `supplier orders -> ${supplierOrders.status}`,
      );

      const restock = (supplierOrders.data || []).find(
        (order) => order.notes === marker,
      );

      expect(Boolean(restock), 'supplier does not see the restock order');
      expect(restock.isDropship === false, 'restock order marked as dropship');
      expect(
        restock.customerName === 'Dropshipper (recipient)',
        `restock customer name leaked: ${restock.customerName}`,
      );
      expect(
        restock.customerPhone === '-',
        `restock phone leaked: ${restock.customerPhone}`,
      );

      return { orderId: created.data.id, maskedName: restock.customerName };
    });

    // ── 6. Реєстрація покупця лише через посилання магазину ────
    await record('registration: store-link only + duplicate email blocked', async () => {
      expect(Boolean(context.storefrontUrl), 'storefront is not running');

      const email = `e2e-customer-${Date.now()}@example.com`;

      const globalRegister = await api('/api/auth/register', {
        method: 'POST',
        body: {
          name: 'E2E Customer',
          email,
          password: 'password123',
          role: 'customer',
        },
      });

      expect(
        globalRegister.status >= 400,
        `global customer registration must be rejected (got ${globalRegister.status})`,
      );

      const storeRegister = await fetch(
        `${context.storefrontUrl}/api/auth/register`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: 'E2E Customer',
            email,
            password: 'password123',
            phone: '+380501230077',
          }),
        },
      ).then(async (response) => ({
        status: response.status,
        data: await response.json().catch(() => null),
      }));

      expect(storeRegister.status === 201, `store registration -> ${storeRegister.status}`);
      expect(
        storeRegister.data?.user?.storeId === context.store.id,
        'customer was not attached to the seller store',
      );

      const duplicate = await fetch(
        `${context.storefrontUrl}/api/auth/register`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: 'E2E Customer',
            email,
            password: 'password123',
          }),
        },
      );

      expect(
        duplicate.status >= 400 && duplicate.status < 500,
        `duplicate email accepted (got ${duplicate.status})`,
      );

      const login = await api('/api/auth/login', {
        method: 'POST',
        body: { email, password: 'password123' },
      });

      context.customerToken =
        login.status === 200 ? login.data.accessToken : null;

      if (login.status === 200) {
        const catalog = await api('/api/products?page=1&limit=50', {
          token: login.data.accessToken,
        });
        expect(catalog.status === 200, `customer catalog -> ${catalog.status}`);

        const assigned = await api(
          `/api/store-products/assigned/${context.store.id}`,
          { token: context.dropshipperToken },
        );

        expect(
          catalog.data?.total === assigned.data?.length,
          `customer sees ${catalog.data?.total} products, store has ${assigned.data?.length}`,
        );

        const customerOrders = await api('/api/orders', {
          token: login.data.accessToken,
        });
        const guestOrderLeak = (customerOrders.data || []).some(
          (order) => order.customerName === context.multi?.guestName,
        );
        expect(!guestOrderLeak, 'registered customer can see anonymous guest orders');
      }

      return {
        globalRegistrationStatus: globalRegister.status,
        storeRegistrationStatus: storeRegister.status,
        duplicateStatus: duplicate.status,
        loginStatus: login.status,
      };
    });

    // ── 7. Покупець бачить окремі посилки без постачальників ─────
    await record('customer: sees both parcels, no supplier or wholesale data', async () => {
      expect(
        Boolean(context.customerToken),
        'customer token missing (registration failed)',
      );

      const products = await api('/api/products?page=1&limit=50', {
        token: context.customerToken,
      });
      expect(products.status === 200, `customer products -> ${products.status}`);

      const pick = (namePart) => {
        const product = (products.data?.products || []).find((entry) =>
          entry.name.includes(namePart),
        );
        expect(Boolean(product), `customer product not found: ${namePart}`);
        return product;
      };

      const first = pick('Компресор авто цифровий 150 PSI');
      const second = pick('Коврик для йоги професійний 6мм');

      const created = await api('/api/orders', {
        method: 'POST',
        token: context.customerToken,
        body: {
          customerName: 'E2E Customer',
          customerPhone: '+380501230055',
          customerAddress: 'Львів, вул. Тестова 2',
          notes: 'E2E customer multi-parcel',
          items: [
            { productId: first.id, quantity: 1 },
            { productId: second.id, quantity: 1 },
          ],
        },
      });

      expect(created.status === 201, `customer order -> ${created.status}`);

      const detail = await api(`/api/orders/${created.data.id}`, {
        token: context.customerToken,
      });

      expect(detail.status === 200, `customer order detail -> ${detail.status}`);
      expect(
        detail.data?.shipments?.length === 2,
        `customer sees ${detail.data?.shipments?.length} parcels (expected 2)`,
      );
      expect(
        detail.data.shipments.every(
          (shipment) =>
            !('supplier' in shipment) && !('totalWholesale' in shipment),
        ),
        'customer sees supplier or wholesale shipment data',
      );
      expect(
        detail.data.totalWholesale === undefined &&
          detail.data.profit === undefined &&
          detail.data.supplierId === undefined,
        'customer sees wholesale/profit/supplier fields on the order',
      );

      const forDropshipper = await api(`/api/orders/${created.data.id}`, {
        token: context.dropshipperToken,
      });

      expect(
        forDropshipper.status === 200,
        `dropshipper order detail -> ${forDropshipper.status}`,
      );
      expect(
        (forDropshipper.data?.shipments || []).every((shipment) =>
          Boolean(shipment.supplier?.name),
        ),
        'dropshipper does not see suppliers per parcel',
      );

      return {
        orderId: created.data.id,
        parcels: detail.data.shipments.length,
      };
    });

    // ── 8. Скасування замовлення повертає залишки й баланс ───────
    await record('order cancel: stock and balance restored', async () => {
      expect(Boolean(context.storefrontUrl), 'storefront is not running');

      const assignedBefore = await api(
        `/api/store-products/assigned/${context.store.id}`,
        { token: context.dropshipperToken },
      );
      expect(assignedBefore.status === 200, `assigned -> ${assignedBefore.status}`);

      const compressorLink = (assignedBefore.data || []).find((entry) =>
        entry.product?.name.includes('Компресор авто цифровий 150 PSI'),
      );
      expect(Boolean(compressorLink), 'compressor store link missing');
      const virtualBefore = Number(compressorLink.virtualStock);

      const dropshipperBefore = await api('/api/analytics', {
        token: context.dropshipperToken,
      });
      const balanceBefore = Number(dropshipperBefore.data?.balance ?? 0);

      const product = await api('/api/products?page=1&limit=50', {
        token: context.dropshipperToken,
      });
      const compressor = (product.data?.products || []).find((entry) =>
        entry.name.includes('Компресор авто цифровий 150 PSI'),
      );
      expect(Boolean(compressor), 'compressor product missing');

      const created = await api('/api/orders', {
        method: 'POST',
        token: context.dropshipperToken,
        body: {
          customerName: 'E2E Cancel Customer',
          customerPhone: '+380501230044',
          customerAddress: 'Київ, вул. Скасування 1',
          notes: 'E2E cancel test',
          items: [{ productId: compressor.id, quantity: 1 }],
        },
      });
      expect(created.status === 201, `order create -> ${created.status}`);

      const orderId = created.data.id;
      const cancel = await api(`/api/orders/${orderId}`, {
        method: 'DELETE',
        token: context.dropshipperToken,
      });
      expect(cancel.status === 204, `cancel -> ${cancel.status}`);

      const afterOrder = await api(`/api/orders/${orderId}`, {
        token: context.dropshipperToken,
      });
      expect(afterOrder.status === 200, `order read -> ${afterOrder.status}`);
      expect(
        afterOrder.data?.status === 'cancelled',
        `order status is ${afterOrder.data?.status}`,
      );

      const assignedAfter = await api(
        `/api/store-products/assigned/${context.store.id}`,
        { token: context.dropshipperToken },
      );
      const linkAfter = (assignedAfter.data || []).find((entry) =>
        entry.product?.name.includes('Компресор авто цифровий 150 PSI'),
      );
      expect(
        Number(linkAfter?.virtualStock) === virtualBefore,
        `virtual stock ${linkAfter?.virtualStock} != ${virtualBefore}`,
      );

      const dropshipperAfter = await api('/api/analytics', {
        token: context.dropshipperToken,
      });
      const balanceAfter = Number(dropshipperAfter.data?.balance ?? 0);
      expect(
        Math.abs(balanceAfter - balanceBefore) < 0.01,
        `balance ${balanceAfter} != ${balanceBefore}`,
      );

      return { orderId, virtualBefore, virtualAfter: Number(linkAfter?.virtualStock) };
    });

    await record('renderer: no unexpected console errors', async () => {
      const unexpected = consoleErrors.filter((entry) => {
        const message = String(entry.message || '');
        const source = String(entry.sourceId || '');

        // Очікуваний 401 від /auth/refresh, коли гість відкриває SPA.
        if (
          message.includes('Failed to load resource') &&
          source.includes('/api/auth/refresh')
        ) {
          return false;
        }

        return true;
      });

      expect(
        unexpected.length === 0,
        `console errors: ${unexpected
          .map((entry) => entry.message)
          .join(' | ')}`,
      );

      return { captured: consoleErrors.length, unexpected: unexpected.length };
    });
  } finally {
    const failed = results.filter((entry) => !entry.ok);

    console.log(
      'E2E_RESULT',
      JSON.stringify(
        {
          appUrl,
          passed: results.length - failed.length,
          failed: failed.length,
          consoleErrors,
          results,
        },
        null,
        2,
      ),
    );

    return { ok: failed.length === 0, results };
  }
}

module.exports = { runE2E };
