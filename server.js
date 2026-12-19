// Сервер магазина «Вольт»: Express + SQLite.
// Отдаёт страницы из папки public и данные о товарах через API.
const path = require('node:path');
const express = require('express');
const { db, seed, syncFromCatalog, syncHighlights, upsertCustomer, exportCatalog } = require('./db');
const photos = require('./lib/photos');
const { computeDeadlines } = require('./lib/deadlines');
const { makePdf, appendJournal, writeJournalHtml, ORDERS_DIR } = require('./lib/receipt');
const { notifyNewOrder } = require('./lib/notify');
const { writeExcelFile } = require('./lib/report');
const adminRouter = require('./lib/admin');
const { handleAssistant, assistantEnabled } = require('./lib/assistant');

if (seed()) console.log('✓ База была пустой — заполнили товарами');
{
  const sync = syncFromCatalog();
  if (sync.hidden) console.log(`✓ Спрятали удалённые в каталоге товары: ${sync.hidden}`);
  for (const slug of sync.photos) photos.removeImages(slug); // новое фото скачается ниже
  if (sync.photos.length) console.log(`✓ Обновили фото: ${sync.photos.join(', ')}`);
}
syncHighlights();

const PORT = process.env.PORT || 3000;
const CONFIG = {
  currency: 'сом',
  courierPrice: 200,        // доставка курьером по Бишкеку
  freeDeliveryFrom: 5000,   // бесплатная доставка от этой суммы
  installmentMonths: [3, 6, 12],
  orderCutoffHour: 18,      // заказ до 18:00 — доставим завтра
};

const app = express();
app.set('trust proxy', 1); // Render и Vercel стоят за прокси: так работают https-куки и адрес посетителя
app.use(express.static(path.join(__dirname, 'public')));
// библиотека карт MapLibre (карта на странице «О нас») — отдаём из node_modules, без чужих CDN
app.use('/vendor/maplibre', express.static(path.join(__dirname, 'node_modules', 'maplibre-gl', 'dist'), { maxAge: '30d' }));

// Превращает строку из базы в объект для фронтенда
function toProduct(row) {
  if (!row) return null;
  const { search_text, photo, tags, deleted_at, updated_at, ...rest } = row;
  const image = photos.publicImage(row.slug);
  return {
    ...rest,
    image: updated_at && image.startsWith('/img/') ? `${image}?v=${Date.parse(updated_at)}` : image,
    photo_page: photos.pageUrl(photo),
    specs: JSON.parse(row.specs),
    in_box: JSON.parse(row.in_box),
    highlights: JSON.parse(row.highlights || '[]'),
    gaming: !!row.gaming,
  };
}

// Админка (свой лимит на размер запроса: в нём бывают фото)
app.use('/api/admin', adminRouter({ toProduct }));
app.use(express.json({ limit: '50kb' }));

const SORTS = {
  popular: 'popularity DESC',
  'price-asc': 'price ASC',
  'price-desc': 'price DESC',
  new: 'created_at DESC',
  rating: 'rating DESC, reviews DESC',
  discount: 'CASE WHEN old_price IS NULL THEN 0 ELSE (old_price - price) * 1.0 / old_price END DESC',
};

// ── Фото товара: из кэша, а если его нет — скачиваем с Wikimedia Commons ──
app.get('/photo/:slug', async (req, res) => {
  const row = db.prepare('SELECT slug, name, photo FROM products WHERE slug = ?').get(req.params.slug);
  if (!row) return res.status(404).end();
  try {
    const file = photos.findCached(row.slug) || await photos.download(row.slug, row.photo);
    res.set('Cache-Control', 'public, max-age=604800');
    res.sendFile(file);
  } catch {
    res.type('image/svg+xml').set('Cache-Control', 'no-store').send(photos.placeholder(row.name));
  }
});

// ── Авторы фотографий (для страницы «О магазине») ─────────
app.get('/api/photo-credits', (req, res) => {
  const rows = db.prepare('SELECT slug, name, photo, photo_author FROM live_products WHERE photo != \'\' ORDER BY category, popularity DESC').all();
  res.json(rows.map((r) => ({ name: r.name, author: r.photo_author, page: photos.pageUrl(r.photo) })));
});

// ── Настройки магазина (доставка, рассрочка) ──────────────
app.get('/api/config', (req, res) => res.json({ ...CONFIG, assistant: assistantEnabled() }));

// ── Вольтик: ИИ-помощник (Gemini) ─────────────────────────
app.post('/api/assistant', handleAssistant);

// ── Категории с количеством товаров ───────────────────────
app.get('/api/categories', (req, res) => {
  const rows = db.prepare(`
    SELECT c.slug, c.name, COUNT(p.id) AS count, MIN(p.price) AS min_price
    FROM categories c LEFT JOIN live_products p ON p.category = c.slug
    GROUP BY c.slug ORDER BY c.sort`).all();
  res.json(rows);
});

