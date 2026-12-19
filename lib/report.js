// Собирает Excel-файл «Заказы.xlsx» в папке проекта (рядом с start-volt.bat).
// Этот модуль только пишет файл; сам файл открывается в Excel.
// Листы:
//   «Заказы»   — один заказ в строке: Customer ID, Full name, товары, сумма, статус, сроки, Soft delete
//   «Товары в заказах» — одна позиция в строке: заказ, Customer ID, Full name, Product ID, товар, цена, кол-во
//   «Клиенты»  — Customer ID, Full name, телефон, сколько заказов и на какую сумму
//   «Hard delete» — журнал удалений навсегда (только номер и время)
//   «Справка»  — что значат Soft delete и Hard delete
// Заказы после Hard delete в файл не попадают совсем.
const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { customerCode } = require('../db');
const { DELIVERY, PAYMENT, ORDERS_DIR } = require('./receipt');

const STATUSES = ['Новый', 'Подтверждён', 'Готов к выдаче', 'Доставляется', 'Выполнен', 'Отменён'];
// Файл лежит в корне проекта, чтобы его было сразу видно. На Vercel писать можно только в /tmp.
const FILE = process.env.VERCEL ? path.join(ORDERS_DIR, 'Заказы.xlsx') : path.join(__dirname, '..', 'Заказы.xlsx');

const GREEN = 'FF2F5D4A';
const MONEY = '#,##0 "сом"';
const DATE = 'dd.mm.yyyy hh:mm';

// Excel не знает часовых поясов: записываем время сразу по Бишкеку (UTC+6)
const bishkek = (iso) => (iso ? new Date(new Date(iso).getTime() + 6 * 3600 * 1000) : null);

function styleHeader(ws) {
  const row = ws.getRow(1);
  row.height = 22;
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
    c.alignment = { vertical: 'middle', wrapText: true };
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
}

function markDeleted(row) {
  row.eachCell((c) => {
    c.font = { ...(c.font || {}), color: { argb: 'FF9A9A9A' }, strike: true };
  });
  // колонку Soft delete оставляем читаемой
  const last = row.getCell(row.cellCount);
  last.font = { color: { argb: 'FFB3261E' }, bold: true };
}

