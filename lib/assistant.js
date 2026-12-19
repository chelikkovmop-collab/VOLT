// Вольтик — ИИ-помощник магазина на Gemini.
// Ключ берётся из переменной GEMINI_API_KEY (файл .env на компьютере, Environment на Render).
// Поддерживаются оба вида ключей Google:
//   • ключ Vertex AI в express-режиме (начинается с «AQ.») → aiplatform.googleapis.com
//   • ключ Gemini API из Google AI Studio (начинается с «AIza») → generativelanguage.googleapis.com
// Модель можно задать в GEMINI_MODEL. Если модель недоступна, пробуем следующую из списка.
const { db } = require('../db');
const photos = require('./photos');

const KEY = () => (process.env.GEMINI_API_KEY || '').trim();
const MODELS = [process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash'].filter(Boolean);
let workingModel = null;

const CATEGORY = Object.fromEntries(db.prepare('SELECT slug, name FROM categories').all().map((c) => [c.slug, c.name]));

// Каталог для подсказки модели: только то, что реально есть на сайте
function catalogText() {
  const rows = db.prepare('SELECT * FROM live_products ORDER BY category, popularity DESC').all();
  return rows.map((p) => {
    const specs = Object.entries(JSON.parse(p.specs)).map(([k, v]) => `${k}: ${v}`).join('; ');
    const hl = JSON.parse(p.highlights || '[]').join(', ');
    return [
      `slug=${p.slug}`,
      `«${p.name}» (${p.brand}, ${CATEGORY[p.category] || p.category})`,
      `цена ${p.price} сом${p.old_price ? ` (было ${p.old_price})` : ''}`,
      p.stock > 0 ? `в наличии ${p.stock} шт.` : 'нет в наличии',
      p.reviews ? `рейтинг ${p.rating} (${p.reviews} отзывов)` : 'новинка без отзывов',
      p.gaming ? 'игровой' : '',
      hl && `фишки: ${hl}`,
      p.short && `кратко: ${p.short}`,
      specs && `характеристики: ${specs}`,
      `гарантия ${p.warranty} мес.`,
    ].filter(Boolean).join(' | ');
  }).join('\n');
}

const RULES = `Ты — Вольтик, весёлая батарейка-талисман интернет-магазина техники «Вольт» в Бишкеке.
Помогаешь покупателю выбрать технику и пользоваться сайтом. Отвечай на языке покупателя (обычно русский), коротко и по делу: 2–5 предложений, без длинных списков и без markdown-разметки (никаких звёздочек и решёток).

Правила:
- Советуй ТОЛЬКО товары из каталога ниже. Не придумывай товары, цены, характеристики и скидки. Если подходящего нет — честно скажи и предложи самое близкое.
- Когда советуешь товары, объясни, почему именно они подходят под задачу человека, и назови, что из них лучше и для чего. Цены пиши в сомах.
- Если не хватает информации (бюджет, для чего нужен товар), задай один уточняющий вопрос.
- Помогай с функциями сайта, когда это к месту:
  • Сравнение: значок ⇄ на карточке, можно сравнить до 4 товаров таблицей, есть режим «только отличия».
  • Избранное: сердечко на карточке.
  • Рассрочка 0% на 3, 6 или 12 месяцев без первого взноса через банк-партнёр по паспорту, платёж виден в карточке.
  • Доставка по Бишкеку: заказ до 18:00 — курьер привезёт завтра, бесплатно от 5000 сом, иначе 200 сом. Курьер приезжает в выбранный интервал: 10–14, 14–18 или 18–20. Самовывоз бесплатно: пр. Чуй, 120, ежедневно 10:00–20:00; заказ до 18:00 можно забрать в тот же день, позже — на следующий.
  • В каталоге есть фильтры, ползунок цены и быстрые кнопки вроде «Игровые» или «Шумоподавление»; поиск — клавиша «/».
  • Вопрос по товару можно задать в WhatsApp кнопкой на странице товара, телефон +996 555 000 000.
- Не обсуждай темы, не связанные с техникой и магазином: вежливо верни разговор к покупкам.

Ответ верни строго в JSON:
{"text": "твой ответ", "products": ["slug", ...], "compare": true|false}
products — от 0 до 4 slug из каталога, которые ты советуешь в ответе (по порядку: лучший первым).
compare — true, если человеку полезно сравнить эти товары таблицей.`;

// Куда стучаться. Ключи AI Studio бывают и «AIza…», и нового вида «AQ.…»,
// а «AQ.» ещё бывает ключом Vertex AI. Поэтому пробуем оба адреса и запоминаем тот, что сработал.
const ROUTES = {
  studio: (model, key) => ({ url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, headers: { 'x-goog-api-key': key } }),
  vertex: (model, key) => ({ url: `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(key)}`, headers: {} }),
};
let workingRoute = null;

async function post(route, model, body) {
  const { url, headers } = ROUTES[route](model, KEY());
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(`[${route}] ${data.error?.message || `Gemini ответил ${res.status}`}`);
      err.status = res.status;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(model, body) {
  const routes = workingRoute ? [workingRoute] : ['studio', 'vertex'];
  const errors = [];
  for (const route of routes) {
    try {
      const data = await post(route, model, body);
      workingRoute = route;
      return data;
    } catch (err) {
      errors.push(err);
      // ключ не подошёл к этому адресу — пробуем другой
      if (![400, 401, 403, 404].includes(err.status)) throw err;
    }
  }
  // показываем причину с адреса для ключей AI Studio — она обычно понятнее
  const main = errors.find((e) => e.message.startsWith('[studio]')) || errors[0];
  const err = new Error(errors.map((e) => e.message).join(' || '));
  err.status = main.status;
  throw err;
}

// Не больше 15 сообщений в минуту с одного адреса
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 15;
}

async function handle(req, res) {
  if (!KEY()) return res.status(503).json({ error: 'Помощник пока не подключён: на сервере не задан GEMINI_API_KEY.' });
  if (limited(req.ip)) return res.status(429).json({ error: 'Слишком много вопросов подряд. Подождите минутку.' });

  const history = (Array.isArray(req.body?.messages) ? req.body.messages : []).slice(-12)
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', text: String(m.text || '').trim().slice(0, 800) }))
    .filter((m) => m.text);
  if (!history.length || history.at(-1).role !== 'user') return res.status(400).json({ error: 'Напишите вопрос' });

  // На какой странице сейчас покупатель — чтобы советы были к месту
  let where = '';
  const pageProduct = req.body?.page?.product && db.prepare('SELECT name, slug FROM live_products WHERE slug = ?').get(String(req.body.page.product));
  if (pageProduct) where = `Покупатель сейчас смотрит товар «${pageProduct.name}» (slug=${pageProduct.slug}).`;
  else if (req.body?.page?.name) where = `Покупатель сейчас на странице: ${String(req.body.page.name).slice(0, 40)}.`;
  const comparing = (Array.isArray(req.body?.page?.compare) ? req.body.page.compare : []).map(Number).filter(Number.isInteger).slice(0, 4);
  if (comparing.length) {
    const names = db.prepare(`SELECT name FROM live_products WHERE id IN (${comparing.map(() => '?').join(',')})`).all(...comparing).map((r) => r.name);
    if (names.length) where += ` В сравнении у него: ${names.join(', ')}.`;
  }

  const body = {
    systemInstruction: { parts: [{ text: `${RULES}\n\n${where}\n\nКаталог (только эти товары есть в продаже):\n${catalogText()}` }] },
    contents: history.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
    generationConfig: {
      temperature: 0.6,
      maxOutputTokens: 900,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingBudget: 0 },
    },
  };

  let data = null;
  let lastErr = null;
  for (const model of workingModel ? [workingModel] : MODELS) {
    try {
      data = await callGemini(model, body);
      workingModel = model;
      break;
    } catch (err) {
      lastErr = err;
      // модель не найдена или не поддерживает настройку — пробуем следующую
      if (err.status === 404 || err.status === 400) {
        if (err.status === 400 && body.generationConfig.thinkingConfig) {
          delete body.generationConfig.thinkingConfig;
          try { data = await callGemini(model, body); workingModel = model; break; } catch (e2) { lastErr = e2; }
        }
        continue;
      }
      break;
    }
  }
  if (!data) {
    console.warn('! Вольтик (Gemini):', lastErr?.message);
    const msg = lastErr?.status === 401 || lastErr?.status === 403 ? 'Ключ Gemini не подошёл. Проверьте GEMINI_API_KEY.'
      : lastErr?.status === 429 ? 'Помощник сейчас перегружен, попробуйте через минуту.'
        : 'Не получилось связаться с помощником. Попробуйте ещё раз.';
    return res.status(502).json({ error: msg, detail: String(lastErr?.message || '').slice(0, 700) });
  }

  const raw = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  let out;
  try { out = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { out = { text: raw, products: [] }; }
  const slugs = [...new Set((Array.isArray(out.products) ? out.products : []).map(String))].slice(0, 4);
  const products = slugs.map((s) => db.prepare('SELECT id, slug, name, price, old_price, stock, photo_focus FROM live_products WHERE slug = ?').get(s))
    .filter(Boolean).map((p) => ({ ...p, image: photos.publicImage(p.slug) }));
  const text = String(out.text || '').replace(/[*#_`]/g, '').trim() || 'Хм, не понял вопрос. Расскажите, что ищете и для чего?';
  res.json({ text, products, compare: Boolean(out.compare) && products.length >= 2 });
}

module.exports = { handleAssistant: handle, assistantEnabled: () => Boolean(KEY()) };
