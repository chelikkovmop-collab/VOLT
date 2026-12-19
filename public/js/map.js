// Карта магазина на OpenFreeMap (бесплатно, без ключа). Библиотека MapLibre отдаётся нашим сервером.
// Грузится, только когда до карты докрутили. Светлые темы — стиль Positron, тёмные — Fiord (сине-серый, читается лучше, чем Dark).
const STORE = { lng: 74.60263, lat: 42.87550 }; // Бишкек, пр. Чуй, 120 (OpenStreetMap)
const DARK = new Set(['amper', 'watt', 'tesla']);
const styleFor = (t) => `https://tiles.openfreemap.org/styles/${DARK.has(t) ? 'fiord' : 'positron'}`;
const BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2 4 13.5h6.5L9.5 22 20 9.5h-6.6z"/></svg>';
const LINK_2GIS = 'https://2gis.kg/bishkek/search/%D0%91%D0%B8%D1%88%D0%BA%D0%B5%D0%BA%2C%20%D0%BF%D1%80%D0%BE%D1%81%D0%BF%D0%B5%D0%BA%D1%82%20%D0%A7%D1%83%D0%B9%2C%20120';

function loadLib() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/vendor/maplibre/maplibre-gl.css';
  document.head.append(css);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/maplibre/maplibre-gl.js';
    s.onload = () => (window.maplibregl ? resolve(window.maplibregl) : reject(new Error('no maplibre')));
    s.onerror = reject;
    document.head.append(s);
  });
}

// подписи улиц и мест — по-русски, где в OpenStreetMap есть русское название
function russianLabels(map) {
  for (const layer of map.getStyle().layers) {
    if (layer.type !== 'symbol' || !layer.layout?.['text-field']) continue;
    try {
      map.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:ru'], ['get', 'name'], ['get', 'name_int']]);
    } catch { /* слой без названий */ }
  }
}

// тёмная карта: светлее улицы и дома, подписи белые с тёмной обводкой — чтобы всё читалось
function brighten(map) {
  for (const layer of map.getStyle().layers) {
    const set = (prop, val) => { try { map.setPaintProperty(layer.id, prop, val); } catch { /* у слоя нет свойства */ } };
    if (layer.type === 'symbol') {
      set('text-color', '#f1f4f8');
      set('text-halo-color', 'rgba(10,14,22,.9)');
      set('text-halo-width', 1.6);
    } else if (layer.type === 'line' && /road|street|highway|tunnel|bridge|path/i.test(layer.id) && !/casing|outline/i.test(layer.id)) {
      set('line-color', '#8fa1b8');
    } else if (layer.type === 'fill' && /building/i.test(layer.id)) {
      set('fill-color', '#4a5a70');
    }
  }
}

function build(maplibregl, box) {
  const canvas = box.querySelector('.map-canvas');
  const touch = matchMedia('(pointer: coarse)').matches;
  const theme = () => document.documentElement.dataset.theme || 'volt';
  let current = theme();

  const map = new maplibregl.Map({
    container: canvas,
    style: styleFor(current),
    center: [STORE.lng, STORE.lat],
    zoom: 16,
    minZoom: 10,
    maxZoom: 19,
    attributionControl: { compact: true },
    // на телефоне двигаем двумя пальцами, чтобы страница листалась одним
    cooperativeGestures: touch,
    locale: {
      'CooperativeGesturesHandler.MobileHelpText': 'Двигайте карту двумя пальцами',
      'CooperativeGesturesHandler.WindowsHelpText': 'Чтобы приблизить, зажмите Ctrl и крутите колёсико',
      'CooperativeGesturesHandler.MacHelpText': 'Чтобы приблизить, зажмите ⌘ и крутите колёсико',
      'NavigationControl.ZoomIn': 'Приблизить',
      'NavigationControl.ZoomOut': 'Отдалить',
      'Popup.Close': 'Закрыть',
    },
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  // на компьютере колёсико приближает карту только после щелчка по ней
  if (!touch) {
    map.scrollZoom.disable();
    const on = () => { map.scrollZoom.enable(); box.classList.add('is-active'); };
    const off = () => { map.scrollZoom.disable(); box.classList.remove('is-active'); };
    map.on('mousedown', on);
    box.addEventListener('mouseleave', off);
  }

  const pin = document.createElement('button');
  pin.type = 'button';
  pin.className = 'volt-pin';
  pin.setAttribute('aria-label', 'Магазин «Вольт»: адрес и часы работы');
  pin.innerHTML = BOLT;
  const popup = new maplibregl.Popup({ offset: [0, -40], closeButton: true, maxWidth: '260px' }).setHTML(
    `<b>Магазин «Вольт»</b>Бишкек, пр. Чуй, 120, первый этаж<br>Ежедневно 10:00–20:00<br><a href="${LINK_2GIS}" target="_blank" rel="noopener">Маршрут в 2ГИС</a>`,
  );
  new maplibregl.Marker({ element: pin, anchor: 'bottom' }).setLngLat([STORE.lng, STORE.lat]).setPopup(popup).addTo(map);

  map.on('style.load', () => {
    russianLabels(map);
    if (DARK.has(current)) brighten(map);
  });
  map.once('load', () => box.classList.add('is-ready'));
  map.on('error', (e) => { if (!box.classList.contains('is-ready') && /style|Failed to fetch/i.test(String(e?.error?.message))) fail(box); });

  // сменили тему сайта — меняем стиль карты (метка остаётся)
  new MutationObserver(() => {
    const t = theme();
    if (DARK.has(t) === DARK.has(current)) { current = t; return; }
    current = t;
    map.setStyle(styleFor(t));
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

function fail(box) {
  box.querySelector('.map-canvas').hidden = true;
  box.querySelector('.map-hint')?.remove();
  box.querySelector('.map-fallback').hidden = false;
}

export function initStoreMap(box) {
  if (!box) return;
  const start = () => loadLib().then((lib) => {
    try { build(lib, box); } catch { fail(box); } // например, браузер без WebGL
  }).catch(() => fail(box));
  if (!('IntersectionObserver' in window)) { start(); return; }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); start(); }
  }, { rootMargin: '300px' });
  io.observe(box);
}
