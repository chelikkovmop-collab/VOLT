// Общие части всех страниц: шапка, подвал, поиск с подсказками,
// карточка товара, корзина/избранное/сравнение, уведомления, тема.
import { api } from './api.js';
import { icons } from './icons.js';
import { cart, favs, compare, theme, onStoreChange, MAX_COMPARE } from './store.js';
import { initMascot, mascotSay, mascotCharge, deliveryLine } from './mascot.js';
import { initFx, burst } from './fx.js';
import { rail } from './drag.js';

export { splitWords, magnifier, flip, reveal } from './fx.js';

export { mascotSVG, confetti } from './mascot.js';

// ───────────────────────── Утилиты ─────────────────────────
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const fmt = (n) => `${Math.round(n).toLocaleString('ru-RU')} сом`;

export function plural(n, [one, few, many]) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

export const monthly = (price, months) => Math.ceil(price / months);

export function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export const reducedMotion = () => window.voltReduced();

/** «завтра, 17 декабря» — когда привезёт курьер */
export function deliveryText(cutoffHour = 18) {
  const now = new Date();
  const days = bishkekNow().h < cutoffHour ? 1 : 2;
  const d = new Date(now.getTime() + days * 86400000);
  const date = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Asia/Bishkek' });
  return `${days === 1 ? 'завтра' : 'послезавтра'}, ${date}`;
}

/** Когда можно забрать самовывозом. Считаем так же, как сервер (lib/deadlines.js):
 *  заказ до 18:00 соберём сегодня к 20:00, позже — завтра. */
