// Админка «Вольта»: товары, заказы, покупатели, Excel.
import { icons } from './icons.js';
import { productCard, highlights as hlList, fmt, esc, initPage, setAdmin } from './ui.js';

// Панель — обычная страница сайта: та же шапка, меню и подвал
initPage('admin');

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const reduced = () => window.voltReduced();

// ───────────── запросы к серверу ─────────────
async function req(method, url, body) {
  const res = await fetch(`/api/admin${url}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : {};
  if (res.status === 401 && url !== '/login') { showLogin(); throw Object.assign(new Error(data.error), { silent: true }); }
  if (!res.ok) throw Object.assign(new Error(data.error || `Ошибка ${res.status}`), { errors: data.errors });
  return data;
}

// ───────────── уведомления и подтверждения ─────────────
function toast(text, { action, onAction, error = false } = {}) {
  const box = $('#a-toasts');
  const el = document.createElement('div');
  el.className = `a-toast${error ? ' is-error' : ''}`;
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { onAction(); el.remove(); };
  box.append(el);
  setTimeout(() => el.classList.add('is-out'), action ? 6000 : 3200);
  setTimeout(() => el.remove(), action ? 6400 : 3600);
}

function confirmBox({ title, text, ok = 'Да', danger = false }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'a-dialog';
    d.innerHTML = `<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}
      <div class="a-dialog-actions"><button class="btn btn-quiet" value="no">Отмена</button>
      <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" value="yes">${esc(ok)}</button></div>`;
    document.body.append(d);
    d.showModal();
    d.querySelector('[value="yes"]').focus();
    d.addEventListener('click', (e) => {
      const v = e.target.closest('button')?.value;
      if (v || e.target === d) { d.close(); resolve(v === 'yes'); d.remove(); }
    });
    d.addEventListener('cancel', () => { resolve(false); d.remove(); });
  });
}

const dateTime = (iso) => new Date(iso).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const timeOnly = (iso) => new Date(iso).toLocaleTimeString('ru-RU', { timeZone: 'Asia/Bishkek', hour: '2-digit', minute: '2-digit' });

// ───────────── вход ─────────────
async function showLogin() {
  let me = {};
  try { me = await (await fetch('/api/admin/me')).json(); } catch { /* нет связи */ }
  setAdmin(false);
  app.innerHTML = `
    <section class="a-login">
      <form class="a-login-card" novalidate>
        <h1>Вход для сотрудников</h1>
        <p class="a-hint">После входа на сайте появятся кнопки «Изменить» у товаров, а здесь — товары, заказы и покупатели.</p>
        ${me.enabled === false ? '<p class="a-note is-warn">Панель выключена: на сервере не задан пароль ADMIN_PASSWORD.</p>' : ''}
        <label class="a-field"><span>Пароль</span>
          <span class="a-pass"><input class="input" type="password" name="password" autocomplete="current-password" required autofocus>
          <button type="button" class="a-icon-btn" data-show aria-label="Показать пароль">${icons.eye}</button></span>
        </label>
        <p class="a-error" role="alert"></p>
        <button class="btn btn-primary btn-block btn-lg">Войти</button>
      </form>
    </section>`;
  const form = $('form', app);
  $('[data-show]', form).onclick = (e) => {
    const inp = form.password;
    inp.type = inp.type === 'password' ? 'text' : 'password';
    e.currentTarget.innerHTML = inp.type === 'password' ? icons.eye : icons.eyeOff;
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button.btn', form);
    btn.disabled = true;
    try {
      await req('POST', '/login', { password: form.password.value });
      start();
    } catch (err) {
      $('.a-error', form).textContent = err.message;
      form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
      btn.disabled = false;
      form.password.select();
    }
  };
}

// ───────────── каркас ─────────────
const state = { tab: 'products', meta: null, products: [], orders: null, ordersView: 'active', statusFilter: '', q: '', cat: '', showHidden: false, lastOrderId: 0 };

async function start() {
  try { state.meta = await req('GET', '/meta'); } catch (err) { if (!err.silent) toast(err.message, { error: true }); return; }
  setAdmin(true);
  app.innerHTML = `
    <div class="a-head">
      <nav class="crumbs" aria-label="Навигация"><a href="index.html">Главная</a><span>/</span><span>Панель управления</span></nav>
      <div class="a-head-row">
        <h1>Панель управления</h1>
        <div class="a-head-actions">
          <a class="btn btn-line" href="/api/admin/orders.xlsx" download title="Скачать Заказы.xlsx">${icons.download}Excel</a>
          <button class="btn btn-quiet" data-logout>${icons.logout}Выйти</button>
        </div>
      </div>
      <nav class="a-tabs" role="tablist">
        <button role="tab" data-tab="products">${icons.box}<span>Товары</span><b data-count="products"></b></button>
        <button role="tab" data-tab="orders">${icons.file}<span>Заказы</span><b data-count="orders"></b></button>
        <button role="tab" data-tab="customers">${icons.user}<span>Покупатели</span></button>
      </nav>
    </div>
    <div class="a-view" id="view"></div>`;
  $$('[data-tab]').forEach((b) => { b.onclick = () => go(b.dataset.tab); });
  $('[data-logout]').onclick = async () => { await req('POST', '/logout'); showLogin(); };
  // ссылки с сайта: admin.html#edit=12 (изменить товар) и admin.html#new (добавить)
  const hash = location.hash.slice(1);
  const editId = /^edit=(\d+)$/.exec(hash)?.[1];
  go(editId || hash === 'new' ? 'products' : hash || 'products');
  if (editId || hash === 'new') {
    await loadProducts();
    const p = state.products.find((x) => x.id === Number(editId));
    openEditor(hash === 'new' ? null : p || null);
  }
  pollOrders();
}

function go(tab) {
  if (!['products', 'orders', 'customers'].includes(tab)) tab = 'products';
  state.tab = tab;
  history.replaceState(null, '', `#${tab}`);
  window.scrollTo({ top: 0 });
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
  ({ products: viewProducts, orders: viewOrders, customers: viewCustomers })[tab]();
}

