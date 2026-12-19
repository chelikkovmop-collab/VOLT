// Подключение к базе SQLite.
// Используем встроенный в Node.js модуль node:sqlite — ничего компилировать не нужно.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { categories, products } = require('./data/products');

const SCHEMA_VERSION = 3;

// На Vercel папка проекта только для чтения, поэтому база живёт во временной папке /tmp
// и при каждом «холодном» запуске заново заполняется товарами из data/products.js
const DB_FILE = process.env.VERCEL ? '/tmp/shop.db' : path.join(__dirname, 'shop.db');
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA foreign_keys = ON');

// Если база от старой версии проекта — пересоздаём таблицы
const { user_version: version } = db.prepare('PRAGMA user_version').get();
if (version < SCHEMA_VERSION) {
  db.exec('DROP TABLE IF EXISTS orders; DROP TABLE IF EXISTS products; DROP TABLE IF EXISTS categories;');
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS categories (
    slug  TEXT PRIMARY KEY,
    name  TEXT NOT NULL,
    sort  INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS products (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    slug         TEXT NOT NULL UNIQUE,
    name         TEXT NOT NULL,
    brand        TEXT NOT NULL,
    category     TEXT NOT NULL REFERENCES categories(slug),
    price        INTEGER NOT NULL,
    old_price    INTEGER,
    rating       REAL NOT NULL DEFAULT 0,
    reviews      INTEGER NOT NULL DEFAULT 0,
    stock        INTEGER NOT NULL DEFAULT 0,
    badge        TEXT,
    popularity   INTEGER NOT NULL DEFAULT 0,
    photo        TEXT NOT NULL,         -- имя файла на Wikimedia Commons
    photo_author TEXT,                  -- автор фото
    photo_focus  TEXT,                  -- какую часть фото показывать при обрезке
    short        TEXT NOT NULL,
    description  TEXT NOT NULL,
    specs        TEXT NOT NULL,         -- JSON-объект с характеристиками
    in_box       TEXT NOT NULL,         -- JSON-массив «что в комплекте»
    warranty     INTEGER NOT NULL DEFAULT 12,
    search_text  TEXT NOT NULL,         -- текст для поиска в нижнем регистре
    created_at   TEXT NOT NULL,
    highlights   TEXT NOT NULL DEFAULT '[]', -- JSON: главные фишки для карточки
    gaming       INTEGER NOT NULL DEFAULT 0  -- 1 = игровая техника
  );

  CREATE TABLE IF NOT EXISTS orders (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    number       TEXT,                  -- номер чека, например V-1001
    created_at   TEXT NOT NULL,         -- время заказа (Бишкек)
    callback_by  TEXT NOT NULL,         -- до когда перезвонить клиенту
    ready_by     TEXT NOT NULL,         -- до когда выдать или доставить
    status       TEXT NOT NULL DEFAULT 'Новый',
    name         TEXT NOT NULL,
    phone        TEXT NOT NULL,
    delivery     TEXT NOT NULL,         -- pickup | courier
    address      TEXT,
    payment      TEXT NOT NULL,         -- cash | card | installment
    comment      TEXT,
    items        TEXT NOT NULL,         -- JSON: [{id, name, price, qty}]
    subtotal     INTEGER NOT NULL,
    delivery_fee INTEGER NOT NULL,
    total        INTEGER NOT NULL,
    receipt      TEXT                   -- путь к PDF-чеку
  );
`);

// Покупатели: один телефон = один покупатель, у каждого свой номер (Customer ID)
db.exec(`
  CREATE TABLE IF NOT EXISTS customers (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name   TEXT NOT NULL,
    phone       TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL
  );
`);

// База от прошлой версии: добавляем новые колонки, ничего не удаляя (заказы сохраняются)
function addColumn(table, name, sql) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${sql}`);
}
addColumn('products', 'highlights', "TEXT NOT NULL DEFAULT '[]'");
addColumn('products', 'gaming', 'INTEGER NOT NULL DEFAULT 0');
addColumn('products', 'tags', 'TEXT');            // слова для поиска (NULL = ещё не правили в админке)
addColumn('products', 'photo_alt', 'TEXT');       // описание фото
addColumn('products', 'updated_at', 'TEXT');
addColumn('products', 'deleted_at', 'TEXT');      // soft delete: товар скрыт с сайта, но не удалён
addColumn('orders', 'customer_id', 'INTEGER REFERENCES customers(id)');
addColumn('orders', 'updated_at', 'TEXT');
addColumn('orders', 'deleted_at', 'TEXT');
addColumn('orders', 'delivery_slot', 'TEXT');    // интервал доставки курьером, например 14:00–18:00        // soft delete: заказ в корзине

