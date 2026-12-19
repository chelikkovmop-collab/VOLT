// Страница товара: product.html?id=<slug или id>
import { api } from '../api.js';
import { icons } from '../icons.js';
import { cart, recent, MAX_QTY } from '../store.js';
import { rail } from '../drag.js';
import {
  initPage, $, $$, esc, fmt, monthly, plural, tags, ratingLong as rating, stockInfo, photo,
  productCard, highlights, syncButtons, deliveryText, toast, moveIndicator, magnifier, splitWords,
  pickupText,
} from '../ui.js';

initPage('product');

const root = $('#product-root');
const key = new URLSearchParams(location.search).get('id');


// Ссылка в WhatsApp магазина с уже написанным вопросом про товар
function askLink(p) {
  const text = p.stock > 0
    ? `Здравствуйте! Вопрос про ${p.name} за ${fmt(p.price)}: `
    : `Здравствуйте! Когда появится ${p.name}?`;
  return `https://wa.me/996555000000?text=${encodeURIComponent(text)}`;
}

function notFound() {
  root.innerHTML = `
    <div class="empty" style="margin-top:40px">
      <h1 style="font-size:30px;margin-bottom:8px">Товар не найден</h1>
      <p>Возможно, его убрали из каталога или в ссылке опечатка.</p>
      <a class="btn btn-primary" href="catalog.html">Открыть каталог</a>
    </div>`;
}

