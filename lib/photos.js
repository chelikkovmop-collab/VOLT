// Фото товаров.
// Фотографии взяты с Wikimedia Commons (свободные лицензии, автор указан на сайте).
// При первом запуске сервер скачивает их и дальше отдаёт из папки public/img/products,
// поэтому потом сайт работает и без интернета.
const fs = require('node:fs');
const path = require('node:path');

const PUBLIC_DIR = path.join(__dirname, '..', 'public', 'img', 'products');
// На Vercel писать можно только в /tmp
const DIR = process.env.VERCEL ? '/tmp/volt-img' : PUBLIC_DIR;
const MAP_FILE = path.join(__dirname, '..', 'data', 'photo-files.json');
const WIDTH = 1000;
const UA = 'VoltShop/1.0 (educational project, Node.js)';
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

try { fs.mkdirSync(DIR, { recursive: true }); } catch { /* только для чтения */ }

const sourceUrl = (file) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${WIDTH}`;
const pageUrl = (file) => (file ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}` : null);

function findCached(slug) {
  for (const ext of Object.values(EXT)) {
    const p = path.join(DIR, slug + ext);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const inFlight = new Map();

async function download(slug, file) {
  const cached = findCached(slug);
  if (cached) return cached;
  if (inFlight.has(slug)) return inFlight.get(slug);

  const job = (async () => {
    const res = await fetch(sourceUrl(file), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = (res.headers.get('content-type') || '').split(';')[0];
    const ext = EXT[type] || '.jpg';
    const buf = Buffer.from(await res.arrayBuffer());
    const target = path.join(DIR, slug + ext);
    fs.writeFileSync(target, buf);
    return target;
  })().finally(() => inFlight.delete(slug));

  inFlight.set(slug, job);
  return job;
}

// Скачивает все фото по очереди в фоне
async function prefetchAll(products) {
  const missing = products.filter((p) => !findCached(p.slug));
  if (!missing.length) return saveMap();
  console.log(`… Скачиваем фото товаров: ${missing.length} шт.`);
  let ok = 0;
  for (const p of missing) {
    try { await download(p.slug, p.photo); ok++; } catch (err) {
      console.warn(`  ! Не удалось скачать фото «${p.name}»: ${err.message}`);
    }
  }
  console.log(`✓ Фото загружены: ${ok} из ${missing.length}`);
  saveMap();
}

// Список уже скачанных фото (slug → имя файла). Он лежит в data/photo-files.json
// и попадает на Vercel вместе с кодом: там фото отдаются как обычные файлы из public/img/products.
let photoMap = {};
try { photoMap = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8')); } catch { /* ещё нет */ }

function publicImage(slug) {
  if (!process.env.VERCEL) {
    for (const ext of Object.values(EXT)) if (fs.existsSync(path.join(PUBLIC_DIR, slug + ext))) return `/img/products/${slug}${ext}`;
    return `/photo/${slug}`; // ещё не скачано — сервер скачает при первом запросе
  }
  return photoMap[slug] ? `/img/products/${photoMap[slug]}` : `/photo/${slug}`;
}

// Обновляет data/photo-files.json по тому, что лежит в public/img/products (только на своём компьютере)
function saveMap(force = false) {
  if (process.env.VERCEL) return;
  const map = {};
  for (const f of fs.readdirSync(PUBLIC_DIR)) map[path.parse(f).name] = f;
  if (!Object.keys(map).length && !force) return;
  const json = `${JSON.stringify(map, null, 2)}\n`;
  try { if (fs.readFileSync(MAP_FILE, 'utf8') === json) return; } catch { /* файла нет */ }
  fs.writeFileSync(MAP_FILE, json);
  photoMap = map;
}

// ── Фото из админки ──
// Сохраняет загруженное фото (data:image/...;base64) как <slug>.jpg|png|webp
const MAGIC = { '.jpg': [0xff, 0xd8, 0xff], '.png': [0x89, 0x50, 0x4e, 0x47], '.webp': [0x52, 0x49, 0x46, 0x46] };
function saveUpload(slug, dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('Фото должно быть в формате JPG, PNG или WebP');
  const ext = EXT[m[1]];
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) throw new Error('Фото больше 8 МБ');
  if (!MAGIC[ext].every((b, i) => buf[i] === b)) throw new Error('Файл не похож на картинку');
  removeImages(slug);
  fs.writeFileSync(path.join(DIR, slug + ext), buf);
  saveMap(true);
}

function removeImages(slug) {
  for (const ext of Object.values(EXT)) fs.rmSync(path.join(DIR, slug + ext), { force: true });
}

function renameImages(from, to) {
  const file = findCached(from);
  if (!file) return;
  removeImages(to);
  fs.renameSync(file, path.join(DIR, to + path.extname(file)));
  saveMap(true);
}

// Заглушка, если фото не скачалось (например, нет интернета)
function placeholder(name) {
  const safe = String(name).replace(/[<>&"]/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#e7e9e4"/><text x="200" y="150" font-family="sans-serif" font-size="16" fill="#7a807a" text-anchor="middle">${safe}</text><text x="200" y="176" font-family="sans-serif" font-size="12" fill="#9aa09a" text-anchor="middle">фото загрузится при подключении к интернету</text></svg>`;
}

module.exports = { download, findCached, prefetchAll, placeholder, pageUrl, publicImage, saveUpload, removeImages, renameImages };