// Журнал Hard delete: остаются только номер заказа и время удаления
db.exec(`
  CREATE TABLE IF NOT EXISTS hard_deletes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    kind        TEXT NOT NULL,   -- order | product
    ref         TEXT NOT NULL,   -- номер заказа или название товара
    deleted_at  TEXT NOT NULL
  );
`);

// Витрина видит только не скрытые товары
db.exec('CREATE VIEW IF NOT EXISTS live_products AS SELECT * FROM products WHERE deleted_at IS NULL');

// Находит покупателя по телефону или создаёт нового. Возвращает его id.
function upsertCustomer(fullName, phone, at = new Date().toISOString()) {
  const found = db.prepare('SELECT id FROM customers WHERE phone = ?').get(phone);
  if (found) {
    db.prepare('UPDATE customers SET full_name = ? WHERE id = ?').run(fullName, found.id);
    return found.id;
  }
  return Number(db.prepare('INSERT INTO customers (full_name, phone, created_at) VALUES (?, ?, ?)').run(fullName, phone, at).lastInsertRowid);
}

// Старые заказы без покупателя: заводим покупателей по телефону
for (const o of db.prepare('SELECT id, name, phone, created_at FROM orders WHERE customer_id IS NULL ORDER BY id').all()) {
  db.prepare('UPDATE orders SET customer_id = ? WHERE id = ?').run(upsertCustomer(o.name, o.phone, o.created_at), o.id);
}

const customerCode = (id) => (id ? `C-${String(id).padStart(4, '0')}` : '');

const searchTextOf = (p) => {
  const catName = categories.find((c) => c.slug === p.category)?.name || '';
  return [p.name, p.brand, p.short, p.tags, catName, ...(p.highlights || []), p.gaming ? 'игровой игровая для игр' : '']
    .join(' ').toLowerCase();
};

// Товары, которые ещё не правили в админке (tags IS NULL), подтягивают фишки и слова
// для поиска из data/products.js. После правки в админке главной становится база.
function syncHighlights() {
  const upd = db.prepare('UPDATE products SET highlights = ?, gaming = ?, tags = ?, search_text = ? WHERE slug = ? AND tags IS NULL');
  for (const p of products) upd.run(JSON.stringify(p.highlights || []), p.gaming ? 1 : 0, p.tags || '', searchTextOf(p), p.slug);
}

// Текст для поиска по товару из базы (для товаров из админки)
function searchTextOfRow(r) {
  const catName = db.prepare('SELECT name FROM categories WHERE slug = ?').get(r.category)?.name || '';
  let hl = [];
  try { hl = JSON.parse(r.highlights || '[]'); } catch { /* пусто */ }
  return [r.name, r.brand, r.short, r.tags, catName, ...hl, r.gaming ? 'игровой игровая для игр' : '']
    .join(' ').toLowerCase();
}

// ── Каталог в файле data/catalog.json ──────────────────────
// Админка после каждого изменения товаров сохраняет весь каталог в этот файл.
// Если отправить проект на GitHub (push-github.bat), Render возьмёт товары из него.
const CATALOG_FILE = path.join(__dirname, 'data', 'catalog.json');
const PRODUCT_FIELDS = ['slug', 'name', 'brand', 'category', 'price', 'old_price', 'rating', 'reviews', 'stock', 'badge',
  'popularity', 'photo', 'photo_author', 'photo_alt', 'photo_focus', 'short', 'description', 'specs', 'in_box', 'warranty',
  'tags', 'highlights', 'gaming', 'created_at', 'updated_at', 'deleted_at'];