export function pickupText(cutoffHour = 18) {
  const h = bishkekNow().h;
  if (h < cutoffHour) return { day: 'сегодня', text: 'сегодня до 20:00' };
  const d = new Date(Date.now() + 86400000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Asia/Bishkek' });
  return { day: 'завтра', text: `завтра, ${d}, с 10:00` };
}

/** Текущее время в Бишкеке */
export function bishkekNow() {
  const parts = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Bishkek', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
  return { h: Number(parts.find((x) => x.type === 'hour').value), m: Number(parts.find((x) => x.type === 'minute').value) };
}

/** Открыт ли магазин (10:00–20:00 по Бишкеку) */
export function storeStatus() {
  const { h, m } = bishkekNow();
  const open = h >= 10 && h < 20;
  if (open) {
    const left = (20 - h) * 60 - m;
    return { open, text: left <= 60 ? `Открыто, закроемся через ${left} мин` : 'Открыто до 20:00' };
  }
  return { open, text: `Закрыто, откроемся ${h >= 20 ? 'завтра' : 'сегодня'} в 10:00` };
}

export function stockInfo(stock) {
  if (stock <= 0) return { cls: 'stock-out', text: 'Нет в наличии' };
  if (stock <= 5) return { cls: 'stock-low', text: `Осталось ${stock} шт.` };
  return { cls: 'stock-ok', text: 'В наличии' };
}

/** Фото товара с плавным появлением */
export function photo(p, cls = '', { eager = false } = {}) {
  return `<div class="ph ${cls}"><img src="${p.image}" alt="${esc(p.photo_alt || p.name)}" ${p.photo_focus ? `style="object-position:${esc(p.photo_focus)}"` : ''} ${eager ? '' : 'loading="lazy"'} decoding="async" onload="this.classList.add('is-loaded')" onerror="this.classList.add('is-loaded')"></div>`;
}

export function tags(p) {
  const out = [];
  if (p.gaming) out.push(`<span class="flag flag-game">${icons.gamepad}Игровой</span>`);
  if (p.old_price) out.push(`<span class="price-tag">−${Math.round((1 - p.price / p.old_price) * 100)}%</span>`);
  // «Хит продаж» — только у самых популярных, иначе ярлык стоит почти на всём и ничего не значит
  if (p.badge === 'Хит' && (p.popularity ?? 0) >= 95) out.push('<span class="flag">Хит продаж</span>');
  else if (p.badge === 'Новинка') out.push('<span class="flag">Новинка</span>');
  return out.length ? `<div class="tagline">${out.join('')}</div>` : '';
}

// Главные фишки товара: IP68, 120 Гц, RTX 4050…
export function highlights(p, cls = '') {
  if (!p.highlights?.length) return '';
  return `<ul class="hl ${cls}" aria-label="Главное">${p.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>`;
}

export function ratingLong(p) {
  if (!p.reviews) return '<span class="rating rating-new">Пока без отзывов</span>';
  return `<span class="rating">${icons.star}<b>${p.rating.toFixed(1).replace('.', ',')}</b><span>${p.reviews} ${plural(p.reviews, ['отзыв', 'отзыва', 'отзывов'])}</span></span>`;
}

export function rating(p) {
  if (!p.reviews) return '<span class="rating rating-new">Новый товар</span>';
  return `<span class="rating">${icons.star}<b>${p.rating.toFixed(1).replace('.', ',')}</b><span>(${p.reviews})</span></span>`;
}

// ───────────────────── Карточка товара ─────────────────────
export function cartButton(p, { big = false } = {}) {
  const size = big ? 'btn-lg' : '';
  if (p.stock <= 0) return `<button class="btn btn-block ${size}" disabled>Нет в наличии</button>`;
  const style = big ? 'btn-primary' : 'btn-line';
  return `<button class="btn ${style} btn-block ${size}" data-action="cart" data-id="${p.id}" data-style="${style}">${icons.cart}<span>В корзину</span></button>`;
}

export function productCard(p, i = 0) {
  const url = `product.html?id=${encodeURIComponent(p.slug)}`;
  const s = stockInfo(p.stock);
  return `
  <article class="item enter" style="--i:${i}" data-id="${p.id}">
    ${tags(p)}
    <div class="item-tools">
      <button class="tool" data-action="fav" data-id="${p.id}" aria-pressed="false" aria-label="В избранное" title="В избранное">${icons.heart}</button>
      <button class="tool" data-action="compare" data-id="${p.id}" aria-pressed="false" aria-label="Сравнить" title="Сравнить">${icons.compare}</button>
      <a class="tool tool-edit admin-only" href="admin.html#edit=${p.id}" aria-label="Изменить товар" title="Изменить товар">${icons.edit}</a>
    </div>
    ${photo(p)}
    <div class="item-body">
      <h3 class="item-name"><a href="${url}">${esc(p.name)}</a></h3>
      ${highlights(p)}
      <div class="item-meta">${rating(p)}${p.stock <= 5 ? `<span class="stock ${s.cls}">${s.text}</span>` : ''}</div>
      <div class="item-foot">
        <div>
          <div class="price-row">
            <span class="price">${fmt(p.price)}</span>
            ${p.old_price ? `<span class="price-old">${fmt(p.old_price)}</span>` : ''}
          </div>
          <div class="monthly">${fmt(monthly(p.price, 12))} × 12 мес</div>
        </div>
        ${cartButton(p)}
      </div>
    </div>
  </article>`;
}

export function skeletons(n = 4) {
  return Array.from({ length: n }, () => `
    <div class="sk-item" aria-hidden="true"><div class="sk sk-ph"></div><div class="sk sk-line w60"></div><div class="sk sk-line"></div><div class="sk sk-line w40"></div></div>`).join('');
}

export function errorBox(message) {
  return `<div class="empty" style="grid-column:1/-1">
    <h3>Не получилось загрузить товары</h3>
    <p>${esc(message)}</p>
    <button class="btn btn-primary" onclick="location.reload()">Обновить страницу</button>
  </div>`;
}

// ─────────── Кнопки «в корзину / ♥ / сравнить» следят за состоянием ───────────
export function syncButtons(root = document, animate = false) {
  $$('[data-action="cart"][data-id]', root).forEach((b) => {
    const inCart = cart.has(Number(b.dataset.id));
    const was = b.dataset.state === 'in';
    b.dataset.state = inCart ? 'in' : 'out';
    if (inCart === was && b.dataset.ready) return;
    b.dataset.ready = '1';
    const style = b.dataset.style || 'btn-line';
    b.classList.toggle(style, !inCart);
    b.classList.toggle('btn-done', inCart);
    const play = animate && inCart !== was;
    b.innerHTML = inCart
      ? `<svg class="${play ? 'check-draw' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg><span class="${play ? 'label-in' : ''}">В корзине</span>`
      : `${icons.cart}<span class="${play ? 'label-in' : ''}">${b.dataset.label || 'В корзину'}</span>`;
    b.title = inCart ? 'Перейти в корзину' : '';
  });
  $$('[data-action="fav"][data-id]', root).forEach((b) => b.setAttribute('aria-pressed', favs.has(Number(b.dataset.id))));
  $$('[data-action="compare"][data-id]', root).forEach((b) => b.setAttribute('aria-pressed', compare.has(Number(b.dataset.id))));
}

/** Сумма корзины по текущим ценам с сервера */
export async function cartSum() {
  const items = cart.items();
  if (!items.length) return 0;
  const { items: prods } = await api.byIds(items.map((i) => i.id));
  return items.reduce((s, i) => s + (prods.find((p) => p.id === i.id)?.price || 0) * i.qty, 0);
}

let cartSumReq = 0;
async function updateCartSum() {
  const my = ++cartSumReq;
  try {
    const sum = await cartSum();
    if (my !== cartSumReq) return sum;
    $$('[data-cart-sum]').forEach((el) => { el.textContent = sum ? fmt(sum) : ''; });
    mascotCharge(sum);
    return sum;
  } catch { return 0; }
}

function updateCounters(key) {
  const map = { cart: cart.count(), favs: favs.list().length, compare: compare.list().length };
  for (const [k, v] of Object.entries(map)) {
    if (key && key !== k) continue;
    $$(`[data-count-of="${k}"]`).forEach((el) => {
      const prev = el.textContent;
      el.textContent = v || '';
      if (key && prev !== String(v || '') && v) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    });
  }
  if (!key || key === 'cart') updateCartSum();
}

// ───────────────────────── Всплывающие сообщения ─────────────────────────
export function toast(message, { action, href, onAction, icon = icons.check, timeout = 3500 } = {}) {
  let box = $('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.append(box); }
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `${icon}<span>${esc(message)}</span>${action ? (href ? `<a href="${href}">${esc(action)}</a>` : `<button type="button">${esc(action)}</button>`) : ''}`;
  const close = () => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 220); };
  if (onAction) el.querySelector('button')?.addEventListener('click', () => { onAction(); close(); });
  box.append(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(close, timeout);
}

// Фото товара «летит» к цели (корзина или панель сравнения)
function sourceImg(btn) {
  return btn.closest('.item, tr, td')?.querySelector('.ph img') || $('.gallery img');
}
function fly(img, target, { cls = '', duration = 700 } = {}) {
  if (reducedMotion() || !img || !target) return Promise.resolve();
  const a = img.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = `fly ${cls}`;
  el.innerHTML = `<img src="${img.currentSrc || img.src}" alt="">`;
  const w = 56, h = 70;
  el.style.left = `${a.left + a.width / 2 - w / 2}px`;
  el.style.top = `${a.top + a.height / 2 - h / 2}px`;
  document.body.append(el);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const end = Math.max(b.width / w, .25);
  return new Promise((resolve) => {
    el.animate([
      { transform: 'translate(0,0) scale(1.4)', opacity: 0 },
      { transform: 'translate(0,-12px) scale(1.15)', opacity: 1, offset: .15 },
      { transform: `translate(${dx * .55}px, ${dy * .55 - 60}px) scale(.8) rotate(-8deg)`, offset: .55 },
      { transform: `translate(${dx}px, ${dy}px) scale(${end})`, opacity: .9 },
    ], { duration, easing: 'cubic-bezier(.5,0,.2,1)' }).onfinish = () => { el.remove(); resolve(); };
  });
}

function say(text, toastOpts, mood = 'happy') {
  const dock = $('.volt-dock');
  if (dock && !dock.classList.contains('is-off')) mascotSay(text, mood);
  else toast(text, toastOpts);
}

// ────────────── Клики по «в корзину / ♥ / сравнить» ──────────────
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action][data-id]');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  const action = btn.dataset.action;

  if (action === 'cart') {
    e.preventDefault();
    if (cart.has(id)) { location.href = 'cart.html'; return; }
    cart.add(id, Number(btn.dataset.qty || 1));
    const target = $$('[data-cart-target]').find((el) => el.offsetParent !== null);
    fly(sourceImg(btn), target);
    const dock = $('.volt-dock');
    if (!dock || dock.classList.contains('is-off')) toast('Добавили в корзину', { action: 'Оформить', href: 'cart.html' });
    else updateCartSum().then((sum) => mascotSay(`Добавил в корзину! ${deliveryLine(sum, fmt)}`, sum >= 5000 ? 'party' : 'happy'));
  }
  if (action === 'fav') {
    e.preventDefault();
    const { on } = favs.toggle(id);
    btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop');
    if (on) burst(btn);
    toast(on ? 'Сохранили в избранное' : 'Убрали из избранного', on ? { action: 'Открыть', href: 'catalog.html?fav=1', icon: icons.heart } : { icon: icons.heart });
  }
  if (action === 'compare') {
    e.preventDefault();
    const img = sourceImg(btn);
    const adding = !compare.has(id) && compare.list().length < MAX_COMPARE;
    compareBusy = adding;
    const res = compare.toggle(id);
    if (!adding) { compareBusy = false; renderCompareBar(); }
    btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop');
    if (res.full) { say(`Сравнивать можно до ${MAX_COMPARE} товаров. Уберите один, чтобы добавить новый.`, { icon: icons.info, action: 'Открыть', onAction: openCompare }, 'think'); return; }
    if (res.on && !btn.closest('.compare-table')) {
      renderCompareBar({ incoming: id }).then(async () => {
        const slot = $(`.compare-bar .ph[data-id="${id}"]`);
        await fly(img, slot, { cls: 'to-compare', duration: 650 });
        slot?.classList.remove('is-incoming');
        slot?.classList.add('landed');
        compareBar.classList.remove('nudge'); void compareBar.offsetWidth; compareBar.classList.add('nudge');
        if (compare.list().length === 1) mascotSay('Добавьте ещё один товар, и я покажу, чем они отличаются.', 'think');
      });
    }
  }
});

