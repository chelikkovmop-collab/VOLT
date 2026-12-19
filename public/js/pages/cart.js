// Корзина и оформление заказа.
// В браузере хранятся только id и количество; цены и наличие берём с сервера,
// а итоговую сумму сервер пересчитывает сам при оформлении.
import { api } from '../api.js';
import { icons } from '../icons.js';
import { cart, draft, onStoreChange, MAX_QTY } from '../store.js';
import { initPage, $, $$, esc, fmt, plural, monthly, photo, productCard, syncButtons, toast, deliveryText, pickupText, mascotSVG, confetti } from '../ui.js';
import { mascotSay } from '../mascot.js';
import { swipeToDelete } from '../drag.js';

initPage('cart');

const root = $('#cart-root');
let products = new Map();
let config;
const SLOTS = ['10:00–14:00', '14:00–18:00', '18:00–20:00'];
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
let formState = { delivery: 'pickup', payment: 'cash', ...draft.get() };
let submitting = false;

const crumbs = `<nav class="crumbs" aria-label="Навигация"><a href="index.html">Главная</a><span aria-hidden="true">/</span><span>Корзина</span></nav>`;

async function loadProducts() {
  const ids = cart.items().map((i) => i.id);
  const { items } = await api.byIds(ids);
  products = new Map(items.map((p) => [p.id, p]));
  // убираем товары, которых больше нет в базе
  cart.items().forEach((i) => { if (!products.has(i.id)) cart.remove(i.id); });
}

let lastDir = null;
function lines() {
  const d = lastDir;
  return cart.items().map((i) => ({ ...i, p: products.get(i.id), dir: d && d.id === i.id ? d.dir : 0 })).filter((l) => l.p);
}

function totals() {
  const ls = lines();
  const count = ls.reduce((s, l) => s + l.qty, 0);
  const subtotal = ls.reduce((s, l) => s + l.p.price * l.qty, 0);
  const oldTotal = ls.reduce((s, l) => s + (l.p.old_price || l.p.price) * l.qty, 0);
  const fee = formState.delivery === 'courier' && subtotal < config.freeDeliveryFrom ? config.courierPrice : 0;
  return { count, subtotal, saving: oldTotal - subtotal, fee, total: subtotal + fee };
}

async function renderEmpty() {
  root.innerHTML = `${crumbs}
    <div class="empty" style="margin-top:8px">
      <div class="mascot-inline">${mascotSVG('sleepy', .1)}</div>
      <h1 style="font-size:30px;margin-bottom:8px">Корзина пуста</h1>
      <p>Добавьте что-нибудь из каталога. Корзина сохранится, даже если закрыть вкладку.</p>
      <a class="btn btn-primary" href="catalog.html">Открыть каталог</a>
    </div>
    <section class="section"><div class="section-head"><div><h2>Чаще всего покупают</h2></div></div><div class="grid" id="suggest"></div></section>`;
  try {
    const { items } = await api.products({ sort: 'popular', limit: 4 });
    $('#suggest').innerHTML = items.map(productCard).join('');
    syncButtons($('#suggest'));
  } catch { /* не критично */ }
}

function lineHtml(l) {
  const { p, qty } = l;
  const max = Math.min(MAX_QTY, p.stock);
  const over = qty > p.stock;
  return `
    <article class="line" data-line="${p.id}">
      <a href="product.html?id=${encodeURIComponent(p.slug)}" tabindex="-1">${photo(p)}</a>
      <div>
        <a class="line-name" href="product.html?id=${encodeURIComponent(p.slug)}">${esc(p.name)}</a>
        <div class="line-meta">${fmt(p.price)} за шт.${p.old_price ? `, было ${fmt(p.old_price)}` : ''}</div>
        ${over ? `<div class="line-warn">${p.stock ? `В наличии только ${p.stock} шт.` : 'Закончился на складе'}</div>` : ''}
        <div class="line-controls">
          <div class="stepper sm" aria-label="Количество">
            <button type="button" data-dec="${p.id}" aria-label="Меньше" ${qty <= 1 ? 'disabled' : ''}>${icons.minus}</button>
            <output><span class="${l.dir > 0 ? 'up' : l.dir < 0 ? 'down' : ''}">${qty}</span></output>
            <button type="button" data-inc="${p.id}" aria-label="Больше" ${qty >= max ? 'disabled' : ''}>${icons.plus}</button>
          </div>
          <button class="line-remove" data-remove="${p.id}">Удалить</button>
        </div>
      </div>
      <div class="line-total">${fmt(p.price * qty)}</div>
    </article>`;
}