function exportCatalog() {
  if (process.env.VERCEL) return;
  const rows = db.prepare('SELECT * FROM products ORDER BY id').all();
  const data = {
    note: 'Каталог магазина «Вольт». Файл обновляет админка, вручную править не нужно.',
    categories: db.prepare('SELECT slug, name, sort FROM categories ORDER BY sort').all(),
    products: rows.map((r) => {
      const o = {};
      for (const f of PRODUCT_FIELDS) o[f] = r[f] ?? null;
      o.specs = JSON.parse(r.specs);
      o.in_box = JSON.parse(r.in_box);
      o.highlights = JSON.parse(r.highlights || '[]');
      o.gaming = !!r.gaming;
      return o;
    }),
  };
  try { fs.writeFileSync(CATALOG_FILE, `${JSON.stringify(data, null, 2)}\n`); } catch (err) {
    console.warn('! Не удалось сохранить data/catalog.json:', err.message);
  }
}

function loadSource() {
  try {
    const data = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
    if (Array.isArray(data.products) && data.products.length) return { categories: data.categories, products: data.products, fromFile: true };
  } catch { /* файла нет — берём data/products.js */ }
  return { categories, products, fromFile: false };
}

// Заполняет базу начальными товарами.
// force = true — очистить и заполнить заново (команда npm run seed).
function seed(force = false) {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM products').get();
  if (n > 0 && !force) return false;

  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM orders; DELETE FROM customers; DELETE FROM products; DELETE FROM categories;');
    db.exec("DELETE FROM sqlite_sequence WHERE name IN ('products','orders','customers')");

    const src = loadSource();
    const insCat = db.prepare('INSERT INTO categories (slug, name, sort) VALUES (?, ?, ?)');
    for (const c of src.categories) insCat.run(c.slug, c.name, c.sort);

    const cols = PRODUCT_FIELDS.concat('search_text');
    const insProd = db.prepare(`INSERT INTO products (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
    for (const p of src.products) {
      const row = {
        ...p,
        old_price: p.old_price || null, badge: p.badge || null, photo: p.photo || '', photo_author: p.photo_author || null,
        photo_alt: p.photo_alt || null, photo_focus: p.photo_focus || null, tags: p.tags || '',
        specs: JSON.stringify(p.specs || {}), in_box: JSON.stringify(p.in_box || []),
        highlights: JSON.stringify(p.highlights || []), gaming: p.gaming ? 1 : 0,
        rating: p.rating || 0, reviews: p.reviews || 0, popularity: p.popularity || 0, warranty: p.warranty ?? 12,
        updated_at: p.updated_at || null, deleted_at: p.deleted_at || null,
      };
      row.search_text = src.fromFile ? '' : searchTextOf(p);
      insProd.run(...cols.map((c) => row[c] ?? null));
    }
    if (src.fromFile) {
      for (const r of db.prepare('SELECT * FROM products').all()) {
        db.prepare('UPDATE products SET search_text = ? WHERE id = ?').run(searchTextOfRow(r), r.id);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return true;
}

// Правки, сделанные прямо в data/catalog.json, доводим до уже заполненной базы:
//  • товар помечен удалённым (deleted_at) — прячем его (восстановить можно в панели);
//  • у товара сменилось фото Wikimedia — обновляем фото и автора (старый файл фото сервер скачает заново).
// Обычно файл и база совпадают: админка сама сохраняет каталог в файл после каждой правки.
function syncFromCatalog() {
  const out = { hidden: 0, photos: [] };
  if (process.env.VERCEL) return out;
  try {
    const data = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
    const hide = db.prepare('UPDATE products SET deleted_at = ? WHERE slug = ? AND deleted_at IS NULL');
    const get = db.prepare('SELECT photo FROM products WHERE slug = ?');
    const setPhoto = db.prepare('UPDATE products SET photo = ?, photo_author = ?, photo_focus = ? WHERE slug = ?');
    for (const p of data.products || []) {
      if (p.deleted_at) out.hidden += Number(hide.run(p.deleted_at, p.slug).changes);
      const row = get.get(p.slug);
      if (row && p.photo && row.photo && p.photo !== row.photo) {
        setPhoto.run(p.photo, p.photo_author ?? null, p.photo_focus ?? null, p.slug);
        out.photos.push(p.slug);
      }
    }
  } catch { /* файла нет */ }
  return out;
}

module.exports = { db, seed, syncFromCatalog, syncHighlights, upsertCustomer, customerCode, searchTextOfRow, exportCatalog };