onStoreChange((key) => {
  updateCounters(key);
  if (['cart', 'favs', 'compare'].includes(key)) syncButtons(document, true);
  if (key === 'compare' && !compareBusy) renderCompareBar();
  if (key === 'theme') applyTheme(true);
});

// ───────────────────────── Тема ─────────────────────────
export const THEMES = [
  { id: 'volt', name: 'Вольт', bg: '#e9ecef', ac: '#1f4fe0' },
  { id: 'om', name: 'Ом', bg: '#e8eeea', ac: '#0a7a50' },
  { id: 'amper', name: 'Ампер', bg: '#0e1116', ac: '#38d6f5' },
  { id: 'watt', name: 'Ватт', bg: '#15120d', ac: '#ffb23e' },
  { id: 'tesla', name: 'Тесла', bg: '#120f19', ac: '#b493ff' },
];
// темы прошлых версий сайта
const OLD_THEMES = { light: 'volt', sage: 'volt', sea: 'volt', sand: 'om', dark: 'amper', night: 'amper', graphite: 'amper' };
function currentTheme() {
  let t = theme.get();
  t = OLD_THEMES[t] || t;
  if (THEMES.some((x) => x.id === t)) return t;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'amper' : 'volt';
}
let themeOrigin = null;
function applyTheme(animated = false) {
  const t = currentTheme();
  const root = document.documentElement;
  const set = () => { root.dataset.theme = t; };
  if (animated && document.startViewTransition && !reducedMotion()) {
    // новая тема «растекается» кругом от кнопки
    const { x, y } = themeOrigin || { x: innerWidth - 60, y: 60 };
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add('theme-vt');
    const vt = document.startViewTransition(set);
    vt.ready.then(() => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 650, easing: 'cubic-bezier(.65,0,.35,1)', pseudoElement: '::view-transition-new(root)' },
    ));
    vt.finished.finally(() => root.classList.remove('theme-vt'));
  } else set();
  $$('[data-theme-pick]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.themePick === t));
}

