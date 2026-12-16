// Каталог: фильтры, сортировка, поиск и избранное.
// Все фильтры хранятся в адресе страницы, поэтому ссылкой на подборку можно поделиться.
import { api } from '../api.js';
import { icons } from '../icons.js';
import { favs, onStoreChange } from '../store.js';
import { rangeSlider, dragSheet } from '../drag.js';
import { initPage, $, $$, productCard, skeletons, syncButtons, errorBox, esc, plural, fmt, mascotSVG, flip } from '../ui.js';

initPage('catalog');

const form = $('#filter-form');

// Состояние фильтров берём из адреса: catalog.html?category=audio&brand=Sony&max=40000
function readState() {
  const q = new URLSearchParams(location.search);
  return {
    category: q.get('category') || '',
    search: q.get('search') || '',
    brand: (q.get('brand') || '').split(',').filter(Boolean),
    min: q.get('min') || '',
    max: q.get('max') || '',
    inStock: q.get('inStock') === '1',
    sale: q.get('sale') === '1',
    sort: q.get('sort') || 'popular',
    fav: q.get('fav') === '1',
    feature: q.get('feature') || '',
  };
}
let state = readState();

function writeState(push = false) {
  const q = new URLSearchParams();
  if (state.category) q.set('category', state.category);
  if (state.search) q.set('search', state.search);
  if (state.brand.length) q.set('brand', state.brand.join(','));
  if (state.min) q.set('min', state.min);
  if (state.max) q.set('max', state.max);
  if (state.inStock) q.set('inStock', '1');
  if (state.sale) q.set('sale', '1');
  if (state.sort !== 'popular') q.set('sort', state.sort);
  if (state.fav) q.set('fav', '1');
  if (state.feature) q.set('feature', state.feature);
  const url = `catalog.html${q.toString() ? `?${q}` : ''}`;
  history[push ? 'pushState' : 'replaceState'](null, '', url);
}

let categories = [];

async function renderCategoryTabs() {
  categories = await api.categories();
  const all = categories.reduce((s, c) => s + c.count, 0);
  $('#cat-tabs').innerHTML = [
    `<button class="chip" data-cat="" aria-pressed="${!state.category && !state.fav}">Все <span class="n">${all}</span></button>`,
    ...categories.map((c) => `<button class="chip" data-cat="${c.slug}" aria-pressed="${state.category === c.slug && !state.fav}">${esc(c.name)} <span class="n">${c.count}</span></button>`),
    `<button class="chip" data-fav aria-pressed="${state.fav}">${icons.heart} Избранное</button>`,
  ].join('');
}

// Быстрые фильтры по фишкам, как на DNS: «Игровые», «IP68», «Шумоподавление»
let features = [];
async function renderFeatures() {
  const box = $('#feat-chips');
  features = state.fav ? [] : await api.features(state.category);
  if (state.feature && !features.some((f) => f.key === state.feature)) state.feature = '';
  box.innerHTML = features.map((f) => `<button class="fchip" data-feature="${esc(f.key)}" aria-pressed="${state.feature === f.key}">${f.key === 'gaming' ? icons.gamepad : ''}${esc(f.label)}<span class="n">${f.count}</span></button>`).join('');
  box.hidden = !features.length;
}

async function renderBrands() {
  const brands = await api.brands(state.category);
  // если выбранного бренда нет в новой категории — снимаем его
  state.brand = state.brand.filter((b) => brands.some((x) => x.brand === b));
  $('#brand-list').innerHTML = brands.map((b) => `
    <label class="f-opt"><input class="check" type="checkbox" name="brand" value="${esc(b.brand)}" ${state.brand.includes(b.brand) ? 'checked' : ''}>${esc(b.brand)}<span class="n">${b.count}</span></label>`).join('');
}

