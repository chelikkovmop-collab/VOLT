// Хранилище в браузере (localStorage): корзина, избранное, сравнение,
// недавно просмотренные товары и тема. Товары и цены здесь НЕ хранятся —
// только id; всё остальное каждый раз берём с сервера.

const PREFIX = 'volt:';
const listeners = new Set();

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* приватный режим */ }
  emit(key);
}

function emit(key) { listeners.forEach((fn) => fn(key)); }

/** Подписка на изменения: fn(key) — 'cart' | 'favs' | 'compare' | 'recent' | 'theme' */
export function onStoreChange(fn) { listeners.add(fn); }

// Синхронизация между вкладками
window.addEventListener('storage', (e) => {
  if (e.key && e.key.startsWith(PREFIX)) emit(e.key.slice(PREFIX.length));
});

export const MAX_QTY = 10;
export const MAX_COMPARE = 4;

export const cart = {
  items: () => read('cart', []),                       // [{ id, qty }]
  count: () => cart.items().reduce((s, i) => s + i.qty, 0),
  qty: (id) => cart.items().find((i) => i.id === id)?.qty || 0,
  has: (id) => cart.qty(id) > 0,
  add(id, qty = 1) {
    const items = cart.items();
    const row = items.find((i) => i.id === id);
    if (row) row.qty = Math.min(MAX_QTY, row.qty + qty);
    else items.push({ id, qty: Math.min(MAX_QTY, qty) });
    write('cart', items);
  },
  set(id, qty) {
    let items = cart.items();
    if (qty <= 0) items = items.filter((i) => i.id !== id);
    else {
      const row = items.find((i) => i.id === id);
      if (row) row.qty = Math.min(MAX_QTY, qty); else items.push({ id, qty });
    }
    write('cart', items);
  },
  remove: (id) => write('cart', cart.items().filter((i) => i.id !== id)),
  restore: (items) => write('cart', items),
  clear: () => write('cart', []),
};

function idList(key, max) {
  return {
    list: () => read(key, []),
    has: (id) => read(key, []).includes(id),
    toggle(id) {
      const list = read(key, []);
      const i = list.indexOf(id);
      if (i >= 0) { list.splice(i, 1); write(key, list); return { on: false }; }
      if (max && list.length >= max) return { on: false, full: true };
      list.push(id);
      write(key, list);
      return { on: true };
    },
    remove: (id) => write(key, read(key, []).filter((x) => x !== id)),
    clear: () => write(key, []),
  };
}

export const favs = idList('favs');
export const compare = idList('compare', MAX_COMPARE);

export const recent = {
  list: () => read('recent', []),
  push(id) {
    const list = read('recent', []).filter((x) => x !== id);
    list.unshift(id);
    write('recent', list.slice(0, 8));
  },
};

export const theme = {
  get: () => read('theme', null),
  set: (value) => write('theme', value),
};

export const draft = {
  get: () => read('draft', {}),
  set: (value) => write('draft', value),
};
