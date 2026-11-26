/**
 * Мобільна сторінка вітрини.
 *
 * Свідомо один самодостатній HTML-файл без зовнішніх ресурсів:
 *  - працює офлайн, у локальній мережі, без CDN і без збірки;
 *  - жодних даних із сервера в шаблон не підставляється (усе через API
 *    і textContent), тому немає ризику HTML-ін'єкції з назви магазину.
 *
 * Сторінка живе за адресою /s/<slug>/<token>, а всі запити йдуть на
 * /s/<slug>/<token>/api/* — той самий origin, без CORS.
 */
export function renderStorefrontPage(): string {
  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0A0A0A">
<title>Вітрина</title>
<style>
  :root{
    --bg:#0A0A0A; --surface:#141414; --surface-2:#1C1C1C; --border:#2A2A2A;
    --text:#F1EDE6; --muted:#8A8580; --accent:#F5A623; --accent-ink:#161006;
    --danger:#E0503A; --success:#4CAF7D;
  }
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  html,body{margin:0;padding:0}
  body{
    background:var(--bg); color:var(--text);
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
    line-height:1.5; min-height:100vh; padding-bottom:96px;
  }
  img{display:block;max-width:100%}
  button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
  input,textarea{font:inherit}
  .wrap{max-width:1080px;margin:0 auto;padding:0 16px}

  header.top{padding:20px 0 8px}
  .brand{display:flex;align-items:center;gap:8px;font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--accent);font-weight:700}
  .brand span.mark{font-size:15px}
  h1.store{font-size:26px;line-height:1.2;margin:10px 0 6px;letter-spacing:-.01em}
  p.desc{margin:0;color:var(--muted);font-size:14px;max-width:60ch}
  .meta{margin-top:12px;font-size:11px;color:#6b6660;display:flex;gap:10px;flex-wrap:wrap;align-items:center}
  .dot{width:6px;height:6px;border-radius:50%;background:var(--success);display:inline-block}
  .reg-link{color:var(--accent);font-size:11.5px;text-decoration:underline;text-underline-offset:2px}

  .chips{display:flex;gap:8px;overflow-x:auto;padding:16px 0 6px;scrollbar-width:none}
  .chips::-webkit-scrollbar{display:none}
  .chip{flex:0 0 auto;border:1px solid var(--border);background:var(--surface);color:var(--muted);padding:7px 14px;border-radius:999px;font-size:13px;white-space:nowrap;transition:.15s}
  .chip.active{background:var(--accent);border-color:var(--accent);color:var(--accent-ink);font-weight:700}

  .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:12px 0 8px}
  @media(min-width:640px){.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}}
  @media(min-width:960px){.grid{grid-template-columns:repeat(4,minmax(0,1fr))}}

  .card{background:var(--surface);border:1px solid var(--border);border-radius:14px;overflow:hidden;display:flex;flex-direction:column}
  .thumb{aspect-ratio:4/3;background:linear-gradient(135deg,#1E1B16,#111);display:flex;align-items:center;justify-content:center;overflow:hidden}
  .thumb img{width:100%;height:100%;object-fit:cover}
  .thumb span{font-size:34px;font-weight:800;color:#3a352d}
  .card-body{padding:10px 12px 12px;display:flex;flex-direction:column;gap:8px;flex:1}
  .card-body h3{font-size:13.5px;font-weight:600;margin:0;line-height:1.35;min-height:2.7em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .card-foot{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:8px}
  .price{font-weight:800;font-size:15px;letter-spacing:-.01em}
  .add{width:34px;height:34px;border-radius:10px;background:var(--accent);color:var(--accent-ink);font-size:20px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:0 0 auto}
  .add:disabled{background:var(--surface-2);color:#5c5750}
  .stock{font-size:10.5px;color:var(--muted)}
  .stock.low{color:var(--accent)}

  .empty{padding:48px 0;text-align:center;color:var(--muted);font-size:14px}
  .skeleton{height:210px;border-radius:14px;background:linear-gradient(90deg,#151515,#1d1d1d,#151515);background-size:200% 100%;animation:sh 1.2s infinite}
  @keyframes sh{0%{background-position:200% 0}100%{background-position:-200% 0}}

  .cartbar{position:fixed;left:0;right:0;bottom:0;padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:rgba(10,10,10,.92);backdrop-filter:blur(12px);border-top:1px solid var(--border);display:flex;align-items:center;gap:12px;transform:translateY(110%);visibility:hidden;transition:transform .2s ease,visibility .2s;z-index:30}
  .cartbar.show{transform:none;visibility:visible}
  .cartbar button.open{flex:1;background:var(--accent);color:var(--accent-ink);border-radius:12px;padding:13px 16px;font-weight:800;font-size:14px;display:flex;justify-content:space-between;align-items:center}
  .cartbar .total{font-weight:800;font-size:15px;min-width:80px;text-align:right}

  .sheet{position:fixed;inset:0;z-index:40;display:none}
  .sheet.open{display:block}
  .sheet .backdrop{position:absolute;inset:0;background:rgba(0,0,0,.6)}
  .panel{position:absolute;left:0;right:0;bottom:0;max-height:88vh;background:var(--bg);border-top:1px solid var(--border);border-radius:18px 18px 0 0;display:flex;flex-direction:column;transform:translateY(12px);opacity:0;transition:.18s}
  .sheet.open .panel{transform:none;opacity:1}
  .panel-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;border-bottom:1px solid var(--border)}
  .panel-head h2{font-size:16px;margin:0}
  .close{width:32px;height:32px;border-radius:8px;background:var(--surface-2);color:var(--muted);font-size:18px}
  .panel-body{overflow:auto;padding:8px 18px 18px}

  .line{display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #1c1c1c}
  .line .name{flex:1;font-size:13.5px;line-height:1.35}
  .line .unit{display:block;color:var(--muted);font-size:11.5px;margin-top:2px}
  .qty{display:flex;align-items:center;gap:8px;background:var(--surface);border:1px solid var(--border);border-radius:9px;padding:3px}
  .qty button{width:26px;height:26px;font-size:15px;color:var(--text);display:flex;align-items:center;justify-content:center}
  .qty b{min-width:18px;text-align:center;font-size:13px}
  .line .sum{width:74px;text-align:right;font-weight:700;font-size:13px}
  .link-danger{color:var(--danger);font-size:11px;margin-top:4px}

  .totals{display:flex;justify-content:space-between;align-items:baseline;padding:16px 0 6px;font-size:14px}
  .totals strong{font-size:20px}

  form.checkout{display:flex;flex-direction:column;gap:12px;margin-top:10px}
  .field{display:flex;flex-direction:column;gap:6px}
  .field label{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:700}
  .field input,.field textarea{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:12px 13px;color:var(--text);font-size:15px;width:100%}
  .field input:focus,.field textarea:focus{outline:none;border-color:var(--accent)}
  .field textarea{resize:vertical;min-height:64px}
  .submit{background:var(--accent);color:var(--accent-ink);border-radius:12px;padding:14px;font-weight:800;font-size:15px;margin-top:4px}
  .submit:disabled{opacity:.6}
  .hint{font-size:11.5px;color:#6b6660;text-align:center;margin:2px 0 0}

  .np{display:flex;flex-direction:column;gap:10px}
  .np-modes{display:grid;grid-template-columns:1fr 1fr;border:1px solid var(--border);border-radius:10px;overflow:hidden}
  .np-modes button{padding:11px 8px;background:var(--surface);color:var(--muted);font-size:12.5px;font-weight:700}
  .np-modes button.active{background:var(--accent);color:var(--accent-ink)}
  .np-city{position:relative}
  .np-city input{width:100%;background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:12px 42px 12px 13px;color:var(--text);font-size:15px}
  .np-city input:focus{outline:none;border-color:var(--accent)}
  .np-clear{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:30px;height:30px;border-radius:8px;background:var(--surface-2);color:var(--muted);font-size:13px}
  .np-spin{position:absolute;right:14px;top:50%;width:14px;height:14px;margin-top:-7px;border:2px solid var(--border);border-top-color:var(--accent);border-radius:50%;animation:sp .7s linear infinite}
  @keyframes sp{to{transform:rotate(360deg)}}
  .np-drop{margin-top:4px;max-height:210px;overflow:auto;border:1px solid var(--border);border-radius:10px;background:var(--surface)}
  .np-option{display:block;width:100%;padding:11px 12px;text-align:left;border-bottom:1px solid #242424}
  .np-option:last-child{border-bottom:0}
  .np-option .t{display:block;font-size:12.5px;line-height:1.4;color:var(--text)}
  .np-option .m{display:flex;align-items:center;gap:6px;margin-top:2px;font-size:10.5px;color:var(--muted)}
  .np-option.selected{box-shadow:inset 3px 0 0 var(--accent);background:var(--surface-2)}
  .np-badge{display:inline-block;padding:1px 5px;border-radius:4px;font-size:9px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
  .np-badge.branch{background:rgba(91,156,246,.14);color:#7fb4ff}
  .np-badge.postomat{background:rgba(245,166,35,.14);color:var(--accent)}
  .np-tabs{display:flex;gap:4px}
  .np-tabs button{flex:1;padding:8px 4px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--muted);font-size:10.5px;display:flex;align-items:center;justify-content:center;gap:4px}
  .np-tabs button.active{border-color:var(--accent);color:var(--accent);background:rgba(245,166,35,.08)}
  .np-tabs .n{font-size:9.5px;color:var(--muted);background:var(--surface-2);border-radius:8px;padding:0 4px}
  .np-search{background:var(--surface);border:1px solid var(--border);border-radius:9px;padding:10px 12px;color:var(--text);font-size:13px;width:100%}
  .np-search:focus{outline:none;border-color:var(--accent)}
  .np-list{max-height:220px;overflow:auto;border:1px solid var(--border);border-radius:10px;background:var(--surface)}
  .np-note{font-size:11px;line-height:1.45;color:var(--muted);padding:7px 9px;border-left:2px solid var(--accent);background:rgba(245,166,35,.06);border-radius:4px}
  .np-link{padding:0;color:var(--accent);font-size:11.5px;text-decoration:underline;text-align:left;margin-top:4px}
  .np-empty{font-size:11.5px;color:var(--muted);padding:10px 0}

  .success{text-align:center;padding:28px 8px 12px}
  .success .ico{width:64px;height:64px;border-radius:50%;background:rgba(76,175,125,.14);color:var(--success);display:flex;align-items:center;justify-content:center;font-size:30px;margin:0 auto 14px}
  .success h2{font-size:20px;margin:0 0 6px}
  .success p{color:var(--muted);font-size:13.5px;margin:0 0 14px}
  .success .num{display:inline-block;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:6px 12px;font-family:ui-monospace,monospace;font-size:12px;color:var(--accent)}
  .success .again{margin-top:18px;background:var(--surface-2);border:1px solid var(--border);border-radius:12px;padding:12px 18px;font-weight:700;font-size:14px}

  .toast{position:fixed;left:50%;bottom:96px;transform:translate(-50%,16px);background:var(--surface-2);border:1px solid var(--border);color:var(--text);padding:9px 14px;border-radius:10px;font-size:12.5px;opacity:0;pointer-events:none;transition:.18s;z-index:50}
  .toast.show{opacity:1;transform:translate(-50%,0)}

  .error{background:rgba(224,80,58,.12);border:1px solid rgba(224,80,58,.4);color:#ffb3a7;border-radius:10px;padding:10px 12px;font-size:12.5px;margin-top:6px}
  .success-msg{background:rgba(76,175,125,.12);border:1px solid rgba(76,175,125,.4);color:#8fd6b4;border-radius:10px;padding:10px 12px;font-size:12.5px;margin-top:6px}
  .powered{padding:26px 0 8px;text-align:center;color:#4b4741;font-size:10.5px;letter-spacing:.08em;text-transform:uppercase}
</style>
</head>
<body>
<header class="top wrap">
  <div class="brand"><span class="mark">▲</span> Swiftly · вітрина магазину</div>
  <h1 class="store" id="storeName">Завантаження…</h1>
  <p class="desc" id="storeDesc"></p>
  <div class="meta">
    <span class="dot"></span> Онлайн-замовлення · акаунт не обов’язковий
    <a class="reg-link" id="registerLink" href="#">Створити акаунт</a>
  </div>
</header>

<main class="wrap">
  <div class="chips" id="chips"></div>
  <div class="grid" id="grid">
    <div class="skeleton"></div><div class="skeleton"></div>
    <div class="skeleton"></div><div class="skeleton"></div>
  </div>
  <div class="empty" id="empty" hidden>У цьому магазині поки немає товарів</div>
  <div class="empty" id="errorBox" hidden></div>
  <div class="powered">Працює локально · дані не покидають ваш комп'ютер</div>
</main>

<div class="cartbar" id="cartbar">
  <button class="open" id="openCart" type="button">
    <span>Кошик · <span id="cartCount">0</span></span>
    <span id="cartTotal">₴ 0</span>
  </button>
</div>

<div class="sheet" id="sheet" aria-hidden="true">
  <div class="backdrop" data-close></div>
  <div class="panel" role="dialog" aria-modal="true" aria-label="Кошик">
    <div class="panel-head">
      <h2 id="panelTitle">Кошик</h2>
      <button class="close" type="button" data-close aria-label="Закрити">✕</button>
    </div>
    <div class="panel-body" id="panelBody"></div>
  </div>
</div>

<div class="toast" id="toast"></div>

<script>
(function () {
  var BASE = location.pathname.replace(/\\/+$/, '');
  var SLUG = BASE.split('/')[2] || 'store';
  var CART_KEY = 'swiftly-cart-' + SLUG;

  var state = {
    products: [],
    cart: {},
    category: 'all',
    store: null,
    submitting: false,
    error: null,
    form: { name: '', phone: '', notes: '' },
    delivery: {
      mode: 'novaposhta',
      cityQuery: '',
      cityRef: '',
      cityName: '',
      cityArea: '',
      cityResults: [],
      cityMessage: '',
      citySource: null,
      cityRequestId: 0,
      loadingCities: false,
      warehouses: [],
      warehousesMessage: '',
      loadingWarehouses: false,
      warehouseType: 'all',
      warehouseQuery: '',
      warehouse: null,
      manualAddress: ''
    }
  };

  try {
    state.cart = JSON.parse(localStorage.getItem(CART_KEY) || '{}') || {};
  } catch (e) {
    state.cart = {};
  }

  var el = {
    storeName: document.getElementById('storeName'),
    storeDesc: document.getElementById('storeDesc'),
    chips: document.getElementById('chips'),
    grid: document.getElementById('grid'),
    empty: document.getElementById('empty'),
    errorBox: document.getElementById('errorBox'),
    cartbar: document.getElementById('cartbar'),
    cartCount: document.getElementById('cartCount'),
    cartTotal: document.getElementById('cartTotal'),
    openCart: document.getElementById('openCart'),
    sheet: document.getElementById('sheet'),
    panelBody: document.getElementById('panelBody'),
    panelTitle: document.getElementById('panelTitle'),
    registerLink: document.getElementById('registerLink'),
    toast: document.getElementById('toast')
  };

  if (el.registerLink) {
    el.registerLink.href = BASE + '/register';
  }

  function money(value) {
    return '₴ ' + Number(value || 0).toLocaleString('uk-UA', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    });
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function saveCart() {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
    } catch (e) {}
  }

  function byId(id) {
    for (var i = 0; i < state.products.length; i += 1) {
      if (state.products[i].id === id) return state.products[i];
    }
    return null;
  }

  function cartItems() {
    var items = [];
    Object.keys(state.cart).forEach(function (id) {
      var product = byId(id);
      var qty = state.cart[id];
      if (product && qty > 0) items.push({ product: product, qty: qty });
    });
    return items;
  }

  function totals() {
    var total = 0;
    var count = 0;
    cartItems().forEach(function (item) {
      total += Number(item.product.retailPrice) * item.qty;
      count += item.qty;
    });
    return { total: total, count: count };
  }

  function toast(message) {
    el.toast.textContent = message;
    el.toast.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () {
      el.toast.classList.remove('show');
    }, 1600);
  }

  function categories() {
    var seen = {};
    var list = [];
    state.products.forEach(function (product) {
      if (product.categoryName && !seen[product.categoryName]) {
        seen[product.categoryName] = true;
        list.push(product.categoryName);
      }
    });
    return list;
  }

  function renderChips() {
    var list = categories();

    if (list.length < 2) {
      el.chips.style.display = 'none';
      return;
    }

    el.chips.style.display = '';
    el.chips.innerHTML =
      '<button type="button" class="chip ' +
      (state.category === 'all' ? 'active' : '') +
      '" data-cat="all">Усі товари</button>' +
      list
        .map(function (name) {
          return (
            '<button type="button" class="chip ' +
            (state.category === name ? 'active' : '') +
            '" data-cat="' + escapeHtml(name) + '">' + escapeHtml(name) + '</button>'
          );
        })
        .join('');
  }

  function renderProducts() {
    var list = state.products.filter(function (product) {
      return state.category === 'all' || product.categoryName === state.category;
    });

    el.empty.hidden = list.length !== 0;

    el.grid.innerHTML = list
      .map(function (product) {
        var inCart = state.cart[product.id] || 0;
        var thumb = product.image
          ? '<img src="' + escapeHtml(product.image) + '" alt="" loading="lazy" onerror="this.remove()">'
          : '<span>' + escapeHtml((product.name || '?').slice(0, 1).toUpperCase()) + '</span>';

        return (
          '<article class="card">' +
            '<div class="thumb">' + thumb + '</div>' +
            '<div class="card-body">' +
              '<h3>' + escapeHtml(product.name) + '</h3>' +
              (product.stock > 0
                ? '<span class="stock' + (product.stock <= 3 ? ' low' : '') + '">' +
                  (product.stock <= 3 ? 'Залишилось ' + product.stock + ' шт.' : 'В наявності') +
                  '</span>'
                : '<span class="stock">Немає в наявності</span>') +
              '<div class="card-foot">' +
                '<span class="price">' + money(product.retailPrice) + '</span>' +
                '<button type="button" class="add" data-add="' + product.id + '"' +
                  (product.stock <= 0 ? ' disabled' : '') +
                  ' aria-label="Додати в кошик">' +
                  (product.stock <= 0 ? '—' : (inCart ? '+' : '+')) +
                '</button>' +
              '</div>' +
            '</div>' +
          '</article>'
        );
      })
      .join('');
  }

  function renderCartBar() {
    var t = totals();
    el.cartCount.textContent = t.count;
    el.cartTotal.textContent = money(t.total);
    el.cartbar.classList.toggle('show', t.count > 0);
  }

  function npCounts() {
    var counts = { all: 0, branch: 0, postomat: 0 };

    state.delivery.warehouses.forEach(function (warehouse) {
      counts.all += 1;
      counts[warehouse.type] = (counts[warehouse.type] || 0) + 1;
    });

    return counts;
  }

  function npVisibleWarehouses() {
    var d = state.delivery;
    var query = d.warehouseQuery.trim().toLocaleLowerCase('uk-UA');

    return d.warehouses.filter(function (warehouse) {
      if (d.warehouseType !== 'all' && warehouse.type !== d.warehouseType) {
        return false;
      }

      if (!query) return true;

      return (
        warehouse.description.toLocaleLowerCase('uk-UA').indexOf(query) !== -1 ||
        String(warehouse.number).indexOf(query) !== -1
      );
    });
  }

  function npTab(type, label, count) {
    return (
      '<button type="button" data-np-type="' + type + '"' +
        (state.delivery.warehouseType === type ? ' class="active"' : '') + '>' +
        label + '<span class="n">' + count + '</span>' +
      '</button>'
    );
  }

  function warehouseListHtml() {
    var d = state.delivery;

    if (d.loadingWarehouses) {
      return '<div class="np-empty">Завантажуємо відділення…</div>';
    }

    if (!d.warehouses.length) {
      return (
        '<div class="np-empty">' +
          escapeHtml(d.warehousesMessage || 'У цьому місті не знайдено відділень.') +
        '</div>' +
        (d.warehousesMessage
          ? '<button type="button" class="np-link" style="margin:0 12px 10px" data-np-manual>Ввести адресу вручну</button>'
          : '')
      );
    }

    var all = npVisibleWarehouses();

    if (!all.length) {
      return '<div class="np-empty">Нічого не знайдено за цим запитом.</div>';
    }

    var list = all.slice(0, 60);
    var html = list
      .map(function (warehouse) {
        var selected = d.warehouse && d.warehouse.ref === warehouse.ref;
        return (
          '<button type="button" class="np-option' + (selected ? ' selected' : '') + '" data-np-wh="' +
            escapeHtml(warehouse.ref) + '">' +
            '<span class="t">' + escapeHtml(warehouse.description) + '</span>' +
            '<span class="m"><span class="np-badge ' + warehouse.type + '">' +
              escapeHtml(warehouse.typeLabel) + '</span></span>' +
          '</button>'
        );
      })
      .join('');

    if (all.length > list.length) {
      html +=
        '<div class="np-note" style="margin:8px">Показано перші ' + list.length +
          ' із ' + all.length + '. Уточніть номер або вулицю.</div>';
    }

    return html;
  }

  function cityResultsHtml() {
    var d = state.delivery;
    var html = '';

    if (d.cityResults.length) {
      html += d.cityResults
        .map(function (city) {
          return (
            '<button type="button" class="np-option" data-np-city="' + escapeHtml(city.ref) + '">' +
              '<span class="t">' + escapeHtml(city.name) + '</span>' +
              '<span class="m">' +
                escapeHtml([city.settlementType, city.area].filter(Boolean).join(' · ')) +
              '</span>' +
            '</button>'
          );
        })
        .join('');
    }

    if (d.citySource === 'stale') {
      html += '<div class="np-note">Показано збережений довідник — немає зв’язку з Новою Поштою.</div>';
    }

    if (d.cityMessage) {
      html +=
        '<div class="np-note">' + escapeHtml(d.cityMessage) +
          (d.citySource === 'unavailable'
            ? '<button type="button" class="np-link" data-np-manual>Ввести адресу вручну</button>'
            : '') +
        '</div>';
    }

    return html || '<div class="np-empty">Нічого не знайдено. Спробуйте іншу назву.</div>';
  }

  function deliveryBlockHtml() {
    var d = state.delivery;
    var modes =
      '<div class="np-modes">' +
        '<button type="button" data-np-mode="novaposhta"' +
          (d.mode === 'novaposhta' ? ' class="active"' : '') + '>Нова Пошта</button>' +
        '<button type="button" data-np-mode="manual"' +
          (d.mode === 'manual' ? ' class="active"' : '') + '>Вручну</button>' +
      '</div>';

    if (d.mode === 'manual') {
      return (
        '<div class="np">' + modes +
          '<div class="field"><label for="npManual">Адреса доставки</label>' +
            '<textarea id="npManual" maxlength="500" placeholder="Місто, вулиця, будинок, квартира">' +
              escapeHtml(d.manualAddress) +
            '</textarea>' +
          '</div>' +
          '<button type="button" class="np-link" data-np-mode="novaposhta">← Вибрати відділення Нової Пошти</button>' +
        '</div>'
      );
    }

    var city;

    if (d.cityRef) {
      city =
        '<div class="np-city">' +
          '<input value="' + escapeHtml(d.cityQuery) + '" readonly aria-label="Вибране місто">' +
          '<button type="button" class="np-clear" data-np-clear-city aria-label="Змінити місто">✕</button>' +
        '</div>';
    } else {
      city =
        '<div class="np-city">' +
          '<input id="npCity" value="' + escapeHtml(d.cityQuery) + '" placeholder="Почніть вводити назву міста" autocomplete="off" maxlength="60">' +
        '</div>' +
        '<div class="np-drop" id="npCityResults"' + (d.cityResults.length || d.cityMessage ? '' : ' hidden') + '>' +
          cityResultsHtml() +
        '</div>';
    }

    var body = '<div class="field"><label for="npCity">Місто</label>' + city + '</div>';

    if (d.cityRef) {
      var counts = npCounts();

      body +=
        '<div class="np">' +
          '<div class="np-tabs">' +
            npTab('all', 'Усі', counts.all) +
            npTab('branch', 'Відділення', counts.branch) +
            npTab('postomat', 'Поштомати', counts.postomat) +
          '</div>' +
          '<input id="npWhSearch" class="np-search" value="' + escapeHtml(d.warehouseQuery) +
            '" placeholder="Номер або вулиця" maxlength="80" aria-label="Пошук відділення">' +
          '<div class="np-list" id="npWarehouseList">' + warehouseListHtml() + '</div>' +
          (d.warehousesMessage && d.warehouses.length
            ? '<div class="np-note">' + escapeHtml(d.warehousesMessage) + '</div>'
            : '') +
        '</div>';
    } else if (!d.cityMessage) {
      body +=
        '<p class="hint" style="text-align:left;color:var(--muted)">' +
          'Виберіть місто — відділення та поштомати з’являться автоматично.' +
        '</p>';
    }

    return '<div class="np">' + modes + body + '</div>';
  }

  function updateCityResultsBox() {
    var box = document.getElementById('npCityResults');

    if (!box) return;

    box.hidden = false;
    box.innerHTML = cityResultsHtml();
  }

  function updateWarehouseList() {
    var box = document.getElementById('npWarehouseList');

    if (box) box.innerHTML = warehouseListHtml();
  }

  var cityTimer = null;

  function searchCities(query) {
    clearTimeout(cityTimer);

    var d = state.delivery;
    var q = String(query || '').trim();

    d.cityResults = [];
    d.cityMessage = '';
    d.citySource = null;

    if (q.length < 2) {
      var emptyBox = document.getElementById('npCityResults');
      if (emptyBox) emptyBox.hidden = true;
      return;
    }

    var requestId = ++d.cityRequestId;
    var box = document.getElementById('npCityResults');

    if (box) {
      box.hidden = false;
      box.innerHTML = '<div class="np-empty">Шукаємо місто…</div>';
    }

    cityTimer = setTimeout(function () {
      fetch(BASE + '/api/novaposhta/cities?q=' + encodeURIComponent(q))
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        })
        .then(function (data) {
          if (requestId !== d.cityRequestId || d.cityRef) return;

          d.cityResults = Array.isArray(data.items) ? data.items : [];
          d.cityMessage = data.message || '';
          d.citySource = data.source || null;
          updateCityResultsBox();
        })
        .catch(function () {
          if (requestId !== d.cityRequestId || d.cityRef) return;

          d.cityResults = [];
          d.cityMessage = 'Не вдалося завантажити міста. Введіть адресу вручну.';
          d.citySource = 'unavailable';
          updateCityResultsBox();
        });
    }, 400);
  }

  function loadWarehouses(cityRef) {
    var d = state.delivery;

    d.loadingWarehouses = true;
    d.warehouses = [];
    d.warehousesMessage = '';
    renderPanel();

    fetch(BASE + '/api/novaposhta/warehouses?cityRef=' + encodeURIComponent(cityRef))
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then(function (data) {
        if (d.cityRef !== cityRef) return;

        d.warehouses = Array.isArray(data.items) ? data.items : [];
        d.warehousesMessage = data.message || '';
        d.loadingWarehouses = false;
        renderPanel();
      })
      .catch(function () {
        if (d.cityRef !== cityRef) return;

        d.warehouses = [];
        d.warehousesMessage = 'Не вдалося завантажити відділення. Введіть адресу вручну.';
        d.loadingWarehouses = false;
        renderPanel();
      });
  }

  function selectCity(city) {
    var d = state.delivery;

    d.cityRef = city.ref;
    d.cityName = city.name;
    d.cityArea = city.area || '';
    d.cityQuery = city.area ? city.name + ', ' + city.area : city.name;
    d.cityResults = [];
    d.cityMessage = '';
    d.citySource = null;
    d.cityRequestId += 1;
    d.warehouses = [];
    d.warehousesMessage = '';
    d.warehouse = null;
    d.warehouseQuery = '';
    d.warehouseType = 'all';

    renderPanel();
    loadWarehouses(city.ref);
  }

  function resetCity() {
    var d = state.delivery;

    d.cityRef = '';
    d.cityName = '';
    d.cityArea = '';
    d.cityQuery = '';
    d.cityResults = [];
    d.cityMessage = '';
    d.citySource = null;
    d.cityRequestId += 1;
    d.warehouses = [];
    d.warehousesMessage = '';
    d.loadingWarehouses = false;
    d.warehouse = null;
    d.warehouseQuery = '';
    d.warehouseType = 'all';

    renderPanel();
    setTimeout(function () {
      var input = document.getElementById('npCity');
      if (input) input.focus();
    }, 40);
  }

  function selectWarehouse(ref) {
    var d = state.delivery;

    for (var i = 0; i < d.warehouses.length; i += 1) {
      if (d.warehouses[i].ref === ref) {
        d.warehouse = d.warehouses[i];
        break;
      }
    }

    renderPanel();
  }

  function renderPanel() {
    var items = cartItems();
    var t = totals();
    var panelScroll = el.panelBody.scrollTop;

    el.panelTitle.textContent = 'Кошик · ' + t.count;

    if (!items.length) {
      el.panelBody.innerHTML =
        '<div class="empty">Кошик порожній.<br>Додайте товари з вітрини.</div>';
      return;
    }

    var lines = items
      .map(function (item) {
        return (
          '<div class="line">' +
            '<div class="name">' + escapeHtml(item.product.name) +
              '<span class="unit">' + money(item.product.retailPrice) + ' / шт.</span>' +
            '</div>' +
            '<div class="qty">' +
              '<button type="button" data-dec="' + item.product.id + '" aria-label="Менше">−</button>' +
              '<b>' + item.qty + '</b>' +
              '<button type="button" data-inc="' + item.product.id + '" aria-label="Більше">+</button>' +
            '</div>' +
            '<div class="sum">' + money(item.product.retailPrice * item.qty) + '</div>' +
          '</div>'
        );
      })
      .join('');

    el.panelBody.innerHTML =
      lines +
      '<div class="totals"><span>Разом</span><strong>' + money(t.total) + '</strong></div>' +
      '<form class="checkout" id="checkoutForm">' +
        '<div class="field"><label for="fName">Ім’я та прізвище</label>' +
          '<input id="fName" name="customerName" autocomplete="name" maxlength="100" value="' +
            escapeHtml(state.form.name) + '" required></div>' +
        '<div class="field"><label for="fPhone">Телефон</label>' +
          '<input id="fPhone" name="customerPhone" type="tel" inputmode="tel" autocomplete="tel" maxlength="30" value="' +
            escapeHtml(state.form.phone) + '" placeholder="+380…" required></div>' +
        deliveryBlockHtml() +
        '<div class="field"><label for="fNotes">Коментар (необов’язково)</label>' +
          '<textarea id="fNotes" name="notes" maxlength="2000">' + escapeHtml(state.form.notes) + '</textarea></div>' +
        (state.error ? '<div class="error">' + escapeHtml(state.error) + '</div>' : '') +
        '<button class="submit" type="submit"' + (state.submitting ? ' disabled' : '') + '>' +
          (state.submitting ? 'Надсилаємо…' : 'Оформити замовлення · ' + money(t.total)) +
        '</button>' +
        '<p class="hint">Оплата при отриманні. Менеджер магазину зв’яжеться з вами.</p>' +
      '</form>';

    el.panelBody.scrollTop = panelScroll;
  }

  function openSheet() {
    renderPanel();
    el.sheet.classList.add('open');
    el.sheet.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeSheet() {
    el.sheet.classList.remove('open');
    el.sheet.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  function refresh() {
    renderProducts();
    renderCartBar();
    if (el.sheet.classList.contains('open')) renderPanel();
  }

  function addToCart(id, delta) {
    var product = byId(id);
    if (!product) return;

    var next = (state.cart[id] || 0) + delta;

    if (next <= 0) {
      delete state.cart[id];
    } else if (next > product.stock) {
      toast('Більше немає в наявності');
      return;
    } else {
      state.cart[id] = next;
    }

    saveCart();
    refresh();
  }

  function showSuccess(order) {
    el.panelTitle.textContent = 'Замовлення прийнято';
    el.panelBody.innerHTML =
      '<div class="success">' +
        '<div class="ico">✓</div>' +
        '<h2>Дякуємо за замовлення!</h2>' +
        '<p>Магазин отримав його й зв’яжеться з вами для підтвердження.</p>' +
        '<div class="num">№ ' + escapeHtml(String(order.id).slice(0, 8).toUpperCase()) + '</div>' +
        '<p style="margin-top:12px">Сума: <strong>' + money(order.total) + '</strong></p>' +
        '<p style="margin-top:6px;font-size:12px">Якщо товари з різних складів, вони можуть прибути окремими посилками.</p>' +
        '<button type="button" class="again" data-close>Продовжити покупки</button>' +
      '</div>';
    state.cart = {};
    saveCart();
    renderCartBar();
  }

  el.grid.addEventListener('click', function (event) {
    var button = event.target.closest('[data-add]');
    if (!button) return;
    addToCart(button.getAttribute('data-add'), 1);
    toast('Додано в кошик');
  });

  el.chips.addEventListener('click', function (event) {
    var chip = event.target.closest('[data-cat]');
    if (!chip) return;
    state.category = chip.getAttribute('data-cat');
    renderChips();
    renderProducts();
  });

  el.openCart.addEventListener('click', openSheet);

  el.panelBody.addEventListener('input', function (event) {
    var target = event.target;

    if (target.id === 'fName') {
      state.form.name = target.value;
      return;
    }

    if (target.id === 'fPhone') {
      state.form.phone = target.value;
      return;
    }

    if (target.id === 'fNotes') {
      state.form.notes = target.value;
      return;
    }

    if (target.id === 'npManual') {
      state.delivery.manualAddress = target.value;
      return;
    }

    if (target.id === 'npCity') {
      state.delivery.cityQuery = target.value;
      searchCities(target.value);
      return;
    }

    if (target.id === 'npWhSearch') {
      state.delivery.warehouseQuery = target.value;
      updateWarehouseList();
    }
  });

  el.panelBody.addEventListener('keydown', function (event) {
    if (
      event.key === 'Enter' &&
      (event.target.id === 'npCity' || event.target.id === 'npWhSearch')
    ) {
      event.preventDefault();
    }
  });

  el.sheet.addEventListener('click', function (event) {
    if (event.target.closest('[data-close]')) {
      closeSheet();
      return;
    }

    var modeButton = event.target.closest('[data-np-mode]');

    if (modeButton) {
      state.delivery.mode = modeButton.getAttribute('data-np-mode');
      state.error = null;
      renderPanel();
      return;
    }

    if (event.target.closest('[data-np-manual]')) {
      state.delivery.mode = 'manual';
      renderPanel();
      return;
    }

    if (event.target.closest('[data-np-clear-city]')) {
      resetCity();
      return;
    }

    var cityButton = event.target.closest('[data-np-city]');

    if (cityButton) {
      var cityRef = cityButton.getAttribute('data-np-city');

      for (var c = 0; c < state.delivery.cityResults.length; c += 1) {
        if (state.delivery.cityResults[c].ref === cityRef) {
          selectCity(state.delivery.cityResults[c]);
          break;
        }
      }

      return;
    }

    var warehouseButton = event.target.closest('[data-np-wh]');

    if (warehouseButton) {
      selectWarehouse(warehouseButton.getAttribute('data-np-wh'));
      return;
    }

    var typeButton = event.target.closest('[data-np-type]');

    if (typeButton) {
      state.delivery.warehouseType = typeButton.getAttribute('data-np-type');
      renderPanel();
      return;
    }

    var inc = event.target.closest('[data-inc]');
    if (inc) return addToCart(inc.getAttribute('data-inc'), 1);

    var dec = event.target.closest('[data-dec]');
    if (dec) return addToCart(dec.getAttribute('data-dec'), -1);
  });

  el.panelBody.addEventListener('submit', function (event) {
    if (event.target.id !== 'checkoutForm') return;
    event.preventDefault();

    if (state.submitting) return;

    var items = cartItems().map(function (item) {
      return { productId: item.product.id, quantity: item.qty };
    });

    if (!items.length) {
      state.error = 'Кошик порожній';
      renderPanel();
      return;
    }

    var d = state.delivery;
    var isNovaposhta = d.mode === 'novaposhta';
    var nameField = event.target.elements.namedItem('customerName');
    var phoneField = event.target.elements.namedItem('customerPhone');
    var notesField = event.target.elements.namedItem('notes');
    var name = String(nameField ? nameField.value : state.form.name).trim();
    var phone = String(phoneField ? phoneField.value : state.form.phone).trim();
    var notes = String(notesField ? notesField.value : state.form.notes).trim();

    if (name.length < 2) {
      state.error = 'Вкажіть ім’я та прізвище';
      renderPanel();
      return;
    }

    if (phone.length < 5) {
      state.error = 'Вкажіть коректний номер телефону';
      renderPanel();
      return;
    }

    if (isNovaposhta && (!d.cityRef || !d.warehouse)) {
      state.error = 'Оберіть місто та відділення або поштомат Нової Пошти';
      renderPanel();
      return;
    }

    if (!isNovaposhta && d.manualAddress.trim().length < 5) {
      state.error = 'Вкажіть адресу доставки';
      renderPanel();
      return;
    }

    var address = isNovaposhta
      ? 'Нова Пошта: ' + d.cityName + ', ' + d.warehouse.description
      : d.manualAddress.trim();

    var payload = {
      customerName: name,
      customerPhone: phone,
      customerAddress: address,
      deliveryProvider: isNovaposhta ? 'novaposhta' : 'manual',
      notes: notes || undefined,
      items: items
    };

    if (isNovaposhta) {
      payload.deliveryType = d.warehouse.type;
      payload.deliveryCityRef = d.cityRef;
      payload.deliveryCity = d.cityName;
      payload.deliveryWarehouseRef = d.warehouse.ref;
      payload.deliveryWarehouse = d.warehouse.description;
    }

    state.submitting = true;
    state.error = null;
    renderPanel();

    fetch(BASE + '/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (response) {
        return response.json().then(function (data) {
          return { ok: response.ok, status: response.status, data: data };
        });
      })
      .then(function (result) {
        state.submitting = false;

        if (!result.ok) {
          var message = result.data && result.data.message;
          state.error = Array.isArray(message)
            ? message[0]
            : message || 'Не вдалося оформити замовлення';
          renderPanel();
          return;
        }

        showSuccess(result.data);
      })
      .catch(function () {
        state.submitting = false;
        state.error = 'Немає зв’язку з магазином. Перевірте Wi-Fi.';
        renderPanel();
      });
  });

  function load() {
    fetch(BASE + '/api/products')
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then(function (data) {
        state.store = data.store;
        state.products = data.products || [];

        document.title = data.store.name + ' · вітрина';
        el.storeName.textContent = data.store.name;
        el.storeDesc.textContent = data.store.description || '';
        el.storeDesc.hidden = !data.store.description;

        renderChips();
        renderProducts();
        renderCartBar();
      })
      .catch(function () {
        el.grid.hidden = true;
        el.errorBox.hidden = false;
        el.errorBox.textContent =
          'Не вдалося завантажити вітрину. Перевірте, що телефон у тій самій Wi-Fi мережі, і оновіть сторінку.';
      });
  }

  load();
})();
</script>
</body>
</html>`;
}