function summaryHtml() {
  const t = totals();
  const left = config.freeDeliveryFrom - t.subtotal;
  const pct = Math.min(100, (t.subtotal / config.freeDeliveryFrom) * 100);
  return `
    <div>
      <div class="sum-row"><span>Товары, ${t.count} шт.</span><span>${fmt(t.subtotal)}</span></div>
      ${t.saving > 0 ? `<div class="sum-row"><span>Скидка</span><span>−${fmt(t.saving)}</span></div>` : ''}
      <div class="sum-row"><span>Доставка</span><span>${formState.delivery === 'pickup' ? 'Самовывоз, бесплатно' : t.fee ? fmt(t.fee) : 'Бесплатно'}</span></div>
      <div class="sum-row sum-total"><span>К оплате</span><span class="price">${fmt(t.total)}</span></div>
      <div class="monthly" style="margin-top:6px">или <b>${fmt(monthly(t.total, 12))}</b> в месяц в рассрочку на 12 месяцев</div>
      <div class="progress ${left <= 0 ? 'is-done' : ''}">
        ${left > 0 ? `Добавьте товаров ещё на ${fmt(left)} для бесплатной доставки курьером` : 'Доставка курьером будет бесплатной'}
        <div class="progress-bar" style="--p-pct:${pct}%"><i style="--p:${pct / 100}"></i></div>
      </div>
    </div>`;
}

function formHtml() {
  const f = formState;
  return `
    <form class="form" id="order-form" novalidate>
      <h2>Оформление</h2>
      <div class="form-error" id="form-error" role="alert"></div>
      <div class="field" data-field="name">
        <label for="f-name">Имя и фамилия</label>
        <input class="input" id="f-name" name="name" autocomplete="name" placeholder="Айбек Асанов" value="${esc(f.name || '')}" required>
        <div class="error"></div>
      </div>
      <div class="field" data-field="phone">
        <label for="f-phone">Телефон</label>
        <input class="input" id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+996 555 123 456" value="${esc(f.phone || '')}" required>
        <div class="hint">Позвоним, чтобы подтвердить заказ</div>
        <div class="error"></div>
      </div>
      <div class="field" data-field="delivery">
        <span class="label">Как получить</span>
        <div class="options two">
          <label class="option"><input type="radio" name="delivery" value="pickup" ${f.delivery === 'pickup' ? 'checked' : ''}><span class="option-box"><span><b>Самовывоз</b><small>${cap(pickupText(config.orderCutoffHour).text)}, пр. Чуй, 120. Бесплатно</small></span></span></label>
          <label class="option"><input type="radio" name="delivery" value="courier" ${f.delivery === 'courier' ? 'checked' : ''}><span class="option-box"><span><b>Курьером</b><small>${deliveryText(config.orderCutoffHour)}</small></span></span></label>
        </div>
      </div>
      <div class="field" data-field="address" ${f.delivery === 'courier' ? '' : 'hidden'}>
        <label for="f-address">Адрес в Бишкеке</label>
        <input class="input" id="f-address" name="address" autocomplete="street-address" placeholder="Улица, дом, квартира" value="${esc(f.address || '')}">
        <div class="error"></div>
        <span class="label slot-label">Когда удобно принять курьера</span>
        <div class="options three slots">
          ${SLOTS.map((x) => `<label class="option"><input type="radio" name="slot" value="${x}" ${(f.slot || SLOTS[0]) === x ? 'checked' : ''}><span class="option-box"><span><b>${x.replace('–', ' – ')}</b></span></span></label>`).join('')}
        </div>
      </div>
      <div class="field" data-field="payment">
        <span class="label">Оплата</span>
        <div class="options three">
          <label class="option"><input type="radio" name="payment" value="cash" ${f.payment === 'cash' ? 'checked' : ''}><span class="option-box"><span><b>Наличными</b><small>при получении</small></span></span></label>
          <label class="option"><input type="radio" name="payment" value="card" ${f.payment === 'card' ? 'checked' : ''}><span class="option-box"><span><b>Картой</b><small>при получении</small></span></span></label>
          <label class="option"><input type="radio" name="payment" value="installment" ${f.payment === 'installment' ? 'checked' : ''}><span class="option-box"><span><b>Рассрочка 0%</b><small>через банк</small></span></span></label>
        </div>
        <p class="hint pay-hint" ${f.payment === 'installment' ? '' : 'hidden'}>Рассрочку оформляет банк-партнёр по паспорту, без первого взноса. Менеджер перезвонит, пришлёт ссылку на заявку, и мы привезём или выдадим товар после одобрения банка (обычно 15 минут).</p>
      </div>
      <div class="field">
        <label for="f-comment">Комментарий <span style="font-weight:500;color:var(--muted)">(необязательно)</span></label>
        <textarea class="input" id="f-comment" name="comment" maxlength="500" placeholder="Удобное время, подъезд, этаж">${esc(f.comment || '')}</textarea>
      </div>
      <button class="btn btn-primary btn-lg btn-block" type="submit" id="submit">Оформить заказ</button>
      <p class="form-note">Предоплата не нужна. Имя и телефон нужны только чтобы связаться с вами по заказу.</p>
    </form>`;
}