// ─────────────────────── Шапка и подвал ───────────────────────
export const LOGO = '<span class="logo-word">вольт</span><span class="logo-tag" aria-hidden="true">220</span>';

const NAV = [
  ['catalog', 'catalog.html', 'Каталог'],
  ['about', 'about.html', 'О нас'],
  ['admin', 'admin.html', 'Панель', 'admin-only'],
];

// ─────────────── Режим администратора ───────────────
// Если вошли в панель, на всех страницах появляются кнопки «Изменить» и пункт «Панель».
// Класс ставим сразу из sessionStorage (без мигания), потом сверяем с сервером.
export const isAdmin = () => document.documentElement.classList.contains('is-admin');
export function setAdmin(on) {
  document.documentElement.classList.toggle('is-admin', on);
  try { if (on) sessionStorage.setItem('volt:admin', '1'); else sessionStorage.removeItem('volt:admin'); } catch { /* ок */ }
}
function checkAdmin() {
  try { if (sessionStorage.getItem('volt:admin')) document.documentElement.classList.add('is-admin'); } catch { /* ок */ }
  fetch('/api/admin/me').then((r) => r.json()).then((me) => setAdmin(Boolean(me.admin))).catch(() => {});
}

function searchMarkup(id, placeholder = 'Поиск по технике') {
  return `
  <form class="search" role="search" action="catalog.html" data-search>
    <label class="search-field">
      ${icons.search}
      <span class="visually-hidden">Поиск по магазину</span>
      <input id="${id}" name="search" type="search" autocomplete="off" placeholder="${placeholder}"
        role="combobox" aria-expanded="false" aria-controls="${id}-pop" aria-autocomplete="list">
      <button type="button" class="search-clear" aria-label="Очистить">${icons.close}</button>
    </label>
    <div class="search-pop" id="${id}-pop" role="listbox"></div>
  </form>`;
}