// Раз в 30 секунд проверяем новые заказы
async function pollOrders() {
  try {
    const data = await req('GET', '/orders');
    const newest = data.items[0]?.id || 0;
    if (state.lastOrderId && newest > state.lastOrderId) {
      toast(`Новый заказ ${data.items[0].number}`, { action: 'Открыть', onAction: () => go('orders') });
      if (state.tab === 'orders' && state.ordersView === 'active') { state.orders = data; renderOrders(); }
    }
    state.lastOrderId = newest;
    setCount('orders', data.counts.byStatus['Новый'] || '');
  } catch { /* потом попробуем ещё */ }
  setTimeout(pollOrders, 30000);
}
const setCount = (k, v) => { const el = $(`[data-count="${k}"]`); if (el) el.textContent = v; };

// ═════════════ ТОВАРЫ ═════════════
async function viewProducts() {
  const view = $('#view');
  view.innerHTML = `
    <div class="a-bar">
      <div class="a-search">${icons.search}<input class="input" type="search" placeholder="Поиск по названию или бренду" value="${esc(state.q)}" data-q></div>
      <div class="a-cats" data-cats></div>
      <div class="segmented a-seg2" data-pview>
        <button data-v="live">На сайте <b data-live-n></b></button>
        <button data-v="deleted">${icons.trash}Удалённые <b data-hidden-n></b></button>
      </div>
      <button class="btn btn-primary" data-new>${icons.plus}Добавить товар</button>
    </div>
    <div class="a-list" data-plist><div class="a-loading">Загружаем товары…</div></div>`;
  $('[data-q]').oninput = (e) => { state.q = e.target.value; renderProducts(); };
  $$('[data-pview] button').forEach((b) => { b.onclick = () => { state.showHidden = b.dataset.v === 'deleted'; renderProducts(); }; });
  $('[data-new]').onclick = () => openEditor(null);
  await loadProducts();
}

async function loadProducts() {
  try { state.products = await req('GET', '/products'); } catch (err) { if (!err.silent) toast(err.message, { error: true }); return; }
  renderProducts();
}

