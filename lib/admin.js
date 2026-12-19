// API админки: товары, заказы, покупатели, Excel.
// Все адреса начинаются с /api/admin и (кроме входа) требуют пароль.
const fs = require('node:fs');
const express = require('express');
const auth = require('./auth');
const photos = require('./photos');
const { db, customerCode, searchTextOfRow, exportCatalog } = require('../db');
const { buildWorkbook, writeExcelFile, STATUSES } = require('./report');
const { writeJournalHtml } = require('./receipt');

const BADGES = ['Хит', 'Скидка', 'Новинка'];

// Кириллица → латиница для адреса страницы товара
const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', ө: 'o', ү: 'u', ң: 'n' };
function slugify(text) {
  return String(text).toLowerCase().split('').map((ch) => TR[ch] ?? ch).join('')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'tovar';
}
function uniqueSlug(base, exceptId = 0) {
  let slug = base;
  for (let i = 2; db.prepare('SELECT 1 FROM products WHERE slug = ? AND id != ?').get(slug, exceptId); i++) slug = `${base}-${i}`;
  return slug;
}

class Invalid extends Error {
  constructor(errors) { super('Проверьте форму'); this.errors = errors; }
}

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const int = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));

// Проверяет и приводит в порядок данные товара из формы
function normalize(body, current = null) {
  const e = {};
  const out = {};
  out.name = str(body.name, 120);
  if (out.name.length < 2) e.name = 'Введите название';
  out.brand = str(body.brand, 40);
  if (!out.brand) e.brand = 'Укажите бренд';
  out.category = str(body.category, 40);
  if (!db.prepare('SELECT 1 FROM categories WHERE slug = ?').get(out.category)) e.category = 'Выберите категорию';

  out.price = int(body.price);
  if (!Number.isInteger(out.price) || out.price < 1 || out.price > 10_000_000) e.price = 'Цена от 1 до 10 000 000 сом';
  out.old_price = body.old_price === '' || body.old_price == null ? null : int(body.old_price);
  if (out.old_price !== null && (!Number.isInteger(out.old_price) || out.old_price <= out.price)) e.old_price = 'Старая цена должна быть больше новой';
  out.stock = int(body.stock);
  if (!Number.isInteger(out.stock) || out.stock < 0 || out.stock > 9999) e.stock = 'Количество от 0 до 9999';
  out.badge = BADGES.includes(body.badge) ? body.badge : null;
  out.warranty = int(body.warranty ?? 12);
  if (!Number.isInteger(out.warranty) || out.warranty < 0 || out.warranty > 60) e.warranty = 'Гарантия от 0 до 60 месяцев';

  out.short = str(body.short, 160);
  out.description = str(body.description, 3000);
  const specs = {};
  for (const [k, v] of Object.entries(body.specs && typeof body.specs === 'object' ? body.specs : {}).slice(0, 30)) {
    const key = str(k, 40); const val = str(v, 120);
    if (key && val) specs[key] = val;
  }
  out.specs = JSON.stringify(specs);
  const list = (v, n, max) => (Array.isArray(v) ? v : []).map((x) => str(x, max)).filter(Boolean).slice(0, n);
  out.in_box = JSON.stringify(list(body.in_box, 20, 60));
  out.highlights = JSON.stringify([...new Set(list(body.highlights, 3, 24))]);
  out.gaming = body.gaming ? 1 : 0;
  out.tags = str(body.tags, 300);

  out.photo_alt = str(body.photo_alt, 200) || null;
  out.photo_author = str(body.photo_author, 100) || null;
  out.photo_focus = /^\d{1,3}% \d{1,3}%$/.test(body.photo_focus || '') && body.photo_focus !== '50% 50%' ? body.photo_focus : null;

  const rating = Number(body.rating ?? current?.rating ?? 0);
  out.rating = Number.isFinite(rating) ? Math.min(Math.max(Math.round(rating * 10) / 10, 0), 5) : 0;
  const reviews = int(body.reviews ?? current?.reviews ?? 0);
  out.reviews = Number.isInteger(reviews) && reviews >= 0 ? reviews : 0;
  const pop = int(body.popularity ?? current?.popularity ?? 50);
  out.popularity = Number.isInteger(pop) ? Math.min(Math.max(pop, 0), 100) : 50;

  const wanted = str(body.slug, 80).toLowerCase();
  if (wanted && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(wanted)) e.slug = 'Только латиница, цифры и дефис';
  out.slug = wanted || slugify(`${out.brand} ${out.name}`);
  if (Object.keys(e).length) throw new Invalid(e);
  return out;
}