function renderHeader(page) {
  const header = document.createElement('header');
  header.className = 'site-header';
  header.innerHTML = `
    <div class="wrap header-row">
      <a href="index.html" class="logo" aria-label="Вольт, на главную">${LOGO}</a>
      <nav class="main-nav" aria-label="Основное меню">
        ${NAV.map(([key, href, label, cls = '']) => `<a href="${href}" class="${cls}" ${page === key ? 'aria-current="page"' : ''}>${label}</a>`).join('')}
      </nav>
      <div class="header-search">${searchMarkup('q-header')}</div>
      <div class="header-actions">
        <div class="view-menu">
          <button class="icon-btn" data-view-toggle aria-expanded="false" aria-label="Вид: тема и анимации" title="Тема и анимации">${icons.palette}</button>
          <div class="view-pop" role="dialog" aria-label="Вид">
            <h4>Тема</h4>
            <div class="swatches">${THEMES.map((x) => `<button type="button" class="swatch" data-theme-pick="${x.id}" aria-pressed="false" style="--sw-bg:${x.bg};--sw-ac:${x.ac}"><i></i>${x.name}</button>`).join('')}</div>
            <label class="switch">Анимации <input type="checkbox" data-motion-switch ${reducedMotion() ? '' : 'checked'}></label>
          </div>
        </div>
        <a class="icon-btn hide-sm" href="catalog.html?fav=1" aria-label="Избранное" title="Избранное">${icons.heart}<span class="count-badge" data-count-of="favs"></span></a>
        <button class="icon-btn hide-sm" data-open-compare aria-label="Сравнение" title="Сравнение">${icons.compare}<span class="count-badge" data-count-of="compare"></span></button>
        <a class="cart-link" href="cart.html" aria-label="Корзина" data-cart-target>${icons.cart}<span class="cart-sum" data-cart-sum></span><span class="count-badge" data-count-of="cart"></span></a>
      </div>
    </div>`;
  document.body.prepend(header);

  // меню «Вид»
  const menu = $('.view-menu', header);
  const toggle = $('[data-view-toggle]', menu);
  const setOpen = (open) => { menu.classList.toggle('is-open', open); toggle.setAttribute('aria-expanded', open); };
  toggle.addEventListener('click', () => setOpen(!menu.classList.contains('is-open')));
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  $$('[data-theme-pick]', menu).forEach((b) => b.addEventListener('click', (e) => {
    themeOrigin = { x: e.clientX, y: e.clientY };
    theme.set(b.dataset.themePick);
  }));
  $('[data-motion-switch]', menu).addEventListener('change', (e) => {
    const value = e.target.checked ? 'on' : 'off';
    document.documentElement.dataset.motion = value;
    try { localStorage.setItem('volt:motion', value); } catch { /* ок */ }
  });

  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const tab = document.createElement('nav');
  tab.className = 'tabbar';
  tab.setAttribute('aria-label', 'Быстрое меню');
  tab.innerHTML = `
    <a href="index.html" ${page === 'home' ? 'aria-current="page"' : ''}>${icons.home}Главная</a>
    <a href="catalog.html" ${page === 'catalog' ? 'aria-current="page"' : ''}>${icons.grid}Каталог</a>
    <button type="button" data-open-search>${icons.search}Поиск</button>
    <a href="catalog.html?fav=1">${icons.heart}Избранное<span class="count-badge" data-count-of="favs"></span></a>
    <a href="cart.html" data-cart-target ${page === 'cart' ? 'aria-current="page"' : ''}>${icons.cart}Корзина<span class="count-badge" data-count-of="cart"></span></a>`;
  document.body.append(tab);

  const sheet = document.createElement('div');
  sheet.className = 'search-sheet';
  sheet.innerHTML = `<div class="search-sheet-row">${searchMarkup('q-mobile', 'Что ищем?')}<button class="icon-btn" data-close-search aria-label="Закрыть">${icons.close}</button></div>`;
  document.body.append(sheet);
  $('[data-open-search]', tab).addEventListener('click', () => { sheet.classList.add('is-open'); $('input', sheet).focus(); });
  $('[data-close-search]', sheet).addEventListener('click', () => sheet.classList.remove('is-open'));
}