function renderProducts() {
  const list = $('[data-plist]');
  if (!list) return;
  const all = state.products;
  setCount('products', all.filter((p) => !p.deleted_at).length);
  const hiddenN = all.filter((p) => p.deleted_at).length;
  $('[data-hidden-n]').textContent = hiddenN || '';
  $('[data-live-n]').textContent = all.length - hiddenN || '';
  $$('[data-pview] button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.v === 'deleted') === state.showHidden)));

  const cats = state.meta.categories;
  $('[data-cats]').innerHTML = [{ slug: '', name: 'Все' }, ...cats].map((c) => {
    const n = all.filter((p) => !p.deleted_at && (!c.slug || p.category === c.slug)).length;
    return `<button class="chip" data-cat="${c.slug}" aria-pressed="${state.cat === c.slug}">${esc(c.name)} <span class="n">${n}</span></button>`;
  }).join('');
  $$('[data-cat]').forEach((b) => { b.onclick = () => { state.cat = b.dataset.cat; renderProducts(); }; });

  const q = state.q.trim().toLowerCase();
  const rows = all.filter((p) => (state.showHidden ? p.deleted_at : !p.deleted_at)
    && (!state.cat || p.category === state.cat)
    && (!q || `${p.name} ${p.brand}`.toLowerCase().includes(q)));

  if (!rows.length) {
    list.innerHTML = `<div class="a-empty">${state.showHidden ? '<h3>Удалённых товаров нет</h3><p>Здесь появятся товары, которые вы удалите. Их можно восстановить или удалить навсегда.</p>'
      : `<h3>Ничего не нашлось</h3><p>Попробуйте другой запрос или добавьте товар.</p><button class="btn btn-primary" data-new2>${icons.plus}Добавить товар</button>`}</div>`;
    $('[data-new2]')?.addEventListener('click', () => openEditor(null));
    return;
  }
  const catName = Object.fromEntries(cats.map((c) => [c.slug, c.name]));
  list.innerHTML = rows.map((p, i) => `
    <article class="a-prow${p.deleted_at ? ' is-hidden' : ''}" data-id="${p.id}" style="--i:${i}">
      <button class="a-thumb" data-edit title="Изменить"><img src="${p.image}" alt="" loading="lazy" ${p.photo_focus ? `style="object-position:${esc(p.photo_focus)}"` : ''}></button>
      <div class="a-pname">
        <button class="a-link" data-edit>${esc(p.name)}</button>
        <small>${esc(p.brand)}, ${esc((catName[p.category] || p.category).toLowerCase())}${p.deleted_at ? ' <span class="a-pill is-muted">Удалён, на сайте не виден</span>' : ''}</small>
      </div>
      <div class="a-price"><b>${fmt(p.price)}</b>${p.old_price ? `<s>${fmt(p.old_price)}</s>` : ''}</div>
      <div class="a-stock${p.stock === 0 ? ' is-zero' : p.stock <= 5 ? ' is-low' : ''}" title="Сколько на складе">
        <button data-stock="-1" aria-label="Меньше">${icons.minus}</button><input inputmode="numeric" value="${p.stock}" data-stock-input aria-label="В наличии"><button data-stock="1" aria-label="Больше">${icons.plus}</button>
      </div>
      <div class="a-actions">
        ${p.deleted_at
          ? `<button class="btn btn-line btn-sm" data-restore>${icons.undo}Восстановить</button>
             <button class="btn btn-quiet btn-sm a-del" data-hard title="Hard delete: стереть без возможности вернуть">${icons.trash}Удалить навсегда</button>`
          : `<button class="btn btn-line btn-sm" data-edit>${icons.edit}<span>Изменить</span></button>
             <button class="a-icon-btn" data-copy title="Создать похожий">${icons.copy}</button>
             <a class="a-icon-btn" href="/product.html?id=${encodeURIComponent(p.slug)}" title="Открыть на сайте">${icons.external}</a>
             <button class="btn btn-quiet btn-sm a-del" data-hide title="Удалить (потом можно восстановить)">${icons.trash}<span>Удалить</span></button>`}
      </div>
    </article>`).join('');

  for (const row of $$('.a-prow', list)) {
    const p = all.find((x) => x.id === Number(row.dataset.id));
    $$('[data-edit]', row).forEach((b) => { b.onclick = () => openEditor(p); });
    $('[data-copy]', row)?.addEventListener('click', () => openEditor(p, { copy: true }));
    $('[data-hide]', row)?.addEventListener('click', async () => {
      await req('POST', `/products/${p.id}/hide`);
      p.deleted_at = new Date().toISOString();
      animateOut(row, renderProducts);
      toast(`«${p.name}» удалён`, { action: 'Восстановить', onAction: async () => { await req('POST', `/products/${p.id}/restore`); p.deleted_at = null; renderProducts(); } });
    });
    $('[data-restore]', row)?.addEventListener('click', async () => {
      await req('POST', `/products/${p.id}/restore`);
      p.deleted_at = null;
      animateOut(row, renderProducts);
      toast(`«${p.name}» восстановлен и снова на сайте`);
    });
    $('[data-hard]', row)?.addEventListener('click', async () => {
      if (!await confirmBox({ title: 'Удалить товар навсегда?', text: `«${p.name}» и его фото будут удалены. Вернуть не получится. Старые заказы с этим товаром останутся.`, ok: 'Удалить навсегда', danger: true })) return;
      try {
        await req('DELETE', `/products/${p.id}`);
        state.products = state.products.filter((x) => x !== p);
        animateOut(row, renderProducts);
        toast('Товар удалён навсегда');
      } catch (err) { toast(err.message, { error: true }); }
    });
    // остаток: кнопки − + и ручной ввод, сохраняем сразу
    const input = $('[data-stock-input]', row);
    const saveStock = debounce(async (v) => {
      try { await req('PATCH', `/products/${p.id}/stock`, { stock: v }); p.stock = v; row.querySelector('.a-stock').className = `a-stock${v === 0 ? ' is-zero' : v <= 5 ? ' is-low' : ''}`; } catch (err) { toast(err.message, { error: true }); }
    }, 450);
    $$('[data-stock]', row).forEach((b) => {
      b.onclick = () => { const v = Math.max(0, Math.min(9999, (parseInt(input.value, 10) || 0) + Number(b.dataset.stock))); input.value = v; saveStock(v); };
    });
    input.onchange = () => { const v = Math.max(0, Math.min(9999, parseInt(input.value, 10) || 0)); input.value = v; saveStock(v); };
  }
}

function animateOut(el, then) {
  if (reduced()) return then();
  el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(24px)' }], { duration: 220, easing: 'ease-in' }).onfinish = then;
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ───────────── редактор товара ─────────────
const EMPTY = { name: '', brand: '', category: '', price: '', old_price: '', stock: 1, badge: null, warranty: 12, short: '', description: '',
  specs: {}, in_box: [], highlights: [], gaming: false, tags: '', photo_alt: '', photo_author: '', photo_focus: null, rating: 0, reviews: 0, popularity: 50, slug: '' };

function openEditor(product, { copy = false } = {}) {
  const isNew = !product || copy;
  const f = structuredClone(product ? { ...EMPTY, ...product } : { ...EMPTY, category: state.cat || state.meta.categories[0].slug });
  if (copy) { f.name = `${f.name} (копия)`; f.slug = ''; f.rating = 0; f.reviews = 0; }
  f.specs = Object.entries(f.specs || {});
  let image = null;            // новое фото (data URL)
  let removeImage = false;
  // фото уже есть, если файл лежит на сервере (/img/...) или товар берёт фото с Wikimedia
  let previewUrl = product && (String(product.image).startsWith('/img/') || product.photo) ? product.image : null;
  if (copy) previewUrl = null;
  let slugTouched = Boolean(f.slug) && !copy;
  let dirty = false;

  const sheet = document.createElement('div');
  sheet.className = 'a-sheet';
  sheet.innerHTML = `
    <div class="a-sheet-backdrop" data-close></div>
    <section class="a-sheet-panel" role="dialog" aria-modal="true" aria-label="${isNew ? 'Новый товар' : 'Изменить товар'}">
      <header class="a-sheet-head">
        <button class="a-icon-btn" data-close aria-label="Закрыть">${icons.close}</button>
        <h2>${isNew ? (copy ? 'Похожий товар' : 'Новый товар') : 'Изменить товар'}</h2>
        <span class="a-dirty" data-dirty>Есть изменения</span>
        ${isNew ? '' : `<button class="btn btn-quiet" data-delete title="Удалить (потом можно восстановить)">${icons.trash}<span class="hide-sm">Удалить</span></button>`}
        <button class="btn btn-primary" data-save>${icons.check}Сохранить</button>
      </header>
      <div class="a-sheet-body">
        <form class="a-form" novalidate autocomplete="off">
          <fieldset class="a-block">
            <legend>Фото</legend>
            <div class="a-drop" data-drop tabindex="0">
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden data-file>
              <div class="a-drop-empty">${icons.image}<b>Перетащите фото сюда</b><span>или нажмите, чтобы выбрать. Можно вставить из буфера: Ctrl+V</span></div>
              <div class="a-drop-img"><img alt="" data-img><span class="a-focus" data-focus></span></div>
            </div>
            <div class="a-drop-tools" data-img-tools>
              <span class="a-hint">Нажмите на фото, чтобы выбрать, какая часть видна в карточке.</span>
              <button type="button" class="btn btn-quiet btn-sm" data-replace>${icons.upload}Заменить</button>
              <button type="button" class="btn btn-quiet btn-sm" data-remove>${icons.trash}Убрать</button>
            </div>
            <p class="a-err" data-err="image"></p>
            <label class="a-field"><span>Описание фото</span>
              <input class="input" name="photo_alt" maxlength="200" placeholder="Например: iPhone 16 Pro чёрного цвета, вид сзади">
              <small>Читают незрячие покупатели и поисковики. Опишите, что на снимке.</small></label>
            <label class="a-field"><span>Автор или источник фото <i>необязательно</i></span>
              <input class="input" name="photo_author" maxlength="100" placeholder="Своё фото"></label>
          </fieldset>

          <fieldset class="a-block">
            <legend>Основное</legend>
            <label class="a-field"><span>Название *</span>
              <input class="input" name="name" maxlength="120" required placeholder="Например: iPhone 16 Pro 256 ГБ, чёрный титан"><p class="a-err" data-err="name"></p></label>
            <div class="a-row">
              <label class="a-field"><span>Бренд *</span>
                <input class="input" name="brand" maxlength="40" list="a-brands" placeholder="Apple"><datalist id="a-brands">${state.meta.brands.map((b) => `<option value="${esc(b)}">`).join('')}</datalist><p class="a-err" data-err="brand"></p></label>
              <div class="a-field"><span>Категория *</span>
                <div class="a-seg" data-category>${state.meta.categories.map((c) => `<button type="button" data-v="${c.slug}">${esc(c.name)}</button>`).join('')}</div><p class="a-err" data-err="category"></p></div>
            </div>
            <label class="a-field"><span>Адрес страницы</span>
              <span class="a-slug"><em>product.html?id=</em><input class="input" name="slug" maxlength="80" placeholder="появится сам из названия"></span><p class="a-err" data-err="slug"></p></label>
          </fieldset>

          <fieldset class="a-block">
            <legend>Цена и наличие</legend>
            <div class="a-row a-row-3">
              <label class="a-field"><span>Цена, сом *</span><input class="input" name="price" inputmode="numeric" placeholder="49 900"><p class="a-err" data-err="price"></p></label>
              <label class="a-field"><span>Старая цена <i>если скидка</i></span><input class="input" name="old_price" inputmode="numeric" placeholder="—"><small data-discount></small><p class="a-err" data-err="old_price"></p></label>
              <label class="a-field"><span>В наличии, шт.</span><input class="input" name="stock" inputmode="numeric"><p class="a-err" data-err="stock"></p></label>
            </div>
            <div class="a-row">
              <div class="a-field"><span>Метка на фото</span>
                <div class="a-seg" data-badge><button type="button" data-v="">Нет</button>${state.meta.badges.map((b) => `<button type="button" data-v="${b}">${b}</button>`).join('')}</div></div>
              <div class="a-field"><span>Гарантия</span>
                <div class="a-seg" data-warranty>${[0, 6, 12, 24].map((m) => `<button type="button" data-v="${m}">${m ? `${m} мес` : 'Нет'}</button>`).join('')}</div></div>
            </div>
            <label class="switch a-switch"><span>${icons.gamepad} Игровая техника <small>Метка «Игровой» и фильтр «Игровые»</small></span><input type="checkbox" name="gaming"></label>
          </fieldset>

          <fieldset class="a-block">
            <legend>Фишки на карточке <span class="a-counter" data-hl-count></span></legend>
            <div class="a-tags" data-tags="highlights"><input class="a-tag-input" placeholder="Например: IP68 и Enter" maxlength="24"></div>
            <div class="a-suggest" data-suggest="highlights"></div>
            <small class="a-hint">До трёх коротких фишек. Одинаковые фишки у разных товаров становятся быстрыми фильтрами в каталоге.</small>
          </fieldset>

          <fieldset class="a-block">
            <legend>Описание</legend>
            <label class="a-field"><span>Коротко <small class="a-counter" data-count-for="short"></small></span>
              <input class="input" name="short" maxlength="160" placeholder="6,3″ ProMotion, A18 Pro, три камеры 48 Мп"></label>
            <label class="a-field"><span>Подробно <small class="a-counter" data-count-for="description"></small></span>
              <textarea class="input a-area" name="description" maxlength="3000" rows="4" placeholder="Чем хорош товар и кому подойдёт"></textarea></label>
          </fieldset>

          <fieldset class="a-block">
            <legend>Характеристики</legend>
            <div class="a-specs" data-specs></div>
            <div class="a-spec-actions">
              <button type="button" class="btn btn-line btn-sm" data-add-spec>${icons.plus}Строка</button>
              <span data-spec-suggest></span>
            </div>
          </fieldset>

          <fieldset class="a-block">
            <legend>Комплект</legend>
            <div class="a-tags" data-tags="in_box"><input class="a-tag-input" placeholder="Что в коробке, Enter" maxlength="60"></div>
            <div class="a-suggest" data-suggest="in_box"></div>
          </fieldset>

          <fieldset class="a-block">
            <legend>Поиск</legend>
            <label class="a-field"><span>Слова, по которым товар найдут</span>
              <input class="input" name="tags" maxlength="300" placeholder="айфон телефон смартфон apple">
              <small>Название, бренд и фишки ищутся и так. Добавьте разговорные слова и написание на другом языке.</small></label>
          </fieldset>

          <details class="a-block a-more">
            <summary>Рейтинг и порядок в списке</summary>
            <div class="a-row a-row-3">
              <label class="a-field"><span>Рейтинг (0–5)</span><input class="input" name="rating" inputmode="decimal"></label>
              <label class="a-field"><span>Отзывов</span><input class="input" name="reviews" inputmode="numeric"></label>
              <label class="a-field"><span>Популярность (0–100)</span><input class="input" name="popularity" inputmode="numeric"><small>Чем больше, тем выше в «Популярном»</small></label>
            </div>
          </details>
        </form>

        <aside class="a-preview">
          <p class="a-preview-label">Так увидят покупатели</p>
          <div class="a-preview-card" data-preview></div>
          <div class="a-preview-page" data-preview-page></div>
          <p class="a-hint a-keys"><kbd>Ctrl</kbd> + <kbd>S</kbd> сохранить, <kbd>Esc</kbd> закрыть</p>
        </aside>
      </div>
    </section>`;
  document.body.append(sheet);
  document.body.classList.add('a-locked');
  requestAnimationFrame(() => sheet.classList.add('is-open'));

  const form = $('form', sheet);
  const fields = ['name', 'brand', 'slug', 'price', 'old_price', 'stock', 'short', 'description', 'tags', 'photo_alt', 'photo_author', 'rating', 'reviews', 'popularity'];
  for (const k of fields) if (form[k]) form[k].value = f[k] ?? '';
  form.gaming.checked = !!f.gaming;

  const markDirty = () => { dirty = true; sheet.classList.add('is-dirty'); };

  // сегменты (категория, метка, гарантия)
  function seg(attr, key, cast = (v) => v) {
    const box = $(`[data-${attr}]`, sheet);
    const paint = () => $$('button', box).forEach((b) => b.setAttribute('aria-pressed', String(cast(b.dataset.v) === (f[key] ?? cast('')))));
    box.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; f[key] = cast(b.dataset.v); paint(); markDirty(); update(); if (key === 'category') renderSpecSuggest(); };
    paint();
  }
  seg('category', 'category');
  seg('badge', 'badge', (v) => v || null);
  seg('warranty', 'warranty', Number);

  // фишки и комплект: ввод тегами
  function tagInput(key, max) {
    const box = $(`[data-tags="${key}"]`, sheet);
    const input = $('input', box);
    const sug = $(`[data-suggest="${key}"]`, sheet);
    const pool = key === 'highlights' ? state.meta.highlights : state.meta.inBox;
    const paint = () => {
      $$('.a-tag', box).forEach((t) => t.remove());
      input.insertAdjacentHTML('beforebegin', f[key].map((t, i) => `<span class="a-tag">${esc(t)}<button type="button" data-i="${i}" aria-label="Убрать ${esc(t)}">${icons.close}</button></span>`).join(''));
      input.hidden = f[key].length >= max;
      const left = pool.filter((x) => !f[key].includes(x)).slice(0, key === 'highlights' ? 12 : 10);
      sug.innerHTML = f[key].length >= max ? '' : left.map((x) => `<button type="button" class="chip">${icons.plus}${esc(x)}</button>`).join('');
      if (key === 'highlights') $('[data-hl-count]', sheet).textContent = `${f.highlights.length} из 3`;
    };
    const add = (v) => { v = v.trim(); if (v && !f[key].includes(v) && f[key].length < max) { f[key].push(v); markDirty(); paint(); update(); } };
    input.onkeydown = (e) => {
      if ((e.key === 'Enter' || e.key === ',') && input.value.trim()) { e.preventDefault(); add(input.value); input.value = ''; }
      if (e.key === 'Backspace' && !input.value && f[key].length) { f[key].pop(); markDirty(); paint(); update(); }
    };
    input.onblur = () => { if (input.value.trim()) { add(input.value); input.value = ''; } };
    box.onclick = (e) => {
      const b = e.target.closest('[data-i]');
      if (b) { f[key].splice(Number(b.dataset.i), 1); markDirty(); paint(); update(); input.focus(); } else input.focus();
    };
    sug.onclick = (e) => { const b = e.target.closest('button'); if (b) { add(b.textContent); input.focus(); } };
    paint();
  }
  tagInput('highlights', 3);
  tagInput('in_box', 20);

  // характеристики: строки «название — значение»
  const specBox = $('[data-specs]', sheet);
  function renderSpecs(focusLast = false) {
    specBox.innerHTML = f.specs.map(([k, v], i) => `
      <div class="a-spec" data-i="${i}">
        <input class="input" value="${esc(k)}" placeholder="Название, например Экран" data-k list="a-spec-keys">
        <input class="input" value="${esc(v)}" placeholder="Значение" data-v>
        <button type="button" class="a-icon-btn" data-del aria-label="Удалить строку">${icons.close}</button>
      </div>`).join('') || '<p class="a-hint">Характеристик пока нет. Добавьте строку или типовой набор для категории.</p>';
    if (focusLast) $$('[data-k]', specBox).at(-1)?.focus();
    renderSpecSuggest();
  }
  specBox.addEventListener('input', (e) => {
    const row = e.target.closest('.a-spec'); if (!row) return;
    const i = Number(row.dataset.i);
    f.specs[i][e.target.matches('[data-k]') ? 0 : 1] = e.target.value;
    markDirty(); update();
  });
  specBox.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-v]')) { e.preventDefault(); f.specs.push(['', '']); renderSpecs(true); }
  });
  specBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    f.specs.splice(Number(b.closest('.a-spec').dataset.i), 1); markDirty(); renderSpecs(); update();
  });
  $('[data-add-spec]', sheet).onclick = () => { f.specs.push(['', '']); renderSpecs(true); };
  function renderSpecSuggest() {
    const keys = (state.meta.specKeys[f.category] || []).filter((k) => !f.specs.some(([x]) => x === k));
    const box = $('[data-spec-suggest]', sheet);
    let dl = $('#a-spec-keys'); if (!dl) { dl = document.createElement('datalist'); dl.id = 'a-spec-keys'; sheet.append(dl); }
    dl.innerHTML = keys.map((k) => `<option value="${esc(k)}">`).join('');
    box.innerHTML = keys.length && f.specs.length < 3 ? `<button type="button" class="btn btn-quiet btn-sm" data-typical>${icons.plus}Типовые для категории: ${esc(keys.slice(0, 4).join(', '))}${keys.length > 4 ? '…' : ''}</button>` : '';
    $('[data-typical]', box)?.addEventListener('click', () => { for (const k of keys.slice(0, 7)) f.specs.push([k, '']); markDirty(); renderSpecs(); $$('[data-v]', specBox).find((x) => !x.value)?.focus(); });
  }
  renderSpecs();

  // фото: перетащить, выбрать, вставить; клик по фото — точка фокуса
  const drop = $('[data-drop]', sheet);
  const fileInput = $('[data-file]', sheet);
  const img = $('[data-img]', sheet);
  const focusDot = $('[data-focus]', sheet);
  function paintImage() {
    const src = image || (removeImage ? null : previewUrl);
    drop.classList.toggle('has-img', Boolean(src));
    $('[data-img-tools]', sheet).hidden = !src;
    if (src) img.src = src;
    const [x, y] = (f.photo_focus || '50% 50%').split(' ');
    focusDot.style.left = x; focusDot.style.top = y;
  }
  async function takeFile(file) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return showErr('image', 'Нужна картинка JPG, PNG или WebP');
    try {
      image = await shrink(file);
      removeImage = false; f.photo_focus = null; showErr('image', '');
      if (!form.photo_alt.value) form.photo_alt.focus();
      markDirty(); paintImage(); update();
    } catch { showErr('image', 'Не получилось открыть фото'); }
  }
  drop.onclick = (e) => {
    if (!drop.classList.contains('has-img')) return fileInput.click();
    const r = img.getBoundingClientRect();
    const x = Math.round(Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * 100);
    const y = Math.round(Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1) * 100);
    f.photo_focus = `${x}% ${y}%`; markDirty(); paintImage(); update();
  };
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } };
  fileInput.onchange = () => takeFile(fileInput.files[0]);
  $('[data-replace]', sheet).onclick = () => fileInput.click();
  $('[data-remove]', sheet).onclick = () => { image = null; removeImage = true; f.photo_focus = null; markDirty(); paintImage(); update(); };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('is-over'); }));
  drop.addEventListener('drop', (e) => takeFile(e.dataTransfer.files[0]));
  const onPaste = (e) => { const file = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (file) { e.preventDefault(); takeFile(file); } };
  document.addEventListener('paste', onPaste);
  paintImage();

  // остальные поля
  form.addEventListener('input', (e) => {
    const n = e.target.name;
    if (!n) return;
    markDirty();
    if (n === 'name' && !slugTouched) form.slug.value = '';
    if (n === 'slug') slugTouched = Boolean(form.slug.value);
    if (['price', 'old_price', 'stock', 'reviews', 'popularity'].includes(n)) e.target.value = e.target.value.replace(/[^\d]/g, '');
    if (n === 'description') autosize(e.target);
    if (n === 'gaming') f.gaming = e.target.checked;
    showErr(n, '');
    update();
  });
  form.gaming.onchange = (e) => { f.gaming = e.target.checked; markDirty(); update(); };
  const autosize = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
  autosize(form.description);

  function collect() {
    const v = (k) => form[k].value.trim();
    return {
      ...f,
      name: v('name'), brand: v('brand'), slug: v('slug'), price: v('price'), old_price: v('old_price'), stock: v('stock') || 0,
      short: v('short'), description: v('description'), tags: v('tags'), photo_alt: v('photo_alt'), photo_author: v('photo_author'),
      rating: v('rating').replace(',', '.') || 0, reviews: v('reviews') || 0, popularity: v('popularity') || 50,
      specs: Object.fromEntries(f.specs.filter(([k, val]) => k.trim() && val.trim()).map(([k, val]) => [k.trim(), val.trim()])),
      gaming: form.gaming.checked,
    };
  }

  // живое превью карточки и шапки страницы товара
  function update() {
    const d = collect();
    const price = Number(d.price) || 0;
    const old = Number(d.old_price) || 0;
    $('[data-discount]', sheet).textContent = old > price && price ? `Скидка −${Math.round((1 - price / old) * 100)}%` : '';
    for (const k of ['short', 'description']) {
      const c = $(`[data-count-for="${k}"]`, sheet); const max = form[k].maxLength;
      c.textContent = form[k].value.length ? `${form[k].value.length} / ${max}` : '';
    }
    const p = {
      id: 0, slug: d.slug || 'preview', name: d.name || 'Название товара', brand: d.brand, price, old_price: old > price ? old : null,
      stock: Number(d.stock) || 0, badge: d.badge, highlights: d.highlights, gaming: d.gaming, rating: Number(d.rating) || 0,
      reviews: Number(d.reviews) || 0, photo_focus: d.photo_focus, photo_alt: d.photo_alt,
      image: image || (removeImage ? '' : previewUrl) || `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 5"><rect width="4" height="5" fill="#cfd6cd"/></svg>')}`,
    };
    $('[data-preview]', sheet).innerHTML = `<div class="grid a-grid1">${productCard(p)}</div>`;
    $$('img', $('[data-preview]', sheet)).forEach((x) => x.classList.add('is-loaded'));
    const cat = state.meta.categories.find((c) => c.slug === d.category)?.name || '';
    $('[data-preview-page]', sheet).innerHTML = `
      <small>${esc(cat)}${d.brand ? ` / ${esc(d.brand)}` : ''}</small>
      <b>${esc(p.name)}</b>
      ${hlList(p, 'hl-lg')}
      ${d.short ? `<p>${esc(d.short)}</p>` : ''}
      <span class="a-preview-price">${price ? fmt(price) : '— сом'}${p.old_price ? ` <s>${fmt(p.old_price)}</s>` : ''}</span>`;
  }
  update();

  // ошибки
  function showErr(key, text) {
    const el = $(`[data-err="${key}"]`, sheet);
    if (el) el.textContent = text;
    const input = form[key];
    if (input?.classList) input.classList.toggle('is-invalid', Boolean(text));
  }

  async function save() {
    const btn = $('[data-save]', sheet);
    const d = collect();
    // проверка до отправки — понятные сообщения сразу у поля
    const errs = {};
    if (d.name.length < 2) errs.name = 'Введите название';
    if (!d.brand) errs.brand = 'Укажите бренд';
    if (!d.category) errs.category = 'Выберите категорию';
    if (!(Number(d.price) > 0)) errs.price = 'Укажите цену';
    if (d.old_price && Number(d.old_price) <= Number(d.price)) errs.old_price = 'Старая цена должна быть больше новой';
    if (!image && (removeImage || !previewUrl) && isNew && !(await confirmBox({ title: 'Сохранить без фото?', text: 'В карточке будет серая заглушка. Фото можно добавить позже.', ok: 'Сохранить без фото' }))) return;
    for (const k of Object.keys(errs)) showErr(k, errs[k]);
    if (Object.keys(errs).length) return focusFirstError();

    btn.disabled = true; btn.innerHTML = 'Сохраняем…';
    try {
      const body = { ...d, image: image || undefined, remove_image: removeImage || undefined };
      const saved = isNew ? await req('POST', '/products', body) : await req('PUT', `/products/${product.id}`, body);
      dirty = false;
      close(true);
      toast(isNew ? `Товар «${saved.name}» добавлен на сайт` : 'Изменения сохранены');
      state.meta = await req('GET', '/meta');
      await loadProducts();
      const row = $(`.a-prow[data-id="${saved.id}"]`);
      if (row) { row.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); row.classList.add('is-flash'); }
    } catch (err) {
      btn.disabled = false; btn.innerHTML = `${icons.check}Сохранить`;
      if (err.silent) return;
      for (const [k, t] of Object.entries(err.errors || {})) showErr(k, t);
      toast(err.message, { error: true });
      focusFirstError();
    }
  }
  function focusFirstError() {
    const el = $$('.a-err', sheet).find((x) => x.textContent);
    el?.closest('.a-field, fieldset')?.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
    el?.closest('.a-field')?.querySelector('input, textarea, button')?.focus({ preventScroll: true });
  }

  async function close(force = false) {
    if (!force && dirty && !(await confirmBox({ title: 'Закрыть без сохранения?', text: 'Изменения в этом товаре пропадут.', ok: 'Закрыть', danger: true }))) return;
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('paste', onPaste);
    sheet.classList.remove('is-open');
    document.body.classList.remove('a-locked');
    setTimeout(() => sheet.remove(), reduced() ? 0 : 320);
  }
  function onKey(e) {
    if (document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  }
  document.addEventListener('keydown', onKey);
  $$('[data-close]', sheet).forEach((b) => { b.onclick = () => close(); });
  $('[data-save]', sheet).onclick = save;
  $('[data-delete]', sheet)?.addEventListener('click', async () => {
    await req('POST', `/products/${product.id}/hide`);
    dirty = false;
    close(true);
    await loadProducts();
    toast(`«${product.name}» удалён`, { action: 'Восстановить', onAction: async () => { await req('POST', `/products/${product.id}/restore`); await loadProducts(); } });
  });
  setTimeout(() => (isNew ? form.name : null)?.focus(), 250);
}

