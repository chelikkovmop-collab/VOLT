// Вольтик — маскот магазина, маленькая батарейка.
// Его заряд показывает, сколько осталось до бесплатной доставки:
// чем больше в корзине, тем сильнее он заряжен. Реагирует на действия покупателя.

import { initAssistant, toggleChat, isChatOpen } from './assistant.js';
import { draggableDock } from './drag.js';

let uid = 0;

/** SVG Вольтика. mood: idle | happy | sleepy | think | party. charge: 0..1 */
export function mascotSVG(mood = 'idle', charge = .35, label = 'Вольтик') {
  const id = `mv${++uid}`;
  // Вольтик 2.0: батарейка цвета ценника «Вольта» с молнией на животе, большими глазами и ножками.
  // Заряд внутри поднимается, когда корзина приближается к бесплатной доставке.
  return `
  <svg class="volt m-${mood}" viewBox="0 0 80 104" role="img" aria-label="${label}" style="--charge:${Math.max(.08, Math.min(1, charge))}">
    <defs><clipPath id="${id}"><rect x="14" y="17" width="52" height="72" rx="20"/></clipPath></defs>
    <g class="v-spark"><path d="M64 2 55 14h6l-2 9 9-12h-6Z"/></g>
    <g class="v-arm v-arm-l"><path d="M13 60 q-9 3 -9 -6"/></g>
    <g class="v-arm v-arm-r"><path d="M67 60 q9 3 9 -6"/></g>
    <g class="v-feet"><rect x="24" y="90" width="11" height="9" rx="4.5"/><rect x="45" y="90" width="11" height="9" rx="4.5"/></g>
    <rect class="v-cap" x="31" y="6" width="18" height="11" rx="4"/>
    <rect class="v-body" x="12" y="15" width="56" height="76" rx="22"/>
    <g clip-path="url(#${id})"><rect class="v-charge" x="14" y="17" width="52" height="72"/></g>
    <path class="v-bolt" d="M43 64 33 77h6l-3 10 11-14h-6l2-9Z"/>
    <g class="v-face">
      <g class="v-whites"><ellipse cx="30" cy="42" rx="7.5" ry="8.5"/><ellipse cx="50" cy="42" rx="7.5" ry="8.5"/></g>
      <g class="v-eyes-open"><ellipse cx="31" cy="43.5" rx="3.6" ry="4.4"/><ellipse cx="51" cy="43.5" rx="3.6" ry="4.4"/><circle class="v-glint" cx="32.4" cy="41.6" r="1.2"/><circle class="v-glint" cx="52.4" cy="41.6" r="1.2"/></g>
      <g class="v-eyes-joy"><path d="M25 45 q5 -7 10 0"/><path d="M45 45 q5 -7 10 0"/></g>
      <g class="v-eyes-sleep"><path d="M25 44 q5 4 10 0"/><path d="M45 44 q5 4 10 0"/></g>
      <circle class="v-cheek" cx="22" cy="54" r="3.6"/><circle class="v-cheek" cx="58" cy="54" r="3.6"/>
      <path class="v-mouth v-mouth-idle" d="M35 55 q5 5 10 0"/>
      <path class="v-mouth v-mouth-happy" d="M33 53 q7 10 14 0 Z"/>
      <ellipse class="v-mouth v-mouth-o" cx="40" cy="57" rx="3" ry="3.4"/>
      <path class="v-mouth v-mouth-think" d="M35 57 h10"/>
    </g>
  </svg>`;
}

const TIPS = [
  'Нажмите «/», чтобы сразу искать по магазину.',
  'Можно сравнить до четырёх товаров: нажмите значок сравнения на карточке.',
  'Рассрочка 0% считается прямо в карточке товара: выберите 3, 6 или 12 месяцев.',
  'Закажите до 18:00, и курьер привезёт завтра.',
  'Сердечко сохраняет товар в избранное, даже если закрыть вкладку.',
];

// Совет Вольтика под каждую страницу: показывается один раз за визит
const PAGE_TIPS = {
  home: 'Я умею подбирать технику! Нажмите на меня и расскажите, что ищете.',
  catalog: 'Отметьте 2–4 товара значком ⇄, и я покажу их сравнение таблицей. Сомневаетесь? Спросите меня.',
  product: 'Хотите узнать, чем этот товар лучше похожих? Нажмите на меня.',
  about: 'Есть вопрос про доставку или гарантию? Спросите меня.',
};

