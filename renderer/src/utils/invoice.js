import { formatDate, ORDER_STATUS_LABELS } from './format';

/**
 * HTML для рахунку-фактури. Він рендериться не в застосунку, а в
 * прихованому вікні Electron і зберігається у PDF через printToPDF.
 * Тому стилі інлайн у документі — без залежності від CSS застосунку.
 */

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const money = (value) =>
  new Intl.NumberFormat('uk-UA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const orderNumber = (order) => String(order.id).slice(0, 8).toUpperCase();

export function buildInvoiceHtml(order) {
  const isWholesale = order.source === 'b2b';
  const sellerName = isWholesale
    ? order.supplier?.name || 'Постачальник'
    : order.store?.name || order.supplier?.name || 'Swiftly';
  const sellerLine = isWholesale
    ? 'Постачальник (B2B-закупівля)'
    : 'Магазин дропшипера';

  const items = (order.items || [])
    .map((item, index) => {
      const quantity = Number(item.quantity) || 0;
      const price = Number(item.priceAtOrder) || 0;

      return `
        <tr>
          <td class="num muted">${index + 1}</td>
          <td>
            <div class="item-name">${escapeHtml(item.product?.name || 'Товар')}</div>
            ${item.product?.sku ? `<div class="item-sku">SKU ${escapeHtml(item.product.sku)}</div>` : ''}
          </td>
          <td class="num">${quantity}</td>
          <td class="num">${money(price)}</td>
          <td class="num strong">${money(price * quantity)}</td>
        </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="uk">
<head>
<meta charset="utf-8">
<title>Рахунок ${escapeHtml(orderNumber(order))}</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
    color: #1b1b1b;
    font-size: 12px;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet { padding: 36px 40px 28px; width: 100%; min-height: 276mm; display: flex; flex-direction: column; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 32px; }
  .brand { font-size: 24px; font-weight: 800; letter-spacing: .16em; }
  .brand span { color: #c6ff2e; }
  .brand-note { color: #7a7a7a; font-size: 10px; letter-spacing: .12em; text-transform: uppercase; margin-top: 6px; }
  .doc { text-align: right; }
  .doc h1 { margin: 0; font-size: 21px; letter-spacing: .02em; }
  .doc .number { font-size: 13px; font-weight: 700; margin-top: 4px; }
  .doc .date { color: #6b6b6b; margin-top: 4px; font-size: 11px; }
  .rule { height: 3px; background: #111; margin: 22px 0 24px; }
  .rule span { display: block; width: 74px; height: 3px; background: #c6ff2e; }
  .parties { display: flex; gap: 28px; margin-bottom: 26px; }
  .party { flex: 1; border: 1px solid #dcdcdc; border-radius: 4px; padding: 14px 16px; }
  .party h2 { margin: 0 0 8px; font-size: 9px; letter-spacing: .14em; text-transform: uppercase; color: #777; }
  .party .name { font-size: 14px; font-weight: 700; margin-bottom: 6px; }
  .party .line { color: #4a4a4a; margin-top: 3px; line-height: 1.45; }
  table { width: 100%; border-collapse: collapse; }
  thead th {
    text-align: left; font-size: 9px; letter-spacing: .1em; text-transform: uppercase;
    color: #6d6d6d; border-bottom: 2px solid #111; padding: 9px 10px;
  }
  tbody td { border-bottom: 1px solid #e6e6e6; padding: 11px 10px; vertical-align: top; }
  tbody tr:nth-child(even) td { background: #fafafa; }
  .num { text-align: right; white-space: nowrap; }
  thead th.num { text-align: right; }
  .muted { color: #9a9a9a; }
  .strong { font-weight: 700; }
  .item-name { font-weight: 600; line-height: 1.4; }
  .item-sku { color: #8a8a8a; font-size: 10px; margin-top: 2px; letter-spacing: .04em; }
  .bottom { display: flex; justify-content: space-between; gap: 32px; margin-top: 24px; }
  .meta { color: #555; font-size: 11px; line-height: 1.7; max-width: 300px; }
  .meta b { color: #1b1b1b; }
  .totals { width: 280px; margin-left: auto; }
  .total-row { display: flex; justify-content: space-between; padding: 7px 0; border-bottom: 1px solid #e6e6e6; }
  .total-row span:first-child { color: #666; }
  .total-row.grand { border-bottom: none; border-top: 2px solid #111; margin-top: 6px; padding-top: 12px; font-size: 15px; font-weight: 800; }
  .total-row.grand span:first-child { color: #1b1b1b; }
  .footer { margin-top: auto; padding-top: 34px; border-top: 1px solid #e6e6e6; color: #8a8a8a; font-size: 10px; display: flex; justify-content: space-between; gap: 16px; }
  .thanks { color: #1b1b1b; font-size: 12px; font-weight: 600; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="top">
      <div>
        <div class="brand">SWIFT<span>LY</span></div>
        <div class="brand-note">дропшипінг без складу</div>
      </div>
      <div class="doc">
        <h1>РАХУНОК-ФАКТУРА</h1>
        <div class="number">№ ${escapeHtml(orderNumber(order))}</div>
        <div class="date">від ${escapeHtml(formatDate(order.createdAt))}</div>
      </div>
    </div>

    <div class="rule"><span></span></div>

    <div class="parties">
      <div class="party">
        <h2>${escapeHtml(sellerLine)}</h2>
        <div class="name">${escapeHtml(sellerName)}</div>
        ${order.store?.slug ? `<div class="line">Код магазину: ${escapeHtml(order.store.slug)}</div>` : ''}
        ${order.supplier?.email ? `<div class="line">${escapeHtml(order.supplier.email)}</div>` : ''}
      </div>
      <div class="party">
        <h2>Отримувач</h2>
        <div class="name">${escapeHtml(order.customerName)}</div>
        <div class="line">${escapeHtml(order.customerPhone)}</div>
        <div class="line">${escapeHtml(order.customerAddress)}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="num" style="width:34px">№</th>
          <th>Товар</th>
          <th class="num" style="width:64px">К-сть</th>
          <th class="num" style="width:92px">Ціна, ₴</th>
          <th class="num" style="width:104px">Сума, ₴</th>
        </tr>
      </thead>
      <tbody>
        ${items || '<tr><td colspan="5" class="muted">Позицій немає</td></tr>'}
      </tbody>
    </table>

    <div class="bottom">
      <div class="meta">
        <div>Статус: <b>${escapeHtml(ORDER_STATUS_LABELS[order.status] || order.status)}</b></div>
        ${order.trackingNumber
          ? order.trackingNumber
              .split(',')
              .map((tracking) => tracking.trim())
              .filter(Boolean)
              .map(
                (tracking, index, all) =>
                  `<div>Трек-номер${all.length > 1 ? ` ${index + 1}` : ''}: <b>${escapeHtml(tracking)}</b></div>`,
              )
              .join('')
          : ''}
        ${order.deliveryProvider === 'novaposhta'
          ? `<div>Доставка: <b>Нова Пошта · ${order.deliveryType === 'postomat' ? 'поштомат' : 'відділення'}</b></div>`
          : '<div>Доставка: <b>ручна адреса</b></div>'}
        ${order.notes ? `<div>Примітка: ${escapeHtml(order.notes)}</div>` : ''}
        <div>Тип продажу: <b>${isWholesale ? 'B2B (гуртова закупівля)' : 'B2C (роздріб)'}</b></div>
      </div>
      <div class="totals">
        <div class="total-row"><span>Позицій</span><span>${(order.items || []).length}</span></div>
        <div class="total-row"><span>Сума без доставки</span><span>${money(order.totalRetail)} ₴</span></div>
        <div class="total-row grand"><span>До сплати</span><span>${money(order.totalRetail)} ₴</span></div>
      </div>
    </div>

    <div class="footer">
      <div>
        <div class="thanks">Дякуємо за замовлення!</div>
        <div>Документ сформовано ${escapeHtml(formatDate(new Date()))} · Swiftly Desktop</div>
      </div>
      <div style="text-align:right">
        <div>Ціни вказані у гривнях (₴).</div>
        <div>Рахунок не є податковою накладною.</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function invoiceFileName(order) {
  return `swiftly-invoice-${orderNumber(order)}.pdf`;
}
