// Вход в админку по паролю.
// Пароль задаётся переменной ADMIN_PASSWORD (файл .env на компьютере или Environment на Render).
// Если её нет: на своём компьютере работает пароль по умолчанию volt-admin,
// а в интернете (Render, Vercel) админка выключена, пока пароль не задан.
const crypto = require('node:crypto');

const ONLINE = Boolean(process.env.RENDER || process.env.VERCEL);
const DEFAULT_PASSWORD = 'volt-admin';
const PASSWORD = process.env.ADMIN_PASSWORD || (ONLINE ? '' : DEFAULT_PASSWORD);
const COOKIE = 'volt_admin';
const TTL = 7 * 24 * 60 * 60 * 1000; // неделя
const SECRET = crypto.createHash('sha256').update(`volt:${PASSWORD}`).digest();

const sign = (data) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function makeToken() {
  const exp = String(Date.now() + TTL);
  return `${exp}.${sign(exp)}`;
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function isAdmin(req) {
  if (!PASSWORD) return false;
  const token = readCookie(req, COOKIE);
  if (!token) return false;
  const [exp, mac] = token.split('.');
  return Number(exp) > Date.now() && safeEqual(mac, sign(exp));
}

function setCookie(res, req, value, maxAge) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(maxAge / 1000)}${secure}`);
}

// Не больше 10 неверных попыток за 15 минут с одного адреса
const attempts = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  attempts.set(ip, list);
  return list.length >= 10;
}

function login(req, res) {
  if (!PASSWORD) return res.status(503).json({ error: 'Админка выключена: задайте ADMIN_PASSWORD в настройках сервера' });
  const ip = req.ip;
  if (tooMany(ip)) return res.status(429).json({ error: 'Слишком много попыток. Подождите 15 минут' });
  if (!safeEqual(String(req.body?.password || ''), PASSWORD)) {
    attempts.get(ip).push(Date.now());
    return res.status(401).json({ error: 'Неверный пароль' });
  }
  attempts.delete(ip);
  setCookie(res, req, makeToken(), TTL);
  res.json({ ok: true });
}

function logout(req, res) {
  setCookie(res, req, '', 0);
  res.json({ ok: true });
}

function requireAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  res.status(401).json({ error: 'Нужно войти в админку' });
}

module.exports = {
  login, logout, requireAdmin, isAdmin,
  enabled: Boolean(PASSWORD),
  usesDefault: !process.env.ADMIN_PASSWORD && !ONLINE,
  DEFAULT_PASSWORD,
};
