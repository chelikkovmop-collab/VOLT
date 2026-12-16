// Пересоздаёт товары в базе из data/products.js (заказы тоже очищаются).
// Запуск: npm run seed
const { db, seed } = require('./db');

seed(true);
const { n } = db.prepare('SELECT COUNT(*) AS n FROM products').get();
console.log(`✓ База заполнена: ${n} товаров`);
