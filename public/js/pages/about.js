// О нас: карта магазина, статус «открыто / закрыто» и авторы фотографий
import { initPage, $, esc, storeStatus, splitWords } from '../ui.js';
import { initStoreMap } from '../map.js';

initPage('about');
splitWords($('.about h1'));
initStoreMap($('.map-box'));

function renderStatus() {
  const s = storeStatus();
  const el = $('#open-status');
  el.textContent = s.text;
  el.classList.toggle('is-closed', !s.open);
}
renderStatus();
setInterval(renderStatus, 60_000);

fetch('/api/photo-credits')
  .then((r) => r.json())
  .then((list) => {
    $('#credits').innerHTML = list.map((c) => `
      <li>${esc(c.name)}: <a href="${c.page}" target="_blank" rel="noopener">${c.author ? `фото ${esc(c.author)}` : 'страница файла'}</a></li>`).join('');
  })
  .catch(() => {});