function renderFooter() {
  const footer = document.createElement('footer');
  footer.className = 'site-footer';
  footer.innerHTML = `
    <div class="wrap">
      <div class="footer-grid">
        <div class="footer-about">
          <a href="index.html" class="logo">${LOGO}</a>
          <p>Магазин техники в Бишкеке. Смартфоны, ноутбуки, наушники и часы с гарантией.</p>
        </div>
        <div><h4>Каталог</h4><ul>
          <li><a href="catalog.html?category=smartphones">Смартфоны</a></li>
          <li><a href="catalog.html?category=laptops">Ноутбуки</a></li>
          <li><a href="catalog.html?category=audio">Наушники</a></li>
          <li><a href="catalog.html?category=watches">Часы и браслеты</a></li>
        </ul></div>
        <div><h4>Покупателям</h4><ul>
          <li><a href="about.html#faq">Доставка и оплата</a></li>
          <li><a href="about.html#faq">Рассрочка</a></li>
          <li><a href="about.html#faq">Гарантия и возврат</a></li>
          <li><a href="catalog.html?sale=1&amp;sort=discount">Скидки</a></li>
        </ul></div>
        <div><h4>Контакты</h4><ul>
          <li><a href="tel:+996555000000">+996 555 000 000</a></li>
          <li>Бишкек, пр. Чуй, 120</li>
          <li>Ежедневно с 10:00 до 20:00</li>
        </ul></div>
      </div>
      <div class="footer-bottom">
        <span>© ${new Date().getFullYear()} Вольт. Учебный проект AI Mastery</span>
        <a href="about.html#photos">Фото товаров: Wikimedia Commons</a>
        <a href="admin.html" class="footer-staff">${icons.user}<span class="admin-hide">Вход для сотрудников</span><span class="admin-only">Панель управления</span></a>
      </div>
    </div>`;
  $('main').after(footer);
}

// ─────────────────── Поиск с подсказками ───────────────────
const POPULAR = ['наушники с шумоподавлением', 'ноутбук для учёбы', 'iPhone', 'игровой ноутбук', 'часы для Android'];

function highlight(text, query) {
  const safe = esc(text);
  const words = query.trim().split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return safe;
  return safe.replace(new RegExp(`(${words.join('|')})`, 'gi'), '<mark>$1</mark>');
}

export function attachSearch(form) {
  const input = $('input', form);
  const pop = $('.search-pop', form);
  const clear = $('.search-clear', form);
  let active = -1;
  let reqId = 0;

  const open = () => { form.classList.add('is-open'); input.setAttribute('aria-expanded', 'true'); };
  const close = () => { form.classList.remove('is-open'); input.setAttribute('aria-expanded', 'false'); active = -1; };
  const options = () => $$('.pop-item, .pop-all, .pop-chips .chip', pop);

  function showIdle() {
    pop.innerHTML = `
      <div class="pop-title">Часто ищут</div>
      <div class="pop-chips">${POPULAR.map((q) => `<a class="chip" href="catalog.html?search=${encodeURIComponent(q)}">${esc(q)}</a>`).join('')}</div>`;
  }

  const load = debounce(async (q) => {
    const my = ++reqId;
    try {
      const { items, total } = await api.products({ search: q, limit: 6 });
      if (my !== reqId) return;
      if (!items.length) {
        pop.innerHTML = `<div class="pop-empty">По запросу «${esc(q)}» ничего нет. Попробуйте короче: «наушники», «ноутбук», «Samsung».</div>`;
        return;
      }
      pop.innerHTML = items.map((p, i) => `
        <a class="pop-item" style="--i:${i}" role="option" href="product.html?id=${encodeURIComponent(p.slug)}">
          ${photo(p)}
          <span><span class="pop-item-name">${highlight(p.name, q)}</span><span class="pop-item-meta">${esc(p.short)}</span></span>
          <span class="pop-item-price">${fmt(p.price)}</span>
        </a>`).join('') +
        `<a class="pop-all" href="catalog.html?search=${encodeURIComponent(q)}">Все результаты: ${total}</a>`;
      active = -1;
    } catch (err) {
      if (my === reqId) pop.innerHTML = `<div class="pop-empty">${esc(err.message)}</div>`;
    }
  }, 160);

  input.addEventListener('input', () => {
    const q = input.value.trim();
    form.classList.toggle('has-value', !!input.value);
    open();
    if (q.length < 2) { reqId++; showIdle(); } else load(q);
  });
  input.addEventListener('focus', () => { if (input.value.trim().length < 2) showIdle(); open(); });
  input.addEventListener('keydown', (e) => {
    const opts = options();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!opts.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
      opts.forEach((o, i) => o.classList.toggle('is-active', i === active));
      opts[active].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && active >= 0 && opts[active]) {
      e.preventDefault();
      location.href = opts[active].href;
    } else if (e.key === 'Escape') {
      close(); input.blur();
    }
  });
  clear.addEventListener('click', () => { input.value = ''; form.classList.remove('has-value'); showIdle(); input.focus(); });
  form.addEventListener('submit', (e) => { if (!input.value.trim()) e.preventDefault(); });
  document.addEventListener('click', (e) => { if (!form.contains(e.target)) close(); });

  const current = new URLSearchParams(location.search).get('search');
  if (current && form.closest('.site-header, .search-sheet')) { input.value = current; form.classList.add('has-value'); }
}