// Уменьшает фото до 1400 px по длинной стороне и сжимает в JPEG (быстрее грузится на сайте)
function shrink(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.86));
    };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    im.src = url;
  });
}

// ═════════════ ЗАКАЗЫ ═════════════
async function viewOrders() {
  $('#view').innerHTML = `
    <div class="a-bar">
      <div class="segmented a-seg2" data-oview>
        <button data-v="active">Заказы <b data-n="active"></b></button>
        <button data-v="trash">${icons.trash}Удалённые <b data-n="trash"></b></button>
      </div>
      <div class="a-search">${icons.search}<input class="input" type="search" placeholder="Номер, имя, телефон или C-0001" data-oq></div>
    </div>
    <div class="a-status-chips" data-schips></div>
    <div class="a-orders" data-olist><div class="a-loading">Загружаем заказы…</div></div>`;
  $$('[data-oview] button').forEach((b) => {
    b.onclick = () => { state.ordersView = b.dataset.v; state.statusFilter = ''; loadOrders(); };
  });
  $('[data-oq]').oninput = debounce(renderOrders, 150);
  await loadOrders();
}

async function loadOrders() {
  try { state.orders = await req('GET', `/orders${state.ordersView === 'trash' ? '?view=trash' : ''}`); } catch (err) { if (!err.silent) toast(err.message, { error: true }); return; }
  renderOrders();
}

