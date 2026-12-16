// Визуальные эффекты: появление при прокрутке, «волна» на кнопках,
// заголовки по словам, лупа на фото, наклон плиток, плавная перестановка товаров.

const reduced = () => window.voltReduced();

// ── Появление блоков при прокрутке ──
let io;
export function reveal(root = document) {
  if (!io) {
    io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: .08 });
  }
  const sel = '.section-head, .shelf-item, .facts-strip > div, .promise > div, .faq details, .footer-grid > div, .grid, .showcase, .p-specs > div, .terms > div, .credits li';
  root.querySelectorAll(sel).forEach((el, i) => {
    if (el.dataset.rv) return;
    el.dataset.rv = '1';
    el.classList.add('rv');
    // соседи появляются по очереди
    const idx = [...el.parentElement.children].indexOf(el);
    el.style.setProperty('--rv', Math.min(idx, 8));
    if (reduced()) el.classList.add('in'); else io.observe(el);
  });
}

// ── Заголовок появляется по словам ──
export function splitWords(el) {
  if (!el || el.dataset.split || reduced()) return;
  el.dataset.split = '1';
  const words = el.textContent.trim().split(/\s+/);
  el.setAttribute('aria-label', el.textContent.trim());
  el.innerHTML = words.map((w, i) => `<span class="w" aria-hidden="true"><span style="--w:${i}">${w}</span></span>`).join(' ');
}

// ── «Волна» от точки нажатия на кнопках и чипах ──
function ripple(e) {
  const t = e.target.closest('.btn, .chip, .tool, .icon-btn, .cart-link');
  if (!t || t.disabled || reduced()) return;
  const r = t.getBoundingClientRect();
  const size = Math.max(r.width, r.height) * 2.2;
  const s = document.createElement('span');
  s.className = 'ripple';
  s.style.width = s.style.height = `${size}px`;
  s.style.left = `${e.clientX - r.left - size / 2}px`;
  s.style.top = `${e.clientY - r.top - size / 2}px`;
  if (getComputedStyle(t).position === 'static') t.style.position = 'relative';
  t.style.overflow = 'hidden';
  t.append(s);
  s.addEventListener('animationend', () => s.remove());
}

// ── Разлёт сердечек при добавлении в избранное ──
export function burst(el, color = 'var(--red)') {
  if (reduced() || !el) return;
  const r = el.getBoundingClientRect();
  for (let i = 0; i < 10; i++) {
    const p = document.createElement('i');
    p.className = 'burst';
    p.style.left = `${r.left + r.width / 2}px`;
    p.style.top = `${r.top + r.height / 2}px`;
    p.style.background = color;
    document.body.append(p);
    const a = (Math.PI * 2 * i) / 10 + Math.random() * .3;
    const d = 22 + Math.random() * 18;
    p.animate([
      { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(.2)`, opacity: 0 },
    ], { duration: 520, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => p.remove();
  }
}

// ── Лёгкий 3D-наклон плиток за курсором ──
function tilt(e) {
  const card = e.target.closest?.('[data-tilt]');
  document.querySelectorAll('[data-tilt].tilting').forEach((c) => { if (c !== card) { c.classList.remove('tilting'); c.style.removeProperty('--rx'); c.style.removeProperty('--ry'); } });
  if (!card || reduced() || e.pointerType === 'touch') return;
  const r = card.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width - .5;
  const y = (e.clientY - r.top) / r.height - .5;
  card.classList.add('tilting');
  card.style.setProperty('--ry', `${x * 8}deg`);
  card.style.setProperty('--rx', `${-y * 8}deg`);
  card.style.setProperty('--gx', `${(x + .5) * 100}%`);
  card.style.setProperty('--gy', `${(y + .5) * 100}%`);
}

// ── Лупа на фото товара ──
export function magnifier(ph) {
  if (!ph || reduced()) return;
  const img = ph.querySelector('img');
  ph.classList.add('zoomable');
  ph.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const r = ph.getBoundingClientRect();
    img.style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`;
    ph.classList.add('zooming');
  });
  ph.addEventListener('pointerleave', () => ph.classList.remove('zooming'));
}

// ── Плавная перестановка карточек при смене фильтров (FLIP) ──
export function flip(container, render) {
  if (reduced()) { render(); return; }
  const before = new Map();
  container.querySelectorAll('.item[data-id]').forEach((el) => before.set(el.dataset.id, el.getBoundingClientRect()));
  render();
  container.querySelectorAll('.item[data-id]').forEach((el) => {
    const old = before.get(el.dataset.id);
    if (!old) return; // новые карточки появятся своей анимацией
    el.classList.remove('enter');
    const now = el.getBoundingClientRect();
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    if (!dx && !dy) return;
    el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.22,.8,.24,1)' });
  });
}

export function initFx() {
  document.addEventListener('pointerdown', ripple);
  document.addEventListener('pointermove', tilt, { passive: true });
  reveal();
  // всё, что дорисовалось позже (товары с сервера), тоже появляется при прокрутке
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; reveal(); });
  }).observe(document.body, { childList: true, subtree: true });
}