async function main() {
  if (!key) return notFound();
  let data;
  try {
    data = await api.product(key);
  } catch (err) {
    if (err.status === 404) return notFound();
    root.innerHTML = `<div class="empty" style="margin-top:40px"><h3>Не получилось загрузить товар</h3><p>${esc(err.message)}</p><button class="btn btn-primary" onclick="location.reload()">Обновить</button></div>`;
    return;
  }
  const config = await api.config().catch(() => ({ installmentMonths: [3, 6, 12], orderCutoffHour: 18, freeDeliveryFrom: 5000, courierPrice: 200 }));
  const { product: p, category, related } = data;
  recent.push(p.id);
  document.title = `${p.name} — Вольт`;

  const s = stockInfo(p.stock);
  const specs = Object.entries(p.specs);
  const months = config.installmentMonths;
  let plan = months[months.length - 1];
  let qty = cart.has(p.id) ? Math.min(cart.qty(p.id), Math.max(1, p.stock)) : 1;
  const maxQty = Math.max(1, Math.min(MAX_QTY, p.stock));
  const courier = p.price >= config.freeDeliveryFrom ? 'бесплатно' : `${fmt(config.courierPrice)}, от ${fmt(config.freeDeliveryFrom)} бесплатно`;

  root.innerHTML = `
    <nav class="crumbs" aria-label="Навигация">
      <a href="index.html">Главная</a><span aria-hidden="true">/</span>
      <a href="catalog.html">Каталог</a><span aria-hidden="true">/</span>
      <a href="catalog.html?category=${category.slug}">${esc(category.name)}</a>
    </nav>

    <div class="product">
      <div class="gallery">
        ${tags(p)}
        ${photo(p, '', { eager: true })}
        ${p.photo_page ? `<p class="credit">Фото: <a href="${p.photo_page}" target="_blank" rel="noopener">${p.photo_author ? esc(p.photo_author) : 'Wikimedia Commons'}</a></p>`
          : p.photo_author ? `<p class="credit">Фото: ${esc(p.photo_author)}</p>` : ''}
        <nav class="sib-nav" id="sib-nav" aria-label="Другие товары в категории" hidden></nav>
      </div>

      <div>
        <div class="p-brand">${esc(p.brand)}</div>
        <h1 class="p-name">${esc(p.name)}</h1>
        <a class="btn btn-line btn-sm admin-only p-admin-edit" href="admin.html#edit=${p.id}">${icons.edit}Изменить товар</a>
        ${highlights(p, 'hl-lg')}
        <div class="p-meta">
          ${rating(p)}
          <span class="stock ${s.cls}">${p.stock > 5 ? `В наличии ${p.stock} шт.` : s.text}</span>
        </div>

        <div class="p-specs">
          ${specs.slice(0, 4).map(([k, v]) => `<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join('')}
        </div>

        <div class="buy">
          <div class="price-row">
            <span class="price">${fmt(p.price)}</span>
            ${p.old_price ? `<span class="price-old">${fmt(p.old_price)}</span><span class="saving">−${fmt(p.old_price - p.price)}</span>` : ''}
          </div>

          <div>
            <span class="plan-label">Рассрочка 0% без первого взноса</span>
            <div class="plan-row">
              <div class="segmented" role="group" aria-label="Срок рассрочки">
                <span class="thumb"></span>
                ${months.map((m) => `<button type="button" data-months="${m}" aria-pressed="${m === plan}">${m} мес</button>`).join('')}
              </div>
              <span class="plan-result" id="plan-result" aria-live="polite"></span>
            </div>
          </div>

          ${p.stock > 0 ? `
          <div class="buy-row">
            <div class="stepper" aria-label="Количество">
              <button type="button" data-step="-1" aria-label="Меньше">${icons.minus}</button>
              <output id="qty"><span>${qty}</span></output>
              <button type="button" data-step="1" aria-label="Больше">${icons.plus}</button>
            </div>
            <button class="btn btn-primary btn-lg" data-action="cart" data-id="${p.id}" data-style="btn-primary" id="buy">${icons.cart}<span>В корзину</span></button>
          </div>` : `
          <button class="btn btn-lg btn-block" disabled>Нет в наличии</button>
          <p class="form-note">Ожидаем поставку. Похожие модели в наличии ниже.</p>`}

          <div class="side-actions">
            <button class="btn btn-quiet" data-action="fav" data-id="${p.id}" aria-pressed="false">${icons.heart}В избранное</button>
            <button class="btn btn-quiet" data-action="compare" data-id="${p.id}" aria-pressed="false">${icons.compare}Сравнить</button>
          </div>

          <div class="ask">
            <span>${p.stock > 0 ? 'Есть вопрос по товару?' : 'Узнать, когда привезут'}</span>
            <a class="btn btn-ask" href="${askLink(p)}" target="_blank" rel="noopener">${icons.chat}WhatsApp</a>
            <a class="btn btn-quiet" href="tel:+996555000000">${icons.phone}Позвонить</a>
          </div>

          <div class="terms">
            <div><span>Курьером</span><span><b>${deliveryText(config.orderCutoffHour)}</b>, ${courier}</span></div>
            <div><span>Самовывоз</span><span><b>${pickupText(config.orderCutoffHour).text}</b>, пр. Чуй, 120, бесплатно</span></div>
            <div><span>Гарантия</span><span>${p.warranty} ${plural(p.warranty, ['месяц', 'месяца', 'месяцев'])}, возврат 14 дней при сохранённой упаковке</span></div>
          </div>
        </div>
      </div>
    </div>

    <section class="tabs">
      <div class="tab-list" role="tablist" aria-label="О товаре">
        <button role="tab" id="t-specs" aria-controls="p-specs" aria-selected="true">Характеристики</button>
        <button role="tab" id="t-desc" aria-controls="p-desc" aria-selected="false" tabindex="-1">Описание</button>
        <button role="tab" id="t-box" aria-controls="p-box" aria-selected="false" tabindex="-1">Комплектация</button>
        <button role="tab" id="t-del" aria-controls="p-del" aria-selected="false" tabindex="-1">Доставка и оплата</button>
        <span class="tab-ink"></span>
      </div>
      <div class="tab-panel" role="tabpanel" id="p-specs" aria-labelledby="t-specs">
        <table class="spec-table"><tbody>
          <tr><th scope="row">Бренд</th><td>${esc(p.brand)}</td></tr>
          ${specs.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}
          <tr><th scope="row">Гарантия</th><td>${p.warranty} мес.</td></tr>
        </tbody></table>
      </div>
      <div class="tab-panel prose" role="tabpanel" id="p-desc" aria-labelledby="t-desc" hidden><p>${esc(p.description)}</p></div>
      <div class="tab-panel" role="tabpanel" id="p-box" aria-labelledby="t-box" hidden>
        <ul class="in-box">${p.in_box.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      </div>
      <div class="tab-panel prose" role="tabpanel" id="p-del" aria-labelledby="t-del" hidden>
        <p>Курьером по Бишкеку за ${fmt(config.courierPrice)}, от ${fmt(config.freeDeliveryFrom)} бесплатно. Закажите до ${config.orderCutoffHour}:00, и привезём на следующий день.</p>
        <p>Оплата наличными или картой при получении. Рассрочку 0% на ${months.join(', ')} месяцев оформляем по паспорту при получении.</p>
      </div>
    </section>

    ${related.length ? `
    <section class="section" aria-labelledby="rel-title">
      <div class="section-head"><h2 id="rel-title">Похожие товары</h2><div class="rail-nav"><button class="rail-btn" data-prev="rel" aria-label="Назад">${icons.back}</button><button class="rail-btn" data-next="rel" aria-label="Вперёд">${icons.arrow}</button></div></div>
      <div class="rail-wrap"><div class="grid rail" id="rel">${related.map(productCard).join('')}</div></div>
    </section>` : ''}`;

  syncButtons(root);
  magnifier($('.gallery .ph'));
  if ($('#rel')) rail($('#rel'), { prev: $('[data-prev="rel"]'), next: $('[data-next="rel"]') });
  splitWords($('.p-name'));

  // ── рассрочка: бегунок переезжает к выбранному сроку ──
  const seg = $('.segmented');
  const thumb = $('.thumb', seg);
  const renderPlan = (animate) => {
    const b = $('#plan-result');
    b.innerHTML = `по <b class="${animate ? 'tick' : ''}">${fmt(monthly(p.price * qty, plan))}</b> в месяц`;
  };
  seg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-months]');
    if (!btn) return;
    plan = Number(btn.dataset.months);
    $$('button', seg).forEach((x) => x.setAttribute('aria-pressed', x === btn));
    moveIndicator(thumb, btn);
    renderPlan(true);
  });
  requestAnimationFrame(() => moveIndicator(thumb, $('[aria-pressed="true"]', seg)));
  renderPlan(false);

  // ── количество: цифра «прокручивается» ──
  const buy = $('#buy');
  const renderQty = (dir) => {
    const out = $('#qty');
    if (!out) return;
    out.innerHTML = `<span class="${dir > 0 ? 'up' : dir < 0 ? 'down' : ''}">${qty}</span>`;
    $('[data-step="-1"]').disabled = qty <= 1;
    $('[data-step="1"]').disabled = qty >= maxQty;
    if (buy) buy.dataset.qty = qty;
    renderPlan(dir !== 0);
  };
  $$('[data-step]').forEach((b) => b.addEventListener('click', () => {
    const dir = Number(b.dataset.step);
    qty = Math.max(1, Math.min(maxQty, qty + dir));
    if (cart.has(p.id)) cart.set(p.id, qty);
    renderQty(dir);
  }));
  if (buy) renderQty(0);

  // ── телефон: закреплённая внизу кнопка «В корзину», когда основная ушла за экран ──
  if (buy && !buy.disabled) {
    const bar = document.createElement('div');
    bar.className = 'buybar';
    bar.innerHTML = `
      <div class="buybar-price"><b>${fmt(p.price)}</b>${p.old_price ? `<s>${fmt(p.old_price)}</s>` : ''}</div>
      <button type="button" class="btn btn-primary">${icons.cart}<span>В корзину</span></button>`;
    document.body.append(bar);
    const label = bar.querySelector('span');
    // кнопку «В корзину» на странице перерисовывают, поэтому каждый раз берём её заново
    const main = () => $('#buy') || buy;
    const sync = () => { label.textContent = main().querySelector('span')?.textContent || 'В корзину'; };
    bar.querySelector('button').addEventListener('click', () => { main().click(); setTimeout(sync, 80); });
    let raf = 0;
    const check = () => {
      raf = 0;
      const passed = main().getBoundingClientRect().bottom < 0;
      if (passed !== bar.classList.contains('is-on')) {
        bar.classList.toggle('is-on', passed);
        document.body.classList.toggle('has-buybar', passed);
        if (passed) sync();
      }
    };
    addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(check); }, { passive: true });
    check();
  }

  // ── соседние товары категории: подписанные ссылки под фото (точки и стрелки на фото путали с галереей) ──
  const siblings = (await api.products({ category: category.slug, sort: 'popular' })).items;
  const idx = siblings.findIndex((x) => x.id === p.id);
  if (siblings.length > 1 && idx >= 0) {
    const prev = siblings[(idx - 1 + siblings.length) % siblings.length];
    const next = siblings[(idx + 1) % siblings.length];
    const nav = $('#sib-nav');
    nav.innerHTML = `
      <a href="product.html?id=${encodeURIComponent(prev.slug)}" rel="prev"><span aria-hidden="true">←</span><span><small>Предыдущий</small>${esc(prev.name)}</span></a>
      <span class="sib-count">${idx + 1} из ${siblings.length}<br><small>${esc(category.name.toLowerCase())}</small></span>
      <a href="product.html?id=${encodeURIComponent(next.slug)}" rel="next"><span><small>Следующий</small>${esc(next.name)}</span><span aria-hidden="true">→</span></a>`;
    nav.hidden = false;
  }

  // ── вкладки: линия под активной вкладкой переезжает ──
  const tabs = $$('[role="tab"]');
  const ink = $('.tab-ink');
  const select = (tab) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      $(`#${t.getAttribute('aria-controls')}`).hidden = !on;
    });
    moveIndicator(ink, tab);
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      select(next); next.focus();
    });
  });
  requestAnimationFrame(() => moveIndicator(ink, tabs[0]));
  const realign = () => {
    moveIndicator(ink, tabs.find((t) => t.getAttribute('aria-selected') === 'true'));
    moveIndicator(thumb, $('[aria-pressed="true"]', seg));
  };
  document.fonts?.ready.then(realign);
  window.addEventListener('resize', () => {
    moveIndicator(ink, tabs.find((t) => t.getAttribute('aria-selected') === 'true'));
    moveIndicator(thumb, $('[aria-pressed="true"]', seg));
  });
}

main();
