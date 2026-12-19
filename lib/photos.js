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

// Первые байты настоящих картинок: так отличаем фото от случайно сохранённой веб-страницы
const MAGIC = { '.jpg': [0xff, 0xd8, 0xff], '.png': [0x89, 0x50, 0x4e, 0x47], '.webp': [0x52, 0x49, 0x46, 0x46] };
function isImageFile(file) {
  const ext = path.extname(file).toLowerCase();
  if (!MAGIC[ext]) return false;
  try {
    const fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(4);
    fs.readSync(fd, head, 0, 4, 0);
    fs.closeSync(fd);
    return MAGIC[ext].every((b, i) => head[i] === b);
  } catch { return false; }
}

const sourceUrl = (file) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${WIDTH}`;
const pageUrl = (file) => (file ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}` : null);

function findCached(slug) {
  for (const ext of Object.values(EXT)) {
    const p = path.join(DIR, slug + ext);
    if (fs.existsSync(p) && isImageFile(p)) return p;
  }
  return null;
}

const inFlight = new Map();

async function download(slug, file) {
  const cached = findCached(slug);
  if (cached) return cached;
  if (inFlight.has(slug)) return inFlight.get(slug);

  if (!file) throw new Error('у товара нет фото');
  const job = (async () => {
    const res = await fetch(sourceUrl(file), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = (res.headers.get('content-type') || '').split(';')[0];
    const ext = EXT[type];
    if (!ext) throw new Error(`пришла не картинка (${type || 'без типа'})`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!MAGIC[ext].every((b, i) => buf[i] === b)) throw new Error('файл не похож на картинку');
    const target = path.join(DIR, slug + ext);
    fs.writeFileSync(target, buf);
    return target;
  })().finally(() => inFlight.delete(slug));

  inFlight.set(slug, job);
  return job;
}

// Скачивает все фото по очереди в фоне
async function prefetchAll(products) {
  const missing = products.filter((p) => p.photo && !findCached(p.slug));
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
    for (const ext of Object.values(EXT)) {
      const f = path.join(PUBLIC_DIR, slug + ext);
      if (fs.existsSync(f) && isImageFile(f)) return `/img/products/${slug}${ext}`;
    }
    return `/photo/${slug}`; // ещё не скачано — сервер скачает при первом запросе
  }
  return photoMap[slug] ? `/img/products/${photoMap[slug]}` : `/photo/${slug}`;
}

// Обновляет data/photo-files.json по тому, что лежит в public/img/products (только на своём компьютере)
function saveMap(force = false) {
  if (process.env.VERCEL) return;
  const map = {};
  for (const f of fs.readdirSync(PUBLIC_DIR)) if (isImageFile(path.join(PUBLIC_DIR, f))) map[path.parse(f).name] = f;
  if (!Object.keys(map).length && !force) return;
  const json = `${JSON.stringify(map, null, 2)}\n`;
  try { if (fs.readFileSync(MAP_FILE, 'utf8') === json) return; } catch { /* файла нет */ }
  fs.writeFileSync(MAP_FILE, json);
  photoMap = map;
}

// ── Фото из админки ──
// Сохраняет загруженное фото (data:image/...;base64) как <slug>.jpg|png|webp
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#e7e9e4"/><path d="M206 110l-26 44h18l-6 36 28-46h-19z" fill="#c4c9c2"/><text x="200" y="226" font-family="sans-serif" font-size="14" fill="#7a807a" text-anchor="middle">${safe}</text><text x="200" y="248" font-family="sans-serif" font-size="12" fill="#9aa09a" text-anchor="middle">фото скоро появится</text></svg>`;
}

module.exports = { download, findCached, prefetchAll, placeholder, pageUrl, publicImage, saveUpload, removeImages, renameImages };