const STATUS_CLS = { 'Новый': 'is-new', 'Подтверждён': 'is-ok', 'Готов к выдаче': 'is-ready', 'Доставляется': 'is-ready', 'Выполнен': 'is-done', 'Отменён': 'is-cancel' };

function renderOrders() {
  const list = $('[data-olist]');
  if (!list || !state.orders) return;
  const { items, counts } = state.orders;
  $$('[data-oview] button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === state.ordersView));
  $('[data-n="active"]').textContent = counts.active || '';
  $('[data-n="trash"]').textContent = counts.trash || '';
  setCount('orders', counts.byStatus['Новый'] || '');
  const trash = state.ordersView === 'trash';

  const chips = $('[data-schips]');
  chips.innerHTML = trash ? '<p class="a-hint">Удалённые заказы не видны в работе, но остаются в Excel серыми (Soft delete). Их можно восстановить. «Удалить навсегда» стирает заказ совсем (Hard delete).</p>'
    : [['', 'Все', counts.active], ...state.meta.statuses.map((s) => [s, s, counts.byStatus[s] || 0])]
      .map(([v, label, n]) => `<button class="chip" data-sf="${v}" aria-pressed="${state.statusFilter === v}">${label} <span class="n">${n || ''}</span></button>`).join('');
  $$('[data-sf]', chips).forEach((b) => { b.onclick = () => { state.statusFilter = b.dataset.sf; renderOrders(); }; });

  const q = ($('[data-oq]')?.value || '').trim().toLowerCase();
  const rows = items.filter((o) => (!state.statusFilter || o.status === state.statusFilter)
    && (!q || `${o.number} ${o.customer_name || o.name} ${o.phone} ${o.customer_code}`.toLowerCase().includes(q)));

  if (!rows.length) {
    list.innerHTML = `<div class="a-empty"><h3>${trash ? 'Удалённых заказов нет' : items.length ? 'Таких заказов нет' : 'Заказов пока нет'}</h3><p>${trash ? 'Сюда попадают заказы, которые вы удалите. Отсюда их можно восстановить.' : items.length ? 'Измените фильтр или поиск.' : 'Когда покупатель оформит заказ, он появится здесь, в Excel и в уведомлениях.'}</p></div>`;
    return;
  }
  const now = Date.now();
  list.innerHTML = rows.map((o, i) => {
    const overdue = !trash && o.status === 'Новый' && Date.parse(o.callback_by) < now;
    const qty = o.items.reduce((s, x) => s + x.qty, 0);
    return `
    <article class="a-order${overdue ? ' is-overdue' : ''}" data-id="${o.id}" style="--i:${i}">
      <div class="a-o-head">
        <b class="a-o-num">${esc(o.number)}</b>
        <span class="a-o-date">${dateTime(o.created_at)}</span>
        ${trash ? `<span class="a-pill is-muted">В корзине с ${dateTime(o.deleted_at)}</span>` : `
        <label class="a-status ${STATUS_CLS[o.status] || ''}"><span class="sr">Статус</span>
          <select data-status>${state.meta.statuses.map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></label>`}
      </div>
      <div class="a-o-body">
        <div class="a-o-customer">
          <b>${esc(o.customer_name || o.name)}</b>
          <span class="a-cid">${esc(o.customer_code)}</span>
          <a href="tel:${esc(o.phone.replace(/\s/g, ''))}">${icons.phone}${esc(o.phone)}</a>
        </div>
        <ul class="a-o-items">${o.items.map((x) => `<li><span>${esc(x.name)}</span><span>× ${x.qty}</span><span>${fmt(x.price * x.qty)}</span></li>`).join('')}</ul>
        <div class="a-o-sum"><b>${fmt(o.total)}</b><small>${qty} шт.${o.delivery_fee ? `, доставка ${fmt(o.delivery_fee)}` : ''}</small></div>
      </div>
      <div class="a-o-foot">
        <span>${o.delivery === 'courier' ? `${icons.truck}Курьер: ${esc(o.address || '')}${o.slot ? `, ${esc(o.slot)}` : ''}` : `${icons.store}Самовывоз`}</span>
        <span>${icons.card}${{ cash: 'Наличными', card: 'Картой', installment: 'Рассрочка' }[o.payment] || o.payment}</span>
        ${!trash && ['Новый', 'Подтверждён'].includes(o.status) ? `<span class="${overdue ? 'is-late' : ''}">${icons.clock}${overdue ? 'Просрочено: перезвонить до' : 'Перезвонить до'} ${timeOnly(o.callback_by)}</span>` : ''}
        ${o.comment ? `<span class="a-o-comment">«${esc(o.comment)}»</span>` : ''}
        <span class="a-o-actions">
          ${o.has_receipt ? `<a class="btn btn-quiet btn-sm" href="/api/admin/orders/${o.id}/receipt" target="_blank">${icons.file}Чек</a>` : ''}
          ${trash
            ? `<button class="btn btn-line btn-sm" data-restore>${icons.undo}Восстановить</button><button class="btn btn-danger btn-sm" data-hard>${icons.trash}Удалить навсегда</button>`
            : `<button class="btn btn-quiet btn-sm" data-soft>${icons.trash}Удалить</button>`}
        </span>
      </div>
    </article>`;
  }).join('');

  for (const el of $$('.a-order', list)) {
    const o = items.find((x) => x.id === Number(el.dataset.id));
    $('[data-status]', el)?.addEventListener('change', async (e) => {
      const prev = o.status;
      try {
        const r = await req('PATCH', `/orders/${o.id}`, { status: e.target.value });
        o.status = e.target.value;
        counts.byStatus[prev]--; counts.byStatus[o.status] = (counts.byStatus[o.status] || 0) + 1;
        toast(r?.stockReturned ? `${o.number}: отменён, товар вернулся на склад` : `${o.number}: ${o.status}`);
        renderOrders();
      } catch (err) { e.target.value = prev; toast(err.message, { error: true }); }
    });
    $('[data-soft]', el)?.addEventListener('click', async () => {
      await req('POST', `/orders/${o.id}/delete`);
      animateOut(el, loadOrders);
      toast(`${o.number} удалён${o.status !== 'Отменён' ? ', товар вернулся на склад' : ''}`, { action: 'Восстановить', onAction: async () => {
        try { await req('POST', `/orders/${o.id}/restore`); } catch (err) { toast(err.message, { error: true }); }
        loadOrders();
      } });
    });
    $('[data-restore]', el)?.addEventListener('click', async () => {
      await req('POST', `/orders/${o.id}/restore`);
      animateOut(el, loadOrders);
      toast(`${o.number} восстановлен`);
    });
    $('[data-hard]', el)?.addEventListener('click', async () => {
      if (!await confirmBox({ title: `Удалить ${o.number} навсегда?`, text: 'Заказ и его PDF-чек будут стёрты. В Excel останется только запись «удалён». Вернуть не получится.', ok: 'Удалить навсегда', danger: true })) return;
      await req('DELETE', `/orders/${o.id}`);
      animateOut(el, loadOrders);
      toast(`${o.number} удалён навсегда`);
    });
  }
}

// ═════════════ ПОКУПАТЕЛИ ═════════════
async function viewCustomers() {
  $('#view').innerHTML = `
    <div class="a-bar">
      <div class="a-search">${icons.search}<input class="input" type="search" placeholder="Имя, телефон или C-0001" data-cq></div>
    </div>
    <div class="a-table-wrap"><table class="a-table">
      <thead><tr><th>Customer ID</th><th>Full name</th><th>Телефон</th><th class="num">Заказов</th><th class="num">На сумму</th><th>Последний заказ</th></tr></thead>
      <tbody data-clist><tr><td colspan="6" class="a-loading">Загружаем…</td></tr></tbody>
    </table></div>`;
  let rows = [];
  try { rows = await req('GET', '/customers'); } catch (err) { if (!err.silent) toast(err.message, { error: true }); return; }
  const paint = () => {
    const q = $('[data-cq]').value.trim().toLowerCase();
    const list = rows.filter((c) => !q || `${c.code} ${c.full_name} ${c.phone}`.toLowerCase().includes(q));
    $('[data-clist]').innerHTML = list.map((c) => `
      <tr><td><span class="a-cid">${esc(c.code)}</span></td><td><b>${esc(c.full_name)}</b></td>
      <td><a href="tel:${esc(c.phone.replace(/\s/g, ''))}">${esc(c.phone)}</a></td>
      <td class="num">${c.orders}</td><td class="num">${fmt(c.spent)}</td><td>${c.last_order ? dateTime(c.last_order) : '—'}</td></tr>`).join('')
      || '<tr><td colspan="6" class="a-empty-cell">Покупателей пока нет. Они появляются после первого заказа.</td></tr>';
  };
  $('[data-cq]').oninput = paint;
  paint();
}

window.addEventListener('hashchange', async () => {
  const id = /^#edit=(\d+)$/.exec(location.hash)?.[1];
  if (!id && location.hash !== '#new') return;
  if (!state.products.length) await loadProducts();
  openEditor(location.hash === '#new' ? null : state.products.find((x) => x.id === Number(id)) || null);
});

// ───────────── старт ─────────────
(async () => {
  try {
    const me = await (await fetch('/api/admin/me')).json();
    if (me.admin) start(); else showLogin();
  } catch { app.innerHTML = '<section class="a-login"><div class="a-login-card"><h1>Нет связи с сервером</h1><p>Проверьте, что сервер запущен, и обновите страницу.</p></div></section>'; }
})();
