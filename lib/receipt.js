// PDF-чек для каждого заказа + общий журнал заказов (CSV для Excel).
// Файлы складываются в папку orders/ и сортируются по номеру: V-1001, V-1002, …
const fs = require('node:fs');
const path = require('node:path');
const PDFDocument = require('pdfkit');
const { fmtDateTime, fmtShort, fileStamp } = require('./deadlines');

const ORDERS_DIR = process.env.VERCEL ? '/tmp/orders' : path.join(__dirname, '..', 'orders');
const JOURNAL = path.join(ORDERS_DIR, 'журнал-заказов.csv');
const FONTS = path.join(__dirname, '..', 'assets', 'fonts');
const STORE = { name: 'вольт', address: 'Бишкек, пр. Чуй, 120', phone: '+996 555 000 000' };

const W = 226.77;      // ширина чековой ленты 80 мм
const M = 14;          // поля
const INNER = W - M * 2;

const DELIVERY = { pickup: 'Самовывоз', courier: 'Курьер' };
const PAYMENT = { cash: 'Наличными', card: 'Картой', installment: 'Рассрочка 0%' };
const money = (n) => `${Math.round(n).toLocaleString('ru-RU').replace(/ | /g, ' ')} сом`;

fs.mkdirSync(ORDERS_DIR, { recursive: true });

function registerFonts(doc) {
  doc.registerFont('r', path.join(FONTS, 'FiraSans_400Regular.ttf'));
  doc.registerFont('b', path.join(FONTS, 'FiraSans_600SemiBold.ttf'));
  doc.registerFont('x', path.join(FONTS, 'FiraSans_800ExtraBold.ttf'));
}

// Рисует чек. Если draw = false — только считает высоту.
function layout(doc, o, draw) {
  let y = M;
  const text = (str, { font = 'r', size = 8.5, align = 'left', color = '#1a1c1a', gap = 3, x = M, width = INNER } = {}) => {
    doc.font(font).fontSize(size);
    const h = doc.heightOfString(str, { width, align, lineGap: 1 });
    if (draw) doc.fillColor(color).text(str, x, y, { width, align, lineGap: 1 });
    y += h + gap;
  };
  const row = (left, right, opts = {}) => {
    const { font = 'r', size = 8.5, gap = 3 } = opts;
    doc.font(font).fontSize(size);
    const rw = doc.widthOfString(right) + 2;
    const h = Math.max(doc.heightOfString(left, { width: INNER - rw - 6, lineGap: 1 }), doc.currentLineHeight());
    if (draw) {
      doc.fillColor('#1a1c1a').text(left, M, y, { width: INNER - rw - 6, lineGap: 1 });
      doc.text(right, M, y, { width: INNER, align: 'right' });
    }
    y += h + gap;
  };
  const rule = (space = 6) => {
    y += space / 2;
    if (draw) doc.save().moveTo(M, y).lineTo(W - M, y).lineWidth(0.6).dash(2, { space: 2 }).strokeColor('#8a8f8a').stroke().undash().restore();
    y += space;
  };

  text(STORE.name, { font: 'x', size: 20, gap: 0 });
  text(`магазин техники\n${STORE.address}\n${STORE.phone}`, { size: 7.5, color: '#555', gap: 2 });
  rule(8);

  text(`ЗАКАЗ ${o.number}`, { font: 'x', size: 15, gap: 1 });
  text(`от ${fmtShort(new Date(o.created_at))}`, { size: 8.5, color: '#444', gap: 1 });
  text(`Статус: ${o.status}`, { size: 8.5, color: '#444' });
  rule();

  text('СРОКИ', { font: 'b', size: 7.5, color: '#666', gap: 2 });
  row('Перезвонить до', fmtDateTime(new Date(o.callback_by)), { font: 'b', size: 9 });
  row(o.delivery === 'courier' ? 'Доставить до' : 'Выдать до', fmtDateTime(new Date(o.ready_by)), { font: 'b', size: 9 });
  rule();

  text('КЛИЕНТ', { font: 'b', size: 7.5, color: '#666', gap: 2 });
  row('Имя', o.name);
  row('Телефон', o.phone);
  row('Получение', DELIVERY[o.delivery]);
  if (o.address) text(`Адрес: ${o.address}`);
  if (o.delivery_slot) text(`Время доставки: ${o.delivery_slot}`);
  row('Оплата', PAYMENT[o.payment]);
  if (o.comment) text(`Комментарий: ${o.comment}`, { color: '#444' });
  rule();

  text('ТОВАРЫ', { font: 'b', size: 7.5, color: '#666', gap: 2 });
  o.items.forEach((it, i) => {
    text(`${i + 1}. ${it.name}`, { size: 8.5, gap: 1 });
    row(`   ${it.qty} × ${money(it.price)}`, money(it.price * it.qty), { gap: 4 });
  });
  rule();

  row('Товары', money(o.subtotal));
  row('Доставка', o.delivery_fee ? money(o.delivery_fee) : 'бесплатно');
  row('ИТОГО', money(o.total), { font: 'x', size: 13, gap: 4 });
  rule();

  text('Оплата при получении. Чек сформирован автоматически сайтом магазина.', { size: 6.5, color: '#777', align: 'center', gap: 0 });
  return y + M;
}