let el = null;
let bubbleTimer = null;
let freeFrom = 5000;
let charge = 0;

function moodSet(mood, ms = 2200) {
  if (!el) return;
  const svg = el.querySelector('.volt');
  svg.setAttribute('class', `volt m-${mood}`);
  clearTimeout(moodSet.t);
  if (mood !== 'idle') moodSet.t = setTimeout(() => svg.setAttribute('class', 'volt m-idle'), ms);
}

function jump() {
  if (!el) return;
  const svg = el.querySelector('.volt');
  svg.classList.remove('jump'); void svg.getBoundingClientRect(); svg.classList.add('jump');
}

/** Показать реплику Вольтика */
export function mascotSay(text, mood = 'happy', { hold = 4200 } = {}) {
  if (!el) return;
  const bubble = el.querySelector('.volt-bubble');
  bubble.querySelector('p').textContent = text;
  el.classList.add('is-talking');
  moodSet(mood, hold);
  if (mood === 'happy' || mood === 'party') jump();
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => el.classList.remove('is-talking'), hold);
}

/** Обновить заряд по сумме корзины */
export function mascotCharge(sum) {
  charge = Math.min(1, sum / freeFrom);
  if (el) el.querySelector('.volt').style.setProperty('--charge', Math.max(.08, charge));
  if (el) el.querySelector('.volt-meter').textContent = sum ? `${Math.round(charge * 100)}%` : '';
}

export function deliveryLine(sum, fmt) {
  if (!sum) return 'Корзина пока пустая. Я заряжаюсь от покупок: на 100% доставка становится бесплатной.';
  if (sum >= freeFrom) return 'Заряд 100%: доставка курьером будет бесплатной.';
  return `До бесплатной доставки осталось ${fmt(freeFrom - sum)}.`;
}

/** Плавающий Вольтик в углу экрана */
export function initMascot({ fmt, getSum, free = 5000, page = '', openCompare = null }) {
  freeFrom = free;
  let hidden = false;
  try { hidden = sessionStorage.getItem('volt:mascot') === 'off'; } catch { /* ок */ }

  el = document.createElement('div');
  el.className = 'volt-dock';
  el.innerHTML = `
    <div class="volt-bubble" role="status" aria-live="polite"><p></p><button type="button" class="volt-close" aria-label="Скрыть Вольтика">×</button></div>
    <button type="button" class="volt-btn" aria-label="Вольтик: подсказка и заряд корзины">${mascotSVG('idle', .1)}<span class="volt-meter"></span></button>`;
  document.body.append(el);
  if (hidden) el.classList.add('is-off');
  dodgeButtons(el);
  draggableDock(el, el.querySelector('.volt-btn'));

  // ИИ-помощник: если на сервере есть ключ Gemini, клик открывает чат, иначе — подсказки
  let aiOn = false;
  fetch('/api/config').then((r) => r.json()).then((c) => { aiOn = Boolean(c.assistant); }).catch(() => {});
  initAssistant({
    page, dock: el, openCompare,
    avatar: mascotSVG('idle', .6),
    mood: (m, ms) => moodSet(m, ms),
    say: (t, m) => mascotSay(t, m),
  });

  let tip = 0;
  el.querySelector('.volt-btn').addEventListener('click', async () => {
    if (el.classList.contains('is-off')) {
      el.classList.remove('is-off');
      try { sessionStorage.removeItem('volt:mascot'); } catch { /* ок */ }
    }
    if (aiOn) {
      el.classList.remove('is-talking');
      toggleChat();
      return;
    }
    const sum = await getSum();
    const text = tip % 2 === 0 ? deliveryLine(sum, fmt) : TIPS[(tip >> 1) % TIPS.length];
    tip++;
    mascotSay(text, sum >= freeFrom ? 'party' : 'happy');
  });
  // клик по облачку с советом тоже открывает чат
  el.querySelector('.volt-bubble p').addEventListener('click', () => { if (aiOn) { el.classList.remove('is-talking'); toggleChat(true); } });

  // Вольтик «выходит» с советом к месту (один раз на странице за визит)
  const tipKey = `volt:tip:${page}`;
  let tipShown = false;
  try { tipShown = Boolean(sessionStorage.getItem(tipKey)); } catch { /* ок */ }
  if (PAGE_TIPS[page] && !tipShown) {
    setTimeout(() => {
      if (!el || el.classList.contains('is-off') || el.classList.contains('is-talking') || isChatOpen()) return;
      try { sessionStorage.setItem(tipKey, '1'); } catch { /* ок */ }
      el.classList.add('is-walking');
      setTimeout(() => {
        el.classList.remove('is-walking');
        mascotSay(PAGE_TIPS[page], 'happy', { hold: 7000 });
      }, window.voltReduced() ? 0 : 1300);
    }, 9000);
  }

  el.querySelector('.volt-close').addEventListener('click', (e) => {
    e.stopPropagation();
    el.classList.remove('is-talking');
    el.classList.add('is-off');
    try { sessionStorage.setItem('volt:mascot', 'off'); } catch { /* ок */ }
  });

  // моргание
  setInterval(() => {
    const svg = el.querySelector('.volt');
    if (!svg.classList.contains('m-idle')) return;
    svg.classList.add('blink');
    setTimeout(() => svg.classList.remove('blink'), 180);
  }, 4200);

  // приветствие при первом визите
  try {
    if (!localStorage.getItem('volt:hello')) {
      localStorage.setItem('volt:hello', '1');
      setTimeout(() => mascotSay('Привет, я Вольтик! Нажмите на меня, и я помогу подобрать технику. А мой заряд показывает, сколько осталось до бесплатной доставки.', 'happy', { hold: 6500 }), 1500);
    }
  } catch { /* ок */ }
}