async function buildWorkbook(db) {
  const orders = db.prepare(`
    SELECT o.*, c.full_name AS customer_name
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
    ORDER BY o.id DESC`).all();
  for (const o of orders) o.items = JSON.parse(o.items);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Вольт';
  wb.created = new Date();

  // ── Заказы ──
  const ws = wb.addWorksheet('Заказы');
  ws.columns = [
    { header: '№ заказа', key: 'number', width: 11 },
    { header: 'Дата', key: 'created', width: 17, style: { numFmt: DATE } },
    { header: 'Customer ID', key: 'cid', width: 12 },
    { header: 'Full name', key: 'name', width: 24 },
    { header: 'Телефон', key: 'phone', width: 18 },
    { header: 'Товары (Product)', key: 'products', width: 44 },
    { header: 'Шт.', key: 'qty', width: 6 },
    { header: 'Сумма', key: 'total', width: 13, style: { numFmt: MONEY } },
    { header: 'Получение', key: 'delivery', width: 22 },
    { header: 'Адрес', key: 'address', width: 22 },
    { header: 'Оплата', key: 'payment', width: 13 },
    { header: 'Статус', key: 'status', width: 15 },
    { header: 'Перезвонить до', key: 'callback', width: 17, style: { numFmt: DATE } },
    { header: 'Выдать до', key: 'ready', width: 17, style: { numFmt: DATE } },
    { header: 'Комментарий', key: 'comment', width: 24 },
    { header: 'Soft delete', key: 'deleted', width: 22 },
  ];
  for (const o of orders) {
    const row = ws.addRow({
      number: o.number,
      created: bishkek(o.created_at),
      cid: customerCode(o.customer_id),
      name: o.customer_name || o.name,
      phone: o.phone,
      products: o.items.map((i) => `${i.name} × ${i.qty}`).join('\n'),
      qty: o.items.reduce((s, i) => s + i.qty, 0),
      total: o.total,
      delivery: (DELIVERY[o.delivery] || o.delivery) + (o.delivery_slot ? `, ${o.delivery_slot}` : ''),
      address: o.address || '',
      payment: PAYMENT[o.payment] || o.payment,
      status: o.status,
      callback: bishkek(o.callback_by),
      ready: bishkek(o.ready_by),
      comment: o.comment || '',
      deleted: o.deleted_at ? `Да, ${bishkek(o.deleted_at).toISOString().slice(0, 16).replace('T', ' ')}` : 'Нет',
    });
    row.alignment = { vertical: 'top', wrapText: true };
    row.getCell('status').dataValidation = {
      type: 'list', allowBlank: false, formulae: [`"${STATUSES.join(',')}"`],
    };
    if (o.deleted_at) markDeleted(row);
  }
  styleHeader(ws);

  // ── Товары в заказах ──
  const wl = wb.addWorksheet('Товары в заказах');
  wl.columns = [
    { header: '№ заказа', key: 'number', width: 11 },
    { header: 'Дата', key: 'created', width: 17, style: { numFmt: DATE } },
    { header: 'Customer ID', key: 'cid', width: 12 },
    { header: 'Full name', key: 'name', width: 24 },
    { header: 'Product ID', key: 'pid', width: 11 },
    { header: 'Product', key: 'product', width: 40 },
    { header: 'Цена', key: 'price', width: 12, style: { numFmt: MONEY } },
    { header: 'Шт.', key: 'qty', width: 6 },
    { header: 'Сумма', key: 'sum', width: 13, style: { numFmt: MONEY } },
    { header: 'Статус', key: 'status', width: 15 },
    { header: 'Soft delete', key: 'deleted', width: 12 },
  ];
  for (const o of orders) {
    for (const i of o.items) {
      const row = wl.addRow({
        number: o.number, created: bishkek(o.created_at), cid: customerCode(o.customer_id),
        name: o.customer_name || o.name, pid: i.id, product: i.name, price: i.price, qty: i.qty,
        sum: i.price * i.qty, status: o.status, deleted: o.deleted_at ? 'Да' : 'Нет',
      });
      if (o.deleted_at) markDeleted(row);
    }
  }
  styleHeader(wl);

  // ── Клиенты ──
  const wc = wb.addWorksheet('Клиенты');
  wc.columns = [
    { header: 'Customer ID', key: 'cid', width: 12 },
    { header: 'Full name', key: 'name', width: 26 },
    { header: 'Телефон', key: 'phone', width: 18 },
    { header: 'Заказов', key: 'count', width: 9 },
    { header: 'На сумму', key: 'sum', width: 14, style: { numFmt: MONEY } },
    { header: 'Первый заказ', key: 'first', width: 17, style: { numFmt: DATE } },
    { header: 'Последний заказ', key: 'last', width: 17, style: { numFmt: DATE } },
  ];
  const customers = db.prepare(`
    SELECT c.id, c.full_name, c.phone,
      COUNT(o.id) AS count, COALESCE(SUM(o.total), 0) AS sum, MIN(o.created_at) AS first, MAX(o.created_at) AS last
    FROM customers c
    LEFT JOIN orders o ON o.customer_id = c.id AND o.deleted_at IS NULL AND o.status != 'Отменён'
    GROUP BY c.id ORDER BY c.id`).all();
  for (const c of customers) {
    wc.addRow({ cid: customerCode(c.id), name: c.full_name, phone: c.phone, count: c.count, sum: c.sum,
      first: bishkek(c.first), last: bishkek(c.last) });
  }
  styleHeader(wc);

  // ── Hard delete ──
  const wd = wb.addWorksheet('Hard delete');
  wd.columns = [
    { header: 'Что удалено', key: 'kind', width: 14 },
    { header: '№ заказа / товар', key: 'ref', width: 40 },
    { header: 'Когда', key: 'at', width: 17, style: { numFmt: DATE } },
  ];
  for (const d of db.prepare('SELECT * FROM hard_deletes ORDER BY id DESC').all()) {
    wd.addRow({ kind: d.kind === 'order' ? 'Заказ' : 'Товар', ref: d.ref, at: bishkek(d.deleted_at) });
  }
  styleHeader(wd);

  // ── Справка ──
  const wh = wb.addWorksheet('Справка');
  wh.columns = [{ width: 22 }, { width: 80 }];
  const help = [
    ['Магазин «Вольт»', `Учёт заказов. Файл обновлён: ${bishkek(new Date().toISOString()).toISOString().slice(0, 16).replace('T', ' ')}`],
    ['', ''],
    ['Soft delete', 'Заказ удалён в панели (раздел «Удалённые»), но не стёрт. В файле он остаётся серым и зачёркнутым, в колонке «Soft delete» написано «Да» и время. Его можно вернуть в админке.'],
    ['Hard delete', 'Заказ удалён навсегда из раздела «Удалённые». Его данных в файле больше нет, восстановить нельзя. На листе «Hard delete» остаются только номер и время удаления.'],
    ['Customer ID', 'Номер покупателя. Один телефон = один покупатель, поэтому все его заказы имеют один и тот же ID.'],
    ['Статус', 'Меняется в админке. В Excel можно выбрать из списка, но правка в файле на сайт не влияет.'],
    ['Фильтры', 'В строке заголовков есть стрелки: например, отфильтруйте Soft delete = «Нет», чтобы видеть только действующие заказы.'],
  ];
  for (const [a, b] of help) {
    const r = wh.addRow([a, b]);
    r.getCell(1).font = { bold: true };
    r.alignment = { vertical: 'top', wrapText: true };
  }
  wh.getRow(1).font = { bold: true, size: 13 };
  return wb;
}

// Пересобирает Заказы.xlsx. Если файл открыт в Excel, Windows не даст его перезаписать:
// тогда просто напишем об этом в консоли, а свежую версию всегда можно скачать из админки.
let pending = null;
// Файл всегда пересобирается целиком из базы, поэтому в нём есть все заказы.
// Если файл открыт в Excel, Windows не даёт его перезаписать: тогда пробуем снова каждые 15 секунд,
// пока не получится (закройте Excel — и файл сам обновится).
let retryTimer = null;
let warned = false;
function writeExcelFile(db) {
  if (process.env.VERCEL) return Promise.resolve();
  clearTimeout(retryTimer);
  pending = (pending || Promise.resolve()).then(async () => {
    try {
      const wb = await buildWorkbook(db);
      await wb.xlsx.writeFile(FILE);
      if (warned) console.log(`✓ ${path.basename(FILE)} обновлён`);
      warned = false;
    } catch (err) {
      if (!warned) console.warn(`! Не удалось обновить ${path.basename(FILE)} (возможно, файл открыт в Excel: закройте его). Пробую снова каждые 15 секунд. ${err.code || err.message}`);
      warned = true;
      retryTimer = setTimeout(() => writeExcelFile(db), 15000);
      retryTimer.unref?.();
    }
  });
  return pending;
}

module.exports = { buildWorkbook, writeExcelFile, STATUSES, EXCEL_FILE: FILE };