// ── Бренды (можно для конкретной категории) ───────────────
app.get('/api/brands', (req, res) => {
  const { category } = req.query;
  const rows = category
    ? db.prepare('SELECT brand, COUNT(*) AS count FROM live_products WHERE category = ? GROUP BY brand ORDER BY brand').all(category)
    : db.prepare('SELECT brand, COUNT(*) AS count FROM live_products GROUP BY brand ORDER BY brand').all();
  res.json(rows);
});

// ── Быстрые фильтры по фишкам (как «Игровые», «IP68» над каталогом) ──
// Показываем только те фишки, которые есть у части товаров категории:
// фишка у всех или у одного товара ничего не отфильтрует.
app.get('/api/features', (req, res) => {
  const { category } = req.query;
  const rows = category
    ? db.prepare('SELECT highlights, gaming FROM live_products WHERE category = ?').all(String(category))
    : db.prepare('SELECT highlights, gaming FROM live_products').all();
  const counts = new Map();
  let gaming = 0;
  for (const r of rows) {
    for (const h of JSON.parse(r.highlights)) counts.set(h, (counts.get(h) || 0) + 1);
    if (r.gaming) gaming++;
  }
  const list = [...counts].filter(([, n]) => n >= 2 && n < rows.length)
    .sort((a, b) => b[1] - a[1]).slice(0, 7)
    .map(([label, count]) => ({ key: label, label, count }));
  if (gaming && gaming < rows.length) list.unshift({ key: 'gaming', label: 'Игровые', count: gaming });
  res.json(list);
});

// ── Список товаров с фильтрами, поиском и сортировкой ─────
// /api/products?category=audio&brand=Apple,Sony&min=1000&max=50000&inStock=1&search=шум&sort=price-asc
app.get('/api/products', (req, res) => {
  const { category, search, brand, min, max, inStock, sort, hit, sale, ids, limit, feature } = req.query;
  const where = [];
  const params = [];

  if (category) { where.push('category = ?'); params.push(String(category)); }
  if (search) {
    // каждое слово запроса должно найтись (поиск без учёта регистра, и по-русски тоже)
    const words = String(search).toLowerCase().trim().split(/\s+/).filter(Boolean).slice(0, 6);
    for (const w of words) { where.push('search_text LIKE ?'); params.push(`%${w}%`); }
  }
  if (brand) {
    const list = String(brand).split(',').filter(Boolean);
    if (list.length) { where.push(`brand IN (${list.map(() => '?').join(',')})`); params.push(...list); }
  }
  if (min && !isNaN(min)) { where.push('price >= ?'); params.push(Number(min)); }
  if (max && !isNaN(max)) { where.push('price <= ?'); params.push(Number(max)); }
  if (inStock === '1') where.push('stock > 0');
  if (feature === 'gaming') where.push('gaming = 1');
  else if (feature) { where.push('highlights LIKE ?'); params.push(`%${JSON.stringify(String(feature))}%`); }
  if (hit === '1') where.push("badge = 'Хит'");
  if (sale === '1') where.push('old_price IS NOT NULL');
  if (ids) {
    const list = String(ids).split(',').map(Number).filter(Number.isInteger).slice(0, 50);
    if (!list.length) return res.json({ items: [], total: 0 });
    where.push(`id IN (${list.map(() => '?').join(',')})`);
    params.push(...list);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const orderSql = SORTS[sort] || SORTS.popular;
  const lim = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 100);

  const total = db.prepare(`SELECT COUNT(*) AS n FROM live_products ${whereSql}`).get(...params).n;
  const items = db.prepare(`SELECT * FROM live_products ${whereSql} ORDER BY ${orderSql} LIMIT ${lim}`)
    .all(...params).map(toProduct);
  res.json({ items, total });
});

// ── Один товар + похожие ──────────────────────────────────
app.get('/api/products/:idOrSlug', (req, res) => {
  const key = req.params.idOrSlug;
  const row = /^\d+$/.test(key)
    ? db.prepare('SELECT * FROM live_products WHERE id = ?').get(Number(key))
    : db.prepare('SELECT * FROM live_products WHERE slug = ?').get(key);
  if (!row) return res.status(404).json({ error: 'Товар не найден' });

  const related = db.prepare('SELECT * FROM live_products WHERE category = ? AND id != ? ORDER BY popularity DESC LIMIT 4')
    .all(row.category, row.id).map(toProduct);
  const category = db.prepare('SELECT slug, name FROM categories WHERE slug = ?').get(row.category);
  res.json({ product: toProduct(row), category, related });
});