function render() {
  const ls = lines();
  if (!ls.length) return renderEmpty();
  const t = totals();
  root.innerHTML = `${crumbs}
    <div class="page-head"><div><h1>Корзина</h1><p>${t.count} ${plural(t.count, ['товар', 'товара', 'товаров'])} на ${fmt(t.subtotal)}</p></div>
      <button class="line-remove" id="clear-cart">Очистить корзину</button></div>
    <div class="cart-layout">
      <div class="lines intro" id="lines">${ls.map(lineHtml).join('')}</div>
      <aside class="summary">
        <div id="summary">${summaryHtml()}</div>
        ${formHtml()}
      </aside>
    </div>`;
  shownTotal = totals().total;
  bindForm();
  attachSwipes();
}

// плавно «докручивает» сумму до нового значения
let shownTotal = null;
function tweenTotal() {
  const el = $('.sum-total .price');
  if (!el) return;
  const to = totals().total;
  const from = shownTotal ?? to;
  shownTotal = to;
  if (from === to || window.voltReduced()) { el.textContent = fmt(to); return; }
  const start = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - start) / 450);
    const e = 1 - (1 - k) ** 3;
    el.textContent = fmt(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  el.textContent = fmt(from);
  requestAnimationFrame(step);
}

// обновляет только цифры, не трогая форму
function refresh() {
  const ls = lines();
  if (!ls.length) return render();
  $('#lines').classList.remove('intro');
  $('#lines').innerHTML = ls.map(lineHtml).join('');
  attachSwipes();
  lastDir = null;
  $('#summary').innerHTML = summaryHtml();
  tweenTotal();
  const t = totals();
  $('.page-head p').textContent = `${t.count} ${plural(t.count, ['товар', 'товара', 'товаров'])} на ${fmt(t.subtotal)}`;
}

function removeLine(id) {
  const before = cart.items();
  const name = products.get(id)?.name || 'Товар';
  cart.remove(id);
  toast(`«${name}» удалён`, { icon: icons.trash, action: 'Вернуть', onAction: () => cart.restore(before), timeout: 5000 });
}

// строку можно смахнуть влево, чтобы удалить
function attachSwipes() {
  $$('.line[data-line]').forEach((row) => swipeToDelete(row, () => removeLine(Number(row.dataset.line))));
}

// ── действия со строками корзины ──
root.addEventListener('click', (e) => {
  const inc = e.target.closest('[data-inc]');
  const dec = e.target.closest('[data-dec]');
  const rm = e.target.closest('[data-remove]');
  if (inc) { const id = Number(inc.dataset.inc); lastDir = { id, dir: 1 }; cart.set(id, cart.qty(id) + 1); }
  if (dec) { const id = Number(dec.dataset.dec); lastDir = { id, dir: -1 }; cart.set(id, Math.max(1, cart.qty(id) - 1)); }
  if (rm) {
    rm.closest('.line').classList.add('is-removing');
    setTimeout(() => removeLine(Number(rm.dataset.remove)), 220);
  }
  if (e.target.closest('#clear-cart')) {
    const before = cart.items();
    cart.clear();
    toast('Корзина очищена', { icon: icons.trash, action: 'Вернуть', onAction: () => cart.restore(before), timeout: 6000 });
  }
});

onStoreChange(async (key) => {
  if (key !== 'cart' || submitting || !config) return;
  if (cart.items().some((i) => !products.has(i.id))) await loadProducts();
  if ($('#lines')) refresh(); else render();
});

// ── форма ──
function formatPhone(value) {
  let d = value.replace(/\D/g, '');
  if (d.startsWith('0')) d = `996${d.slice(1)}`;
  if (d && !d.startsWith('996')) d = `996${d}`;
  d = d.slice(0, 12);
  const parts = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9), d.slice(9, 12)].filter(Boolean);
  return parts.length ? `+${parts.join(' ')}` : '';
}

