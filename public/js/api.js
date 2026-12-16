// Все запросы к нашему серверу (Express) собраны здесь.
// Фронтенд никогда не знает товары заранее — он всегда спрашивает API,
// а сервер берёт их из базы SQLite.

async function request(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error('Нет связи с сервером. Проверьте, что он запущен (npm start).');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Ошибка сервера (${res.status})`);
    err.status = res.status;
    err.details = data.errors;
    throw err;
  }
  return data;
}

// Запоминаем ответы, которые не меняются за время визита
const cache = new Map();
function cached(key, loader) {
  if (!cache.has(key)) cache.set(key, loader().catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
}

function query(params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    q.set(k, Array.isArray(v) ? v.join(',') : v === true ? '1' : v);
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const api = {
  config: () => cached('config', () => request('/api/config')),
  categories: () => cached('categories', () => request('/api/categories')),
  features: (category) => cached(`features:${category || ''}`, () => request(`/api/features${query({ category })}`)),
  brands: (category) => cached(`brands:${category || ''}`, () => request(`/api/brands${query({ category })}`)),
  products: (params) => request(`/api/products${query(params)}`),
  product: (idOrSlug) => request(`/api/products/${encodeURIComponent(idOrSlug)}`),
  byIds: (ids) => (ids.length
    ? request(`/api/products${query({ ids, limit: 50 })}`)
    : Promise.resolve({ items: [], total: 0 })),
  createOrder: (body) => request('/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }),
};