// Ползунок цены
let slider = null;
let bounds = { min: 0, max: 130000 };
const showRange = (a, b) => {
  $('#price-from').textContent = fmt(a);
  $('#price-to').textContent = fmt(b);
};
async function initSlider() {
  const { items } = await api.products({ sort: 'price-desc', limit: 1 });
  bounds.max = Math.ceil((items[0]?.price || 130000) / 5000) * 5000;
  slider = rangeSlider($('#price-range'), {
    min: 0, max: bounds.max, step: 500,
    from: Number(state.min) || 0, to: Number(state.max) || bounds.max,
    onInput: showRange,
    onChange: (a, b) => {
      state.min = a > 0 ? String(a) : '';
      state.max = b < bounds.max ? String(b) : '';
      update();
    },
  });
  showRange(Number(state.min) || 0, Number(state.max) || bounds.max);
}

function fillForm() {
  slider?.set(Number(state.min) || 0, Number(state.max) || bounds.max);
  showRange(Number(state.min) || 0, Number(state.max) || bounds.max);
  form.inStock.checked = state.inStock;
  form.sale.checked = state.sale;
  $('#sort').value = state.sort;
}

function renderHeading(total) {
  const cat = categories.find((c) => c.slug === state.category);
  let title = cat ? cat.name : 'Каталог';
  let sub = '';
  if (state.fav) { title = 'Избранное'; sub = 'Товары, которые вы сохранили. Хранятся в этом браузере.'; }
  if (state.search) { title = `Поиск: «${state.search}»`; sub = cat ? `В категории «${cat.name}»` : 'По всему каталогу'; }
  $('#title').textContent = title;
  $('#subtitle').textContent = sub;
  $('#crumb-current').textContent = title;
  document.title = `${title} — Вольт`;
  $('#count').textContent = `${total} ${plural(total, ['товар', 'товара', 'товаров'])}`;
  $('#apply-btn').textContent = total ? `Показать ${total} ${plural(total, ['товар', 'товара', 'товаров'])}` : 'Ничего не найдено';
}

function renderActiveChips() {
  const chips = [];
  const x = (label, key) => `<button class="chip chip-x" data-clear="${key}">${esc(label)} ${icons.close}</button>`;
  if (state.search) chips.push(x(`«${state.search}»`, 'search'));
  state.brand.forEach((b) => chips.push(x(b, `brand:${b}`)));
  if (state.min || state.max) {
    const label = state.min && state.max ? `${fmt(state.min)} – ${fmt(state.max)}` : state.min ? `от ${fmt(state.min)}` : `до ${fmt(state.max)}`;
    chips.push(x(label, 'price'));
  }
  if (state.inStock) chips.push(x('В наличии', 'inStock'));
  if (state.sale) chips.push(x('Со скидкой', 'sale'));
  if (chips.length > 1) chips.push('<button class="chip" data-clear="all">Сбросить всё</button>');
  $('#active-chips').innerHTML = chips.join('');
}

let requestId = 0;
async function load() {
  const my = ++requestId;
  const box = $('#results');
  if (!box.children.length) box.innerHTML = skeletons(6);
  else box.style.opacity = '.45';
  renderActiveChips();
  try {
    let params = {
      category: state.category, search: state.search, brand: state.brand,
      min: state.min, max: state.max, inStock: state.inStock, sale: state.sale, sort: state.sort,
      feature: state.feature,
    };
    if (state.fav) {
      const ids = favs.list();
      if (!ids.length) {
        renderHeading(0);
        box.innerHTML = emptyState('fav');
        return;
      }
      params = { ...params, ids };
    }
    const { items, total } = await api.products(params);
    if (my !== requestId) return;
    renderHeading(total);
    box.style.opacity = '';
    flip(box, () => { box.innerHTML = items.length ? items.map(productCard).join('') : emptyState(); });
    syncButtons(box);
  } catch (err) {
    if (my === requestId) { box.style.opacity = ''; box.innerHTML = errorBox(err.message); }
  }
}

