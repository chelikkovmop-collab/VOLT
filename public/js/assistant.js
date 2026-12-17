// Чат с Вольтиком: ИИ-помощник подбирает технику из каталога и подсказывает по сайту.
// Ответы приходят с сервера (/api/assistant), сам ключ Gemini хранится только на сервере.
import { icons } from './icons.js';
import { compare, onStoreChange, MAX_COMPARE } from './store.js';

const KEY = 'volt:chat';
const SUGGEST = {
  home: ['Подбери ноутбук для учёбы до 60 000', 'Какие наушники с шумоподавлением есть?', 'Что подарить до 10 000 сом?'],
  catalog: ['Помоги выбрать, я запутался', 'Что лучше для игр?', 'Как сравнить товары?'],
  product: ['Чем этот товар лучше похожих?', 'Есть похожий, но дешевле?', 'Как купить в рассрочку?'],
  cart: ['Когда привезут заказ?', 'Что докупить к заказу?', 'Как оплатить в рассрочку?'],
  about: ['Где вы находитесь?', 'Какая гарантия на технику?', 'Подбери смартфон с хорошей камерой'],
};

let panel; let log; let input; let sendBtn; let ctx; let busy = false;
let messages = [];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => `${Math.round(n).toLocaleString('ru-RU')} сом`;
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(messages.slice(-30))); } catch { /* ок */ } };

function pageInfo() {
  const product = ctx.page === 'product' ? new URLSearchParams(location.search).get('id') : null;
  const names = { home: 'главная', catalog: 'каталог', product: 'страница товара', cart: 'корзина', about: 'о магазине' };
  return { name: names[ctx.page] || ctx.page, product, compare: compare.list() };
}

function productCard(p) {
  const inCmp = compare.has(p.id);
  return `
    <div class="vchat-prod">
      <a href="product.html?id=${encodeURIComponent(p.slug)}" class="vchat-ph"><img src="${esc(p.image)}" alt="" loading="lazy" ${p.photo_focus ? `style="object-position:${esc(p.photo_focus)}"` : ''}></a>
      <div class="vchat-pinfo">
        <a href="product.html?id=${encodeURIComponent(p.slug)}">${esc(p.name)}</a>
        <span><b>${fmt(p.price)}</b>${p.old_price ? ` <s>${fmt(p.old_price)}</s>` : ''}${p.stock > 0 ? '' : ' <em>нет в наличии</em>'}</span>
      </div>
      <button type="button" class="vchat-cmp" data-cmp="${p.id}" aria-pressed="${inCmp}" title="${inCmp ? 'Убрать из сравнения' : 'Добавить в сравнение'}">${icons.compare}</button>
    </div>`;
}

function renderMessage(m) {
  if (m.role === 'user') return `<div class="vmsg is-user"><p>${esc(m.text)}</p></div>`;
  return `
    <div class="vmsg is-bot${m.error ? ' is-error' : ''}">
      <p>${esc(m.text)}</p>
      ${m.products?.length ? `<div class="vchat-prods">${m.products.map(productCard).join('')}</div>` : ''}
      ${m.compare ? `<button type="button" class="btn btn-line btn-sm vchat-compare" data-compare-all="${m.products.map((p) => p.id).join(',')}">${icons.compare}Сравнить таблицей</button>` : ''}
    </div>`;
}

function render() {
  const hello = `<div class="vmsg is-bot"><p>Привет! Я Вольтик. Расскажите, что ищете и для чего, а я подберу технику из нашего магазина и объясню, что лучше. Ещё могу подсказать, как работают сравнение, рассрочка и доставка.</p></div>`;
  log.innerHTML = hello + messages.map(renderMessage).join('');
  const sug = $('.vchat-sugg');
  sug.innerHTML = messages.length ? '' : (SUGGEST[ctx.page] || SUGGEST.home).map((t) => `<button type="button" class="chip">${esc(t)}</button>`).join('');
  log.scrollTop = log.scrollHeight;
}
const $ = (s) => panel.querySelector(s);