function makePdf(order) {
  // 1) считаем высоту чека
  const probe = new PDFDocument({ size: [W, 2000], margin: 0, autoFirstPage: true });
  registerFonts(probe);
  const height = Math.ceil(layout(probe, order, false));
  probe.end();

  // 2) рисуем чек нужной высоты
  const file = path.join(ORDERS_DIR, `${order.number}_${fileStamp(new Date(order.created_at))}.pdf`);
  const doc = new PDFDocument({
    size: [W, height], margin: 0,
    info: { Title: `Заказ ${order.number}`, Author: 'Вольт', Subject: `Заказ ${order.number} от ${fmtShort(new Date(order.created_at))}` },
  });
  registerFonts(doc);
  const stream = fs.createWriteStream(file);
  doc.pipe(stream);
  layout(doc, order, true);
  doc.end();
  return new Promise((resolve, reject) => {
    stream.on('finish', () => resolve(file));
    stream.on('error', reject);
  });
}

// Журнал: одна строка на заказ, по порядку номеров. Открывается в Excel.
function appendJournal(order) {
  const cols = ['Номер', 'Дата и время', 'Перезвонить до', 'Выдать/доставить до', 'Статус', 'Клиент', 'Телефон',
    'Получение', 'Адрес', 'Оплата', 'Товары', 'Сумма, сом', 'Комментарий', 'Чек'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  if (!fs.existsSync(JOURNAL)) fs.writeFileSync(JOURNAL, '﻿' + cols.map(q).join(';') + '\r\n');
  const line = [
    order.number, fmtShort(new Date(order.created_at)), fmtShort(new Date(order.callback_by)), fmtShort(new Date(order.ready_by)),
    order.status, order.name, order.phone, DELIVERY[order.delivery], order.address || '', PAYMENT[order.payment],
    order.items.map((i) => `${i.name} × ${i.qty}`).join('; '), order.total, order.comment || '', path.basename(order.receipt || ''),
  ];
  fs.appendFileSync(JOURNAL, line.map(q).join(';') + '\r\n');
}

// Журнал в виде веб-страницы: orders/журнал.html (открывается двойным щелчком).
// Заказы по номерам, со сроками; просроченные сроки подсвечиваются.
function writeJournalHtml(orders) {
  const e = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rows = orders.map((o) => {
    const items = JSON.parse(o.items).map((i) => `${e(i.name)} × ${i.qty}`).join('<br>');
    return `<tr>
      <td class="num">${e(o.number)}</td>
      <td>${fmtShort(new Date(o.created_at))}</td>
      <td class="dl" data-t="${e(o.callback_by)}">${fmtShort(new Date(o.callback_by))}</td>
      <td class="dl" data-t="${e(o.ready_by)}">${fmtShort(new Date(o.ready_by))}</td>
      <td><b>${e(o.name)}</b><br><a href="tel:${e(o.phone.replace(/\s/g, ''))}">${e(o.phone)}</a></td>
      <td>${DELIVERY[o.delivery]}${o.address ? `<br><small>${e(o.address)}</small>` : ''}</td>
      <td>${PAYMENT[o.payment]}</td>
      <td>${items}${o.comment ? `<br><small>«${e(o.comment)}»</small>` : ''}</td>
      <td class="sum">${money(o.total)}</td>
      <td>${o.receipt ? `<a href="${e(path.basename(o.receipt))}">PDF</a>` : '—'}</td>
    </tr>`;
  }).join('');
  const html = `<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"><title>Журнал заказов — Вольт</title>
<meta http-equiv="refresh" content="60">
<style>
  body{font:15px/1.45 'Segoe UI',system-ui,sans-serif;margin:0;background:#eef1ec;color:#2a302b}
  .wrap{max-width:1300px;margin:0 auto;padding:28px 20px}
  h1{font-size:26px;margin:0 0 4px;font-weight:600} p{margin:0 0 18px;color:#6b746d}
  table{width:100%;border-collapse:collapse;background:#f8f9f6;border-radius:14px;overflow:hidden}
  th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #dfe4dd;vertical-align:top}
  th{font-size:13px;color:#6b746d;font-weight:600;background:#e3e8e1}
  .num{font-weight:700;white-space:nowrap} .sum{font-weight:700;white-space:nowrap}
  small{color:#6b746d} a{color:#3f7a5e}
  .late{color:#b5584a;font-weight:700} .soon{color:#9a6e1c;font-weight:700}
  .late::after{content:' просрочено';font-size:11px} .soon::after{content:' скоро';font-size:11px}
</style></head><body><div class="wrap">
<h1>Журнал заказов</h1>
<p>Всего заказов: ${orders.length}. Новые сверху, номера идут по порядку. Страница обновляется раз в минуту.</p>
<table><thead><tr><th>№</th><th>Создан</th><th>Перезвонить до</th><th>Выдать / доставить до</th><th>Клиент</th><th>Получение</th><th>Оплата</th><th>Товары</th><th>Сумма</th><th>Чек</th></tr></thead>
<tbody>${rows || '<tr><td colspan="10">Заказов пока нет</td></tr>'}</tbody></table></div>
<script>
  var now = Date.now();
  document.querySelectorAll('.dl').forEach(function (td) {
    var t = Date.parse(td.dataset.t);
    if (t < now) td.className += ' late'; else if (t - now < 3600000) td.className += ' soon';
  });
</script></body></html>`;
  fs.writeFileSync(path.join(ORDERS_DIR, 'журнал.html'), html);
}

module.exports = { makePdf, appendJournal, writeJournalHtml, ORDERS_DIR, money, DELIVERY, PAYMENT };