// ── Оформление заказа ─────────────────────────────────────
app.post('/api/orders', async (req, res) => {
  const { name, phone, delivery, address, payment, comment, items, slot } = req.body || {};
  const SLOTS = ['10:00–14:00', '14:00–18:00', '18:00–20:00'];
  const errors = {};
  const cleanName = String(name || '').trim();
  const digits = String(phone || '').replace(/\D/g, '');

  if (cleanName.length < 2 || cleanName.length > 60) errors.name = 'Укажите имя';
  if (digits.length < 9 || digits.length > 12) errors.phone = 'Проверьте номер телефона';
  if (!['pickup', 'courier'].includes(delivery)) errors.delivery = 'Выберите способ получения';
  if (delivery === 'courier' && String(address || '').trim().length < 5) errors.address = 'Укажите адрес доставки';
  if (delivery === 'courier' && slot && !SLOTS.includes(slot)) errors.slot = 'Выберите время доставки';
  if (!['cash', 'card', 'installment'].includes(payment)) errors.payment = 'Выберите способ оплаты';
  if (!Array.isArray(items) || !items.length || items.length > 30) errors.items = 'Корзина пуста';
  if (Object.keys(errors).length) return res.status(400).json({ error: 'Проверьте форму', errors });

  // Цены и наличие всегда берём из базы, а не из браузера
  const getProduct = db.prepare('SELECT id, name, price, stock FROM live_products WHERE id = ?');
  const lines = [];
  for (const it of items) {
    const qty = parseInt(it.qty, 10);
    const p = getProduct.get(Number(it.id));
    if (!p || !(qty >= 1 && qty <= 10)) return res.status(400).json({ error: 'В корзине есть неизвестный товар' });
    if (p.stock < qty) return res.status(409).json({ error: `«${p.name}»: в наличии только ${p.stock} шт.` });
    lines.push({ id: p.id, name: p.name, price: p.price, qty });
  }

  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const deliveryFee = delivery === 'courier' && subtotal < CONFIG.freeDeliveryFrom ? CONFIG.courierPrice : 0;
  const total = subtotal + deliveryFee;

  const now = new Date();
  const { callbackBy, readyBy } = computeDeadlines(now, delivery);

  let order;
  db.exec('BEGIN');
  try {
    const result = db.prepare(`
      INSERT INTO orders (created_at, callback_by, ready_by, name, phone, delivery, address, payment, comment,
        items, subtotal, delivery_fee, total, customer_id, delivery_slot)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      now.toISOString(), callbackBy.toISOString(), readyBy.toISOString(),
      cleanName, formatPhone(digits), delivery, delivery === 'courier' ? String(address).trim() : null,
      payment, String(comment || '').trim().slice(0, 500) || null, JSON.stringify(lines), subtotal, deliveryFee, total,
      upsertCustomer(cleanName, formatPhone(digits), now.toISOString()),
      delivery === 'courier' ? (slot || SLOTS[0]) : null);
    const id = Number(result.lastInsertRowid);
    const number = `V-${1000 + id}`;
    db.prepare('UPDATE orders SET number = ? WHERE id = ?').run(number, id);
    const dec = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
    for (const l of lines) dec.run(l.qty, l.id);
    db.exec('COMMIT');
    order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    order.items = JSON.parse(order.items);
  } catch (err) {
    db.exec('ROLLBACK');
    console.error(err);
    return res.status(500).json({ error: 'Не удалось сохранить заказ, попробуйте ещё раз' });
  }

  res.status(201).json({
    id: order.id, number: order.number, subtotal, deliveryFee, total,
    callbackBy: order.callback_by, readyBy: order.ready_by, slot: order.delivery_slot || null,
  });

  // После ответа покупателю: сначала Excel (он не должен зависеть от чека), потом PDF-чек, журнал и уведомление.
  // Каждый шаг отдельно: если что-то одно сломается, остальное всё равно выполнится.
  writeExcelFile(db);
  try {
    order.receipt = await makePdf(order);
    db.prepare('UPDATE orders SET receipt = ? WHERE id = ?').run(order.receipt, order.id);
  } catch (err) {
    console.error('Заказ сохранён, но PDF-чек не создан:', err.message);
  }
  try {
    appendJournal(order);
    writeJournalHtml(db.prepare('SELECT * FROM orders WHERE deleted_at IS NULL ORDER BY id DESC').all());
  } catch (err) {
    console.error('Заказ сохранён, но журнал не обновлён:', err.message);
  }
  try { notifyNewOrder(order); } catch { /* уведомление не обязательно */ }
});

function formatPhone(d) {
  return d.length === 12 ? `+${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}` : `+${d}`;
}

// Неизвестный адрес API
app.use('/api', (req, res) => res.status(404).json({ error: 'Нет такого API' }));

// Любая другая неизвестная страница — красивая 404
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, 'public', '404.html'), (err) => {
  if (err && !res.headersSent) res.redirect('/404.html');
}));

// На Vercel сервер запускает сама платформа, ей нужен только объект app
module.exports = app;

if (!process.env.VERCEL) app.listen(PORT, () => {
  console.log(`⚡ Вольт запущен: http://localhost:${PORT}`);
  console.log(`  Чеки и журнал заказов: ${ORDERS_DIR}`);
  writeJournalHtml(db.prepare('SELECT * FROM orders WHERE deleted_at IS NULL ORDER BY id DESC').all());
  writeExcelFile(db);
  exportCatalog();
  console.log(`  Панель управления: http://localhost:${PORT}/admin.html`);
  if (process.env.TELEGRAM_BOT_TOKEN) console.log('  Уведомления в Telegram: включены');
  photos.prefetchAll(db.prepare("SELECT slug, name, photo FROM products WHERE photo != ''").all());
});