async function send(text) {
  text = text.trim();
  if (!text || busy) return;
  busy = true;
  messages.push({ role: 'user', text });
  render();
  input.value = '';
  autosize();
  sendBtn.disabled = true;
  log.insertAdjacentHTML('beforeend', '<div class="vmsg is-bot is-typing" aria-label="Вольтик печатает"><i></i><i></i><i></i></div>');
  log.scrollTop = log.scrollHeight;
  ctx.mood?.('think', 30000);
  try {
    const res = await fetch('/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: messages.filter((m) => !m.error).map(({ role, text: t }) => ({ role, text: t })), page: pageInfo() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Не получилось получить ответ');
    messages.push({ role: 'assistant', text: data.text, products: data.products || [], compare: data.compare });
    ctx.mood?.(data.products?.length ? 'happy' : 'idle', 2500);
  } catch (err) {
    messages.push({ role: 'assistant', text: err.message === 'Failed to fetch' ? 'Нет связи с сервером. Проверьте интернет и попробуйте снова.' : err.message, error: true });
    ctx.mood?.('sleepy', 2500);
  }
  busy = false;
  sendBtn.disabled = !input.value.trim();
  save();
  render();
  input.focus();
}

function autosize() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
}

function build() {
  panel = document.createElement('section');
  panel.className = 'vchat';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Вольтик, помощник по технике');
  panel.innerHTML = `
    <header class="vchat-head">
      <span class="vchat-ava">${ctx.avatar}</span>
      <div><b>Вольтик</b><small>Подберу технику и подскажу по сайту</small></div>
      <button type="button" class="vchat-icon" data-reset title="Начать заново" aria-label="Начать заново">${icons.refresh}</button>
      <button type="button" class="vchat-icon" data-close title="Закрыть" aria-label="Закрыть">${icons.close}</button>
    </header>
    <div class="vchat-log"></div>
    <div class="vchat-sugg"></div>
    <form class="vchat-form">
      <textarea rows="1" maxlength="800" placeholder="Например: нужен ноутбук для учёбы до 60 000" aria-label="Ваш вопрос"></textarea>
      <button type="submit" class="vchat-send" aria-label="Отправить" disabled>${icons.send}</button>
    </form>
    <p class="vchat-note">Ответы пишет ИИ и может ошибаться. Цены и наличие проверяйте в карточке.</p>`;
  document.body.append(panel);
  log = $('.vchat-log');
  input = $('textarea');
  sendBtn = $('.vchat-send');

  $('.vchat-form').addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });
  input.addEventListener('input', () => { sendBtn.disabled = !input.value.trim() || busy; autosize(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input.value); } });
  $('.vchat-sugg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) send(b.textContent); });
  $('[data-close]').addEventListener('click', () => toggleChat(false));
  $('[data-reset]').addEventListener('click', () => { messages = []; save(); render(); input.focus(); });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleChat(false); });

  log.addEventListener('click', async (e) => {
    const one = e.target.closest('[data-cmp]');
    if (one) {
      const r = compare.toggle(Number(one.dataset.cmp));
      if (r.full) ctx.say?.(`В сравнении уже ${MAX_COMPARE} товара. Уберите один, чтобы добавить новый.`, 'think');
      return;
    }
    const all = e.target.closest('[data-compare-all]');
    if (all) {
      const ids = all.dataset.compareAll.split(',').map(Number);
      for (const id of compare.list()) if (!ids.includes(id)) compare.remove(id);
      for (const id of ids) if (!compare.has(id)) compare.toggle(id);
      toggleChat(false);
      ctx.openCompare?.();
    }
  });
  // кнопки ⇄ в чате следят за сравнением на всём сайте
  onStoreChange((key) => {
    if (key !== 'compare' || !panel) return;
    panel.querySelectorAll('[data-cmp]').forEach((b) => b.setAttribute('aria-pressed', String(compare.has(Number(b.dataset.cmp)))));
  });

  try { messages = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch { messages = []; }
  render();
}

export function isChatOpen() { return panel?.classList.contains('is-open'); }

export function toggleChat(open = !isChatOpen()) {
  if (!panel) build();
  panel.classList.toggle('is-open', open);
  panel.classList.toggle('on-left', Boolean(ctx.dock?.classList.contains('on-left')));
  ctx.dock?.classList.toggle('is-chatting', open);
  if (open) { render(); setTimeout(() => input.focus(), 120); }
}

/** Подготовить чат. ctx: { page, avatar, dock, mood(m, ms), say(text, mood), openCompare() } */
export function initAssistant(options) {
  ctx = options;
}
