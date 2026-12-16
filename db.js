// Подключение к базе SQLite.
// Используем встроенный в Node.js модуль node:sqlite — ничего компилировать не нужно.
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

// База от прошлой версии: добавляем новые колонки, ничего не удаляя (заказы сохраняются)
const cols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
if (!cols.includes('highlights')) db.exec("ALTER TABLE products ADD COLUMN highlights TEXT NOT NULL DEFAULT '[]'");
if (!cols.includes('gaming')) db.exec('ALTER TABLE products ADD COLUMN gaming INTEGER NOT NULL DEFAULT 0');

const searchTextOf = (p) => {
  const catName = categories.find((c) => c.slug === p.category)?.name || '';
  return [p.name, p.brand, p.short, p.tags, catName, ...(p.highlights || []), p.gaming ? 'игровой игровая для игр' : '']
    .join(' ').toLowerCase();
};

// Фишки и пометку «игровой» берём из data/products.js при каждом запуске,
// чтобы их можно было менять без npm run seed
function syncHighlights() {
  const upd = db.prepare('UPDATE products SET highlights = ?, gaming = ?, search_text = ? WHERE slug = ?');
  for (const p of products) upd.run(JSON.stringify(p.highlights || []), p.gaming ? 1 : 0, searchTextOf(p), p.slug);
}

// Заполняет базу начальными товарами.
// force = true — очистить и заполнить заново (команда npm run seed).
function seed(force = false) {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM products').get();
  if (n > 0 && !force) return false;

  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM orders; DELETE FROM products; DELETE FROM categories;');
    db.exec("DELETE FROM sqlite_sequence WHERE name IN ('products','orders')");

    const insCat = db.prepare('INSERT INTO categories (slug, name, sort) VALUES (?, ?, ?)');
    for (const c of categories) insCat.run(c.slug, c.name, c.sort);

    const insProd = db.prepare(`
      INSERT INTO products (slug, name, brand, category, price, old_price, rating, reviews, stock, badge,
        popularity, photo, photo_author, photo_focus, short, description, specs, in_box, warranty, search_text, created_at,
        highlights, gaming)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const p of products) {
      insProd.run(p.slug, p.name, p.brand, p.category, p.price, p.old_price, p.rating, p.reviews, p.stock,
        p.badge, p.popularity, p.photo, p.photo_author, p.photo_focus || null, p.short, p.description, JSON.stringify(p.specs),
        JSON.stringify(p.in_box), p.warranty, searchTextOf(p), p.created_at,
        JSON.stringify(p.highlights || []), p.gaming ? 1 : 0);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return true;
}

module.exports = { db, seed, syncHighlights };