// Вольтик не должен закрывать кнопки покупки: если он оказался поверх «В корзину»,
// «Оформить заказ» или панели сравнения, он подпрыгивает выше, а если выше места нет — прижимается к краю.
const CTA = '.btn-primary, .btn-lg, .compare-bar:not([hidden]), .buybar.is-on, .vchat-send, .search-pop';
function dodgeButtons(dock) {
  let raf = 0;
  const overlap = (a, b) => !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
  const check = () => {
    raf = 0;
    if (dock.classList.contains('is-dragging')) return;
    // считаем по «родному» месту Вольтика, без текущего сдвига
    const shift = parseFloat(dock.style.getPropertyValue('--dodge')) || 0;
    const raw = dock.querySelector('.volt-btn').getBoundingClientRect();
    const btn = { left: raw.left, right: raw.right, top: raw.top + shift, bottom: raw.bottom + shift };
    const pad = 10;
    const me = { left: btn.left - pad, right: btn.right + pad, top: btn.top - pad, bottom: btn.bottom + pad };
    let lift = 0;
    for (const n of document.querySelectorAll(CTA)) {
      if (dock.contains(n)) continue;
      const r = n.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
      if (overlap(me, r)) lift = Math.max(lift, me.bottom - r.top + 4);
    }
    const tuck = lift > 0 && btn.top - lift < 70;
    const next = tuck || !lift ? 0 : Math.round(lift);
    if (next !== shift) dock.style.setProperty('--dodge', `${next}px`);
    if (tuck !== dock.classList.contains('is-tucked')) dock.classList.toggle('is-tucked', tuck);
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(check); };
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  new MutationObserver((list) => { if (list.some((m) => !dock.contains(m.target))) schedule(); })
    .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  setTimeout(schedule, 300);
}

/** Конфетти — для успешного заказа */
export function confetti(origin) {
  if (window.voltReduced()) return;
  const r = origin.getBoundingClientRect();
  const colors = ['#1f4fe0', '#e4ff3f', '#38d6f5', '#ffb23e', '#b493ff'];
  for (let i = 0; i < 46; i++) {
    const p = document.createElement('i');
    p.className = 'confetti';
    p.style.background = colors[i % colors.length];
    p.style.left = `${r.left + r.width / 2}px`;
    p.style.top = `${r.top + r.height / 2}px`;
    document.body.append(p);
    const angle = Math.random() * Math.PI * 2;
    const dist = 80 + Math.random() * 180;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 120;
    p.animate([
      { transform: 'translate(0,0) rotate(0)', opacity: 1 },
      { transform: `translate(${dx}px, ${dy}px) rotate(${Math.random() * 540}deg)`, opacity: 1, offset: .6 },
      { transform: `translate(${dx * 1.1}px, ${dy + 220}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
    ], { duration: 1400 + Math.random() * 600, easing: 'cubic-bezier(.2,.6,.4,1)' }).onfinish = () => p.remove();
  }
}