module.exports = function adminRouter({ toProduct }) {
  const r = express.Router();
  r.use(express.json({ limit: '12mb' }));

  r.post('/login', auth.login);
  r.post('/logout', auth.logout);
  r.get('/me', (req, res) => res.json({ admin: auth.isAdmin(req), enabled: auth.enabled }));

  r.use(auth.requireAdmin);

  // ── Справочники для формы товара ──
  r.get('/meta', (req, res) => {
    const rows = db.prepare('SELECT category, brand, highlights, specs, in_box FROM products').all();
    const brands = new Set(); const highlights = new Map(); const specKeys = {}; const inBox = new Set();
    for (const row of rows) {
      brands.add(row.brand);
      for (const h of JSON.parse(row.highlights)) highlights.set(h, (highlights.get(h) || 0) + 1);
      specKeys[row.category] ??= new Map();
      for (const k of Object.keys(JSON.parse(row.specs))) specKeys[row.category].set(k, (specKeys[row.category].get(k) || 0) + 1);
      for (const x of JSON.parse(row.in_box)) inBox.add(x);
    }
    const top = (m) => [...m].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    res.json({
      categories: db.prepare('SELECT slug, name FROM categories ORDER BY sort').all(),
      brands: [...brands].sort(),
      highlights: top(highlights),
      specKeys: Object.fromEntries(Object.entries(specKeys).map(([c, m]) => [c, top(m)])),
      inBox: [...inBox].sort(),
      statuses: STATUSES,
      badges: BADGES,
    });
  });

  // ── Товары ──
  const adminProduct = (row) => ({ ...toProduct(row), tags: row.tags || '', photo: row.photo, deleted_at: row.deleted_at, updated_at: row.updated_at });

  r.get('/products', (req, res) => {
    const rows = db.prepare('SELECT * FROM products ORDER BY deleted_at IS NOT NULL, category, popularity DESC, id DESC').all();
    res.json(rows.map(adminProduct));
  });

  function saveProduct(req, res, current) {
    let data;
    try { data = normalize(req.body || {}, current); } catch (err) {
      if (err instanceof Invalid) return res.status(400).json({ error: err.message, errors: err.errors });
      throw err;
    }
    data.slug = uniqueSlug(data.slug, current?.id || 0);
    const now = new Date().toISOString();
    data.updated_at = now;

    try {
      if (current && current.slug !== data.slug) photos.renameImages(current.slug, data.slug);
      if (req.body.image) {
        photos.saveUpload(data.slug, req.body.image);
        data.photo = '';                    // своё фото вместо фото с Wikimedia
      } else if (req.body.remove_image) {
        photos.removeImages(data.slug);
        data.photo = '';
      }
    } catch (err) {
      return res.status(400).json({ error: err.message, errors: { image: err.message } });
    }

    let id;
    if (current) {
      const cols = Object.keys(data);
      db.prepare(`UPDATE products SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => data[c]), current.id);
      id = current.id;
    } else {
      data.photo ??= '';
      data.created_at = now.slice(0, 10);
      data.search_text = '';
      const cols = Object.keys(data);
      id = Number(db.prepare(`INSERT INTO products (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
        .run(...cols.map((c) => data[c])).lastInsertRowid);
    }
    const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    db.prepare('UPDATE products SET search_text = ? WHERE id = ?').run(searchTextOfRow(row), id);
    exportCatalog();
    res.status(current ? 200 : 201).json(adminProduct(db.prepare('SELECT * FROM products WHERE id = ?').get(id)));
  }

  const findProduct = (req, res) => {
    const row = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id));
    if (!row) res.status(404).json({ error: 'Товар не найден' });
    return row;
  };

  r.post('/products', (req, res) => saveProduct(req, res, null));
  r.put('/products/:id', (req, res) => { const row = findProduct(req, res); if (row) saveProduct(req, res, row); });

  // Soft delete: скрыть с сайта (можно вернуть)
  r.post('/products/:id/hide', (req, res) => {
    const row = findProduct(req, res); if (!row) return;
    db.prepare('UPDATE products SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
    exportCatalog();
    res.json({ ok: true });
  });
  r.post('/products/:id/restore', (req, res) => {
    const row = findProduct(req, res); if (!row) return;
    db.prepare('UPDATE products SET deleted_at = NULL WHERE id = ?').run(row.id);
    exportCatalog();
    res.json({ ok: true });
  });
  // Hard delete: только для уже скрытого товара
  r.delete('/products/:id', (req, res) => {
    const row = findProduct(req, res); if (!row) return;
    if (!row.deleted_at) return res.status(409).json({ error: 'Сначала скройте товар, потом его можно удалить навсегда' });
    db.prepare('DELETE FROM products WHERE id = ?').run(row.id);
    db.prepare('INSERT INTO hard_deletes (kind, ref, deleted_at) VALUES (?, ?, ?)').run('product', row.name, new Date().toISOString());
    photos.removeImages(row.slug);
    exportCatalog();
    res.json({ ok: true });
  });

  // Быстрая правка остатка прямо в списке
  r.patch('/products/:id/stock', (req, res) => {
    const row = findProduct(req, res); if (!row) return;
    const stock = int(req.body?.stock);
    if (!Number.isInteger(stock) || stock < 0 || stock > 9999) return res.status(400).json({ error: 'Количество от 0 до 9999' });
    db.prepare('UPDATE products SET stock = ?, updated_at = ? WHERE id = ?').run(stock, new Date().toISOString(), row.id);
    exportCatalog();
    res.json({ ok: true, stock });
  });

  // ── Заказы ──
  const orderOut = (o) => ({
    ...o,
    items: JSON.parse(o.items),
    customer_code: customerCode(o.customer_id),
    has_receipt: Boolean(o.receipt && fs.existsSync(o.receipt)),
    receipt: undefined,
    slot: o.delivery_slot || null,
  });

  function afterOrdersChange() {
    writeExcelFile(db);
    try { writeJournalHtml(db.prepare('SELECT * FROM orders WHERE deleted_at IS NULL ORDER BY id DESC').all()); } catch { /* не важно */ }
  }

  r.get('/orders', (req, res) => {
    const trash = req.query.view === 'trash';
    const rows = db.prepare(`
      SELECT o.*, c.full_name AS customer_name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
      WHERE o.deleted_at IS ${trash ? 'NOT ' : ''}NULL ORDER BY o.id DESC`).all();
    const counts = db.prepare(`SELECT
      SUM(deleted_at IS NULL) AS active, SUM(deleted_at IS NOT NULL) AS trash FROM orders`).get();
    const byStatus = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM orders WHERE deleted_at IS NULL GROUP BY status').all().map((x) => [x.status, x.n]));
    res.json({ items: rows.map(orderOut), counts: { active: counts.active || 0, trash: counts.trash || 0, byStatus } });
  });

  const findOrder = (req, res) => {
    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id));
    if (!row) res.status(404).json({ error: 'Заказ не найден' });
    return row;
  };

  // ── Остатки и заказы ──
  // Заказ «держит» товар со склада, пока он не отменён и не удалён.
  // Отменили или удалили — товар возвращается на склад; вернули обратно — снова списывается.
  const holdsStock = (o) => !o.deleted_at && o.status !== 'Отменён';
  function moveStock(o, sign) {
    const items = JSON.parse(o.items || '[]');
    if (sign < 0) {
      for (const it of items) {
        const p = db.prepare('SELECT name, stock FROM products WHERE id = ?').get(it.id);
        if (p && p.stock < it.qty) return `«${p.name}»: на складе только ${p.stock} шт., а в заказе ${it.qty}`;
      }
    }
    const upd = db.prepare('UPDATE products SET stock = MAX(0, stock + ?), updated_at = ? WHERE id = ?');
    const at = new Date().toISOString();
    for (const it of items) upd.run(sign * it.qty, at, it.id);
    exportCatalog();
    return null;
  }

  r.patch('/orders/:id', (req, res) => {
    const o = findOrder(req, res); if (!o) return;
    const status = req.body?.status;
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Неизвестный статус' });
    const before = holdsStock(o);
    const after = holdsStock({ ...o, status });
    if (before !== after) {
      const err = moveStock(o, after ? -1 : 1);
      if (err) return res.status(409).json({ error: err });
    }
    db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(status, new Date().toISOString(), o.id);
    afterOrdersChange();
    res.json({ ok: true, status, stockReturned: before && !after });
  });
  // Soft delete: в корзину
  r.post('/orders/:id/delete', (req, res) => {
    const o = findOrder(req, res); if (!o) return;
    if (holdsStock(o)) moveStock(o, 1);
    db.prepare('UPDATE orders SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), o.id);
    afterOrdersChange();
    res.json({ ok: true });
  });
  r.post('/orders/:id/restore', (req, res) => {
    const o = findOrder(req, res); if (!o) return;
    if (o.deleted_at && holdsStock({ ...o, deleted_at: null })) {
      const err = moveStock(o, -1);
      if (err) return res.status(409).json({ error: `Не получилось вернуть заказ: ${err}` });
    }
    db.prepare('UPDATE orders SET deleted_at = NULL WHERE id = ?').run(o.id);
    afterOrdersChange();
    res.json({ ok: true });
  });
  // Hard delete: только из корзины, вместе с PDF-чеком
  r.delete('/orders/:id', (req, res) => {
    const o = findOrder(req, res); if (!o) return;
    if (!o.deleted_at) return res.status(409).json({ error: 'Сначала переместите заказ в корзину' });
    db.prepare('DELETE FROM orders WHERE id = ?').run(o.id);
    db.prepare('INSERT INTO hard_deletes (kind, ref, deleted_at) VALUES (?, ?, ?)').run('order', o.number, new Date().toISOString());
    if (o.receipt) fs.rmSync(o.receipt, { force: true });
    afterOrdersChange();
    res.json({ ok: true });
  });
  r.get('/orders/:id/receipt', (req, res) => {
    const o = findOrder(req, res); if (!o) return;
    if (!o.receipt || !fs.existsSync(o.receipt)) return res.status(404).json({ error: 'Чек не найден' });
    res.type('application/pdf').sendFile(o.receipt);
  });

  // ── Покупатели ──
  r.get('/customers', (req, res) => {
    const rows = db.prepare(`
      SELECT c.*, COUNT(o.id) AS orders, COALESCE(SUM(o.total), 0) AS spent, MAX(o.created_at) AS last_order
      FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.deleted_at IS NULL AND o.status != 'Отменён'
      GROUP BY c.id ORDER BY last_order DESC NULLS LAST, c.id DESC`).all();
    res.json(rows.map((c) => ({ ...c, code: customerCode(c.id) })));
  });

  // ── Excel ──
  r.get('/orders.xlsx', async (req, res) => {
    const wb = await buildWorkbook(db);
    const stamp = new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="volt-orders-${stamp}.xlsx"; filename*=UTF-8''${encodeURIComponent(`Вольт заказы ${stamp}.xlsx`)}`);
    await wb.xlsx.write(res);
    res.end();
  });

  return r;
};