function setError(name, message) {
  const field = $(`[data-field="${name}"]`);
  if (!field) return;
  field.classList.toggle('has-error', !!message);
  const box = $('.error', field);
  if (box) box.textContent = message || '';
}

function validate(data) {
  const errors = {};
  if (data.name.trim().length < 2) errors.name = 'Как к вам обращаться?';
  const digits = data.phone.replace(/\D/g, '');
  if (digits.length !== 12) errors.phone = 'Номер в формате +996 555 123 456';
  if (data.delivery === 'courier' && data.address.trim().length < 5) errors.address = 'Укажите улицу и дом';
  return errors;
}

function bindForm() {
  const form = $('#order-form');
  const save = () => {
    const fd = new FormData(form);
    formState = Object.fromEntries(fd.entries());
    const { comment, ...toKeep } = formState;
    draft.set(toKeep); // запоминаем имя и телефон для следующего заказа
  };
  form.phone.addEventListener('input', () => {
    form.phone.value = formatPhone(form.phone.value);
  });
  form.addEventListener('input', (e) => { save(); setError(e.target.name, ''); });
  form.addEventListener('change', (e) => {
    save();
    if (e.target.name === 'delivery') {
      const addr = $('[data-field="address"]');
      addr.hidden = formState.delivery !== 'courier';
      if (!addr.hidden) { addr.classList.remove('reveal'); void addr.offsetWidth; addr.classList.add('reveal'); }
      $('#summary').innerHTML = summaryHtml();
      tweenTotal();
    }
    if (e.target.name === 'payment') $('.pay-hint').hidden = formState.payment !== 'installment';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    save();
    $('#form-error').textContent = '';
    const errors = validate(formState);
    ['name', 'phone', 'address'].forEach((n) => setError(n, errors[n]));
    if (Object.keys(errors).length) {
      form.querySelector(`[name="${Object.keys(errors)[0]}"]`).focus();
      return;
    }
    const btn = $('#submit');
    btn.classList.add('is-loading');
    btn.firstChild.textContent = 'Оформляем';
    submitting = true;
    try {
      const order = await api.createOrder({ ...formState, slot: formState.delivery === 'courier' ? (formState.slot || SLOTS[0]) : undefined, items: cart.items() });
      cart.clear();
      renderSuccess(order);
    } catch (err) {
      submitting = false;
      btn.classList.remove('is-loading');
      btn.textContent = 'Оформить заказ';
      if (err.details) Object.entries(err.details).forEach(([k, v]) => setError(k, v));
      $('#form-error').textContent = err.message;
      // если что-то закончилось — обновим наличие
      if (err.status === 409) { await loadProducts(); refresh(); }
    }
  });
}

function renderSuccess(order) {
  const name = (formState.name || '').trim().split(' ')[0];
  const when = (iso) => new Date(iso).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  root.innerHTML = `${crumbs}
    <div class="success">
      <div class="mascot-inline" id="party">${mascotSVG('party', 1)}</div>
      <h1>Заказ оформлен${name ? `, ${esc(name)}` : ''}</h1>
      <div class="receipt-num">${esc(order.number)}</div>
      <div class="terms">
        <div><span>Позвоним до</span><span><b>${when(order.callbackBy)}</b>, чтобы подтвердить заказ</span></div>
        <div><span>${formState.delivery === 'courier' ? 'Привезём' : 'Заберите до'}</span><span><b>${formState.delivery === 'courier' ? `${new Date(order.readyBy).toLocaleDateString('ru-RU', { timeZone: 'Asia/Bishkek', day: 'numeric', month: 'long' })}, ${esc(order.slot || formState.slot || SLOTS[0])}` : when(order.readyBy)}</b>${formState.delivery === 'courier' ? '' : ', пр. Чуй, 120'}</span></div>
        <div><span>К оплате</span><span><b>${fmt(order.total)}</b> при получении</span></div>
      </div>
      <p>Номер заказа пригодится, если захотите что-то уточнить по телефону.</p>
      <a class="btn btn-primary" href="catalog.html">Вернуться в каталог</a>
    </div>`;
  window.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => confetti($('#party')), 350);
  mascotSay(`Заказ ${order.number} принят. Скоро вам позвонят!`, 'party', { hold: 6000 });
}

// ── старт ──
(async () => {
  try {
    config = await api.config();
    if (!cart.items().length) return renderEmpty();
    await loadProducts();
    render();
  } catch (err) {
    root.innerHTML = `${crumbs}<div class="empty"><h3>Не получилось загрузить корзину</h3><p>${esc(err.message)}</p><button class="btn btn-primary" onclick="location.reload()">Обновить</button></div>`;
  }
})();