function emptyState(kind) {
  if (kind === 'fav') {
    return `<div class="empty" style="grid-column:1/-1">
      <div class="mascot-inline">${mascotSVG('sleepy', .15)}</div>
      <h3>В избранном пока пусто</h3>
      <p>Нажмите на сердечко у товара, чтобы вернуться к нему позже.</p>
      <a class="btn btn-primary" href="catalog.html">Открыть каталог</a></div>`;
  }
  return `<div class="empty" style="grid-column:1/-1">
    <div class="mascot-inline">${mascotSVG('think', .3)}</div>
    <h3>Ничего не нашлось</h3>
    <p>Под эти условия нет товаров. Уберите часть фильтров или поищите по-другому.</p>
    <button class="btn btn-primary" data-clear="all">Сбросить фильтры</button></div>`;
}

async function update({ push = false, brands = false } = {}) {
  if (brands) await Promise.all([renderBrands(), renderFeatures()]);
  writeState(push);
  await load();
}

// ── События ──
$('#cat-tabs').addEventListener('click', async (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  if ('fav' in b.dataset) { state.fav = true; state.category = ''; }
  else { state.fav = false; state.category = b.dataset.cat; }
  $$('.chip', $('#cat-tabs')).forEach((c) => c.setAttribute('aria-pressed', c === b));
  update({ push: true, brands: true });
});

$('#feat-chips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-feature]');
  if (!b) return;
  state.feature = state.feature === b.dataset.feature ? '' : b.dataset.feature;
  $$('[data-feature]', $('#feat-chips')).forEach((c) => c.setAttribute('aria-pressed', c.dataset.feature === state.feature));
  update();
});

form.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name === 'brand') state.brand = $$('input[name="brand"]:checked', form).map((i) => i.value);
  if (t.name === 'inStock') state.inStock = t.checked;
  if (t.name === 'sale') state.sale = t.checked;
  update();
});
form.addEventListener('submit', (e) => e.preventDefault());

$('#sort').addEventListener('change', (e) => { state.sort = e.target.value; update(); });

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-clear]');
  if (!b) return;
  const key = b.dataset.clear;
  if (key === 'all') state = { ...state, search: '', brand: [], min: '', max: '', inStock: false, sale: false, feature: '' };
  else if (key === 'feature') { state.feature = ''; $$('[data-feature]').forEach((c) => c.setAttribute('aria-pressed', 'false')); }
  else if (key === 'search') state.search = '';
  else if (key === 'price') { state.min = ''; state.max = ''; }
  else if (key.startsWith('brand:')) state.brand = state.brand.filter((x) => x !== key.slice(6));
  else state[key] = false;
  fillForm();
  $$('input[name="brand"]', form).forEach((i) => { i.checked = state.brand.includes(i.value); });
  $$('[data-search] input').forEach((i) => { if (!state.search) { i.value = ''; i.closest('form').classList.remove('has-value'); } });
  update();
});

// Фильтры на телефоне открываются снизу
const filters = $('#filters');
const scrim = $('#scrim');
const toggleFilters = (open) => { filters.classList.toggle('is-open', open); scrim.classList.toggle('is-shown', open); document.body.style.overflow = open ? 'hidden' : ''; };
$('#open-filters').addEventListener('click', () => toggleFilters(true));
$$('[data-close-filters]').forEach((b) => b.addEventListener('click', () => toggleFilters(false)));
scrim.addEventListener('click', () => toggleFilters(false));
dragSheet(filters, $('#sheet-handle'), () => toggleFilters(false));

window.addEventListener('popstate', async () => {
  state = readState();
  fillForm();
  await renderCategoryTabs();
  await Promise.all([renderBrands(), renderFeatures()]);
  load();
});

// если в избранном что-то поменялось — обновляем список
onStoreChange((key) => { if (key === 'favs' && state.fav) load(); });

// ── Старт ──
(async () => {
  fillForm();
  try {
    await renderCategoryTabs();
    await Promise.all([renderBrands(), renderFeatures()]);
    await initSlider();
  } catch (err) {
    $('#results').innerHTML = errorBox(err.message);
    return;
  }
  load();
})();
