// Главная страница
import { api } from '../api.js';
import { recent } from '../store.js';
import { rail, marquee } from '../drag.js';
import { initPage, $, productCard, skeletons, syncButtons, errorBox, fmt, plural, esc, photo, storeStatus, splitWords } from '../ui.js';

initPage('home');
splitWords($('#hero-title'));

// Открыт ли магазин прямо сейчас
function renderStatus() {
  const s = storeStatus();
  const el = $('#store-status');
  el.textContent = s.text;
  el.classList.toggle('is-open', s.open);
  el.classList.toggle('is-closed', !s.open);
}
renderStatus();
setInterval(renderStatus, 60_000);

// Полка категорий: в каждой — фото самого популярного товара
async function loadShelf() {
  const shelf = $('#shelf');
  try {
    const [cats, { items }] = await Promise.all([api.categories(), api.products({ sort: 'popular', limit: 100 })]);
    shelf.innerHTML = cats.map((c) => {
      const top = items.find((p) => p.category === c.slug);
      return `
        <a class="shelf-item" data-tilt href="catalog.html?category=${c.slug}">
          ${top ? photo(top) : ''}
          <span class="shelf-cap"><b>${esc(c.name)}</b><span>${c.count} ${plural(c.count, ['модель', 'модели', 'моделей'])}, от ${fmt(c.min_price)}</span></span>
        </a>`;
    }).join('');
  } catch (err) {
    shelf.outerHTML = errorBox(err.message);
  }
}

async function loadGrid(selector, params) {
  const box = $(selector);
  box.innerHTML = skeletons(4);
  try {
    const { items } = await api.products(params);
    box.innerHTML = items.map(productCard).join('');
    syncButtons(box);
  } catch (err) {
    box.innerHTML = errorBox(err.message);
  }
}

async function loadRecent() {
  const ids = recent.list().slice(0, 8);
  if (!ids.length) return;
  try {
    const { items } = await api.byIds(ids);
    const ordered = ids.map((id) => items.find((p) => p.id === id)).filter(Boolean);
    if (!ordered.length) return;
    $('#recent').innerHTML = ordered.map(productCard).join('');
    $('#recent-section').hidden = false;
    syncButtons($('#recent'));
  } catch { /* не критично */ }
}

// Витрина: бегущая лента со всеми товарами
async function loadShowcase() {
  const box = $('#showcase');
  try {
    // на витрине — то, чего нет в «Популярном», чтобы ленты не повторяли друг друга
    const [{ items: all }, { items: top }] = await Promise.all([
      api.products({ sort: 'new', limit: 100 }),
      api.products({ sort: 'popular', limit: 8 }),
    ]);
    const topIds = new Set(top.map((p) => p.id));
    const rest = all.filter((p) => !topIds.has(p.id));
    const items = rest.length >= 4 ? rest : all;
    const tile = (p) => `
      <a class="sc-item" href="product.html?id=${encodeURIComponent(p.slug)}" tabindex="-1">
        ${photo(p)}
        <span class="sc-name">${esc(p.name)}</span>
        <span class="sc-price">${fmt(p.price)}</span>
      </a>`;
    const row = items.map(tile).join('');
    box.innerHTML = `<div class="sc-track">${row}${row}</div>`;
    marquee(box, { prev: $('[data-prev="showcase"]'), next: $('[data-next="showcase"]') });
  } catch { box.remove(); }
}

loadShelf();
loadShowcase();
loadGrid('#hits', { sort: 'popular', limit: 8 });
loadGrid('#deals', { sale: 1, sort: 'discount', limit: 8 });
loadRecent();

// ленты товаров: стрелки, перетаскивание мышью, свайп пальцем
['hits', 'deals', 'recent'].forEach((id) => rail($(`#${id}`), { prev: $(`[data-prev="${id}"]`), next: $(`[data-next="${id}"]`) }));

// поиск в шапке прячем, пока на экране большой поиск под заголовком (два поиска подряд путают)
{
  const hero = $('.hero-search');
  const head = $('.header-search');
  if (hero && head && 'IntersectionObserver' in window) {
    head.classList.add('is-tucked');
    new IntersectionObserver(([e]) => head.classList.toggle('is-tucked', e.isIntersecting), { rootMargin: '-64px 0px 0px 0px' }).observe(hero);
  }
}
