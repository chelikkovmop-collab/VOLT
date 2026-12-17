// Вольтик — маскот магазина, маленькая батарейка.
// Его заряд показывает, сколько осталось до бесплатной доставки:
// чем больше в корзине, тем сильнее он заряжен. Реагирует на действия покупателя.

import { draggableDock } from './drag.js';

let uid = 0;

/** SVG Вольтика. mood: idle | happy | sleepy | think | party. charge: 0..1 */
export function mascotSVG(mood = 'idle', charge = .35, label = 'Вольтик') {
  const id = `mv${++uid}`;
  return `
  <svg class="volt m-${mood}" viewBox="0 0 80 104" role="img" aria-label="${label}" style="--charge:${Math.max(.08, Math.min(1, charge))}">
    <defs><clipPath id="${id}"><rect x="15" y="19" width="50" height="72" rx="15"/></clipPath></defs>
    <g class="v-spark"><path d="M62 4 54 15h6l-2 8 8-11h-6Z"/></g>
    <g class="v-arm v-arm-l"><path d="M12 58 q-8 4 -9 -4"/></g>
    <g class="v-arm v-arm-r"><path d="M68 58 q8 4 9 -4"/></g>
    <rect class="v-cap" x="30" y="7" width="20" height="10" rx="4"/>
    <rect class="v-body" x="11" y="15" width="58" height="80" rx="19"/>
    <g clip-path="url(#${id})"><rect class="v-charge" x="15" y="19" width="50" height="72"/></g>
    <g class="v-face">
      <g class="v-eyes-open"><ellipse cx="31" cy="50" rx="3.6" ry="4.6"/><ellipse cx="49" cy="50" rx="3.6" ry="4.6"/></g>
      <g class="v-eyes-joy"><path d="M27 51 q4 -6 8 0"/><path d="M45 51 q4 -6 8 0"/></g>
      <g class="v-eyes-sleep"><path d="M27 51 q4 3 8 0"/><path d="M45 51 q4 3 8 0"/></g>
      <circle class="v-cheek" cx="24" cy="60" r="3.4"/><circle class="v-cheek" cx="56" cy="60" r="3.4"/>
      <path class="v-mouth v-mouth-idle" d="M35 61 q5 5 10 0"/>
      <path class="v-mouth v-mouth-happy" d="M33 59 q7 10 14 0 Z"/>
      <ellipse class="v-mouth v-mouth-o" cx="40" cy="63" rx="3" ry="3.4"/>
      <path class="v-mouth v-mouth-think" d="M35 63 h10"/>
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
export function initMascot({ fmt, getSum, free = 5000 }) {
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
  draggableDock(el, el.querySelector('.volt-btn'));

  let tip = 0;
  el.querySelector('.volt-btn').addEventListener('click', async () => {
    if (el.classList.contains('is-off')) {
      el.classList.remove('is-off');
      try { sessionStorage.removeItem('volt:mascot'); } catch { /* ок */ }
    }
    const sum = await getSum();
    const text = tip % 2 === 0 ? deliveryLine(sum, fmt) : TIPS[(tip >> 1) % TIPS.length];
    tip++;
    mascotSay(text, sum >= freeFrom ? 'party' : 'happy');
  });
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
      setTimeout(() => mascotSay('Привет, я Вольтик! Мой заряд показывает, сколько осталось до бесплатной доставки. Меня можно перетащить.', 'happy', { hold: 6500 }), 1500);
    }
  } catch { /* ок */ }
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