document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey) return;
  if (/input|textarea|select/i.test(document.activeElement?.tagName)) return;
  const input = $$('[data-search] input').find((i) => i.offsetParent !== null);
  if (input) { e.preventDefault(); input.focus(); }
});

// ───────── Плавающий «бегунок» для вкладок и переключателей ─────────
export function moveIndicator(indicator, target) {
  if (!indicator || !target) return;
  indicator.style.setProperty('--x', `${target.offsetLeft}px`);
  indicator.style.setProperty('--w', `${target.offsetWidth}px`);
}

// ─────────────────────── Сравнение ───────────────────────
let compareBar;
let compareBusy = false;
async function renderCompareBar({ incoming = null } = {}) {
  if (!compareBar) {
    compareBar = document.createElement('div');
    compareBar.className = 'compare-bar';
    compareBar.hidden = true;
    compareBar.setAttribute('aria-live', 'polite');
    document.body.append(compareBar);
    compareBar.addEventListener('click', (e) => {
      if (e.target.closest('[data-open-compare]')) openCompare();
      if (e.target.closest('[data-clear-compare]')) compare.clear();
    });
  }
  const ids = compare.list();
  if (!ids.length) { compareBar.hidden = true; compareBusy = false; return; }
  try {
    const { items } = await api.byIds(ids);
    const ordered = ids.map((id) => items.find((p) => p.id === id)).filter(Boolean);
    compareBar.innerHTML = `
      <div class="thumbs">${ordered.map((p) => photo(p).replace('class="ph ', `data-id="${p.id}" class="ph ${p.id === incoming ? 'is-incoming ' : ''}`)).join('')}</div>
      <b>Сравнение: ${ids.length} из ${MAX_COMPARE}</b>
      <button class="btn btn-primary" data-open-compare ${ids.length < 2 ? 'disabled' : ''}>${ids.length < 2 ? 'Выберите ещё' : 'Сравнить'}</button>
      <button class="icon-btn" data-clear-compare aria-label="Очистить сравнение" title="Очистить">${icons.close}</button>`;
    compareBar.hidden = false;
    if (incoming) await new Promise((r) => setTimeout(r, 380)); // ждём, пока панель выедет
  } catch { compareBar.hidden = true; }
  compareBusy = false;
}

export async function openCompare() {
  const ids = compare.list();
  let dlg = $('#compare-dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'compare-dialog';
    dlg.className = 'modal';
    document.body.append(dlg);
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  }
  if (!ids.length) {
    dlg.innerHTML = `<div class="modal-card"><div class="modal-head"><h2>Сравнение</h2><button class="icon-btn" data-close aria-label="Закрыть">${icons.close}</button></div>
      <div class="empty"><h3>Пока нечего сравнивать</h3><p>Нажмите значок сравнения у двух–четырёх товаров.</p><a class="btn btn-primary" href="catalog.html">Открыть каталог</a></div></div>`;
  } else {
    const { items } = await api.byIds(ids);
    const ordered = ids.map((id) => items.find((p) => p.id === id)).filter(Boolean);
    const keys = [...new Set(ordered.flatMap((p) => Object.keys(p.specs)))];
    const many = ordered.length > 1;
    const minPrice = Math.min(...ordered.map((p) => p.price));
    const maxRating = Math.max(...ordered.map((p) => p.rating));
    let r = 0;
    const row = (label, cells, diff) => `<tr class="${diff ? 'is-diff' : ''}" style="--r:${r++}"><th scope="row">${label}</th>${cells}</tr>`;
    const rows = [
      row('Цена', ordered.map((p) => `<td class="${many && p.price === minPrice ? 'best' : ''}">${fmt(p.price)}</td>`).join(''), true),
      row('Рейтинг', ordered.map((p) => `<td class="${many && p.rating === maxRating ? 'best' : ''}">${p.rating.toFixed(1).replace('.', ',')}</td>`).join(''), true),
      row('Наличие', ordered.map((p) => `<td>${stockInfo(p.stock).text}</td>`).join(''), false),
      ...keys.map((k) => {
        const vals = ordered.map((p) => p.specs[k] ?? '—');
        return row(esc(k), vals.map((v) => `<td>${esc(v)}</td>`).join(''), new Set(vals).size > 1);
      }),
    ].join('');
    dlg.innerHTML = `
      <div class="modal-card">
        <div class="modal-head">
          <h2>Сравнение</h2>
          <div class="compare-tools">
            <label class="switch">Только различия <input type="checkbox" data-only-diff></label>
            <button class="icon-btn" data-close aria-label="Закрыть">${icons.close}</button>
          </div>
        </div>
        <div class="compare-scroll" id="compare-scroll">
          <table class="compare-table">
            <thead><tr><td></td>${ordered.map((p, c) => `
              <td class="col-in" style="--c:${c}" data-col="${p.id}">${photo(p)}<a class="p-link" href="product.html?id=${encodeURIComponent(p.slug)}">${esc(p.name)}</a>
                <div style="display:flex;gap:4px;margin-top:10px;align-items:center">
                  ${p.stock > 0 ? `<button class="btn btn-line" style="height:34px;font-size:13px;padding:0 10px" data-action="cart" data-id="${p.id}">${icons.cart}<span>В корзину</span></button>` : ''}
                  <button class="btn btn-quiet" style="height:34px;font-size:13px" data-remove-compare="${p.id}">Убрать</button>
                </div></td>`).join('')}</tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <p class="form-note" style="margin-top:12px">Жёлтым подсвечены строки, где товары отличаются. Зелёным — лучшая цена и рейтинг.</p>
      </div>`;
    rail($('#compare-scroll', dlg), { snapItems: false });
    $('[data-only-diff]', dlg).addEventListener('change', (e) => {
      const only = e.target.checked;
      $$('tbody tr:not(.is-diff)', dlg).forEach((tr, i) => {
        if (only) {
          tr.style.setProperty('--r', 0);
          tr.classList.add('is-leaving');
          setTimeout(() => { tr.hidden = true; tr.classList.remove('is-leaving'); }, 250);
        } else {
          tr.hidden = false;
          tr.style.setProperty('--r', i);
          tr.style.animation = 'none'; void tr.offsetWidth; tr.style.animation = '';
        }
      });
    });
    $$('[data-remove-compare]', dlg).forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.removeCompare;
      const idx = [...$$('thead td', dlg)].findIndex((td) => td.dataset.col === id);
      $$('tr', dlg).forEach((tr) => tr.children[idx]?.classList.add('compare-col-out'));
      setTimeout(() => { compare.remove(Number(id)); openCompare(); }, 240);
    }));
    syncButtons(dlg);
  }
  $('[data-close]', dlg).addEventListener('click', () => dlg.close());
  if (!dlg.open) dlg.showModal();
}

// ───────────────────────── Запуск ─────────────────────────
export function initPage(page) {
  checkAdmin();
  $$('[data-icon]').forEach((el) => { el.innerHTML = icons[el.dataset.icon] || ''; });
  renderHeader(page);
  renderFooter();
  applyTheme();
  $$('[data-search]').forEach(attachSearch);
  document.addEventListener('click', (e) => { if (e.target.closest('.header-actions [data-open-compare]')) openCompare(); });
  initMascot({ fmt, getSum: cartSum, free: 5000, page, openCompare });
  initFx();
  updateCounters();
  renderCompareBar();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme());
}
