// Всё, что можно тянуть и листать: ленты товаров, витрина, фото товара,
// ползунок цены, строки корзины, шторка фильтров и сам Вольтик.

const reduced = () => window.voltReduced();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// После перетаскивания не считаем отпускание кнопки «кликом»
function swallowClick(el) {
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  el.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => el.removeEventListener('click', stop, { capture: true }), 50);
}

// ── Лента товаров: тянуть мышью, листать стрелками, на телефоне — пальцем ──
export function rail(track, { prev, next, snapItems = true } = {}) {
  if (!track || track.dataset.rail) return;
  track.dataset.rail = '1';
  let down = false, startX = 0, startScroll = 0, moved = false, lastX = 0, lastT = 0, vel = 0, raf = 0;

  track.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return; // палец листает сам
    down = true; moved = false;
    startX = lastX = e.clientX; lastT = performance.now();
    startScroll = track.scrollLeft;
    cancelAnimationFrame(raf);
  });
  window.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) > 5) { moved = true; track.classList.add('is-dragging'); }
    if (!moved) return;
    track.scrollLeft = startScroll - dx;
    const now = performance.now();
    vel = (e.clientX - lastX) / Math.max(1, now - lastT);
    lastX = e.clientX; lastT = now;
  });
  window.addEventListener('pointerup', () => {
    if (!down) return;
    down = false;
    if (!moved) return;
    swallowClick(track);
    // инерция, затем мягкая доводка до ближайшей карточки
    let v = vel * 16;
    const glide = () => {
      v *= .92;
      track.scrollLeft -= v;
      if (Math.abs(v) > .5) raf = requestAnimationFrame(glide);
      else { track.classList.remove('is-dragging'); snap(); }
    };
    if (reduced()) { track.classList.remove('is-dragging'); snap(); } else glide();
  });

  function step() {
    const first = track.firstElementChild;
    if (!first) return track.clientWidth;
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    return first.getBoundingClientRect().width + gap;
  }
  function snap() {
    if (!snapItems) return;
    const s = step();
    track.scrollTo({ left: Math.round(track.scrollLeft / s) * s, behavior: 'smooth' });
  }
  const perView = () => Math.max(1, Math.round(track.clientWidth / step()));
  prev?.addEventListener('click', () => track.scrollBy({ left: -step() * perView(), behavior: 'smooth' }));
  next?.addEventListener('click', () => track.scrollBy({ left: step() * perView(), behavior: 'smooth' }));

  const update = () => {
    const max = track.scrollWidth - track.clientWidth - 2;
    if (prev) prev.disabled = track.scrollLeft <= 8;
    if (next) next.disabled = track.scrollLeft >= max - 6;
    track.closest('.rail-wrap')?.classList.toggle('no-scroll', max <= 0);
  };
  track.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(track);
  new MutationObserver(update).observe(track, { childList: true });
  update();
}

// ── Витрина: едет сама, её можно схватить и протащить в любую сторону ──
export function marquee(box, { prev, next } = {}) {
  const track = box.querySelector('.sc-track');
  if (!track) return;
  let x = 0, half = 0, speed = reduced() ? 0 : -0.35, hover = false;
  let down = false, startX = 0, startOffset = 0, moved = false, lastX = 0, vel = 0, inertia = 0;
  let target = null;      // куда плавно доехать после нажатия на стрелку
  let pausedUntil = 0;    // после действия человека лента ненадолго стоит
  const pause = (ms = 5000) => { pausedUntil = performance.now() + ms; };
  const measure = () => { half = track.scrollWidth / 2; };
  measure();
  new ResizeObserver(measure).observe(track);

  const shift = (d) => { x += d; if (target !== null) target += d; };
  const wrap = () => { if (half) { while (x <= -half) shift(half); while (x > 0) shift(-half); } };
  const frame = (now) => {
    if (!down) {
      if (target !== null) {
        x += (target - x) * 0.16;
        if (Math.abs(target - x) < 0.5) { x = target; target = null; }
      } else if (Math.abs(inertia) > .05) { x += inertia; inertia *= .94; }
      else if (!hover && now > pausedUntil) x += speed;
    }
    wrap();
    track.style.transform = `translate3d(${x}px,0,0)`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // стрелки: сдвиг ровно на одну карточку
  const step = (dir) => {
    const item = track.querySelector('.sc-item');
    if (!item) return;
    const w = item.getBoundingClientRect().width + parseFloat(getComputedStyle(track).columnGap || getComputedStyle(track).gap || 0);
    inertia = 0;
    const base = target ?? x;
    target = Math.round((base - dir * w) / w) * w;
    if (reduced()) { x = target; target = null; }
    pause();
  };
  prev?.addEventListener('click', () => step(-1));
  next?.addEventListener('click', () => step(1));

  box.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hover = true; });
  box.addEventListener('pointerleave', () => { hover = false; });
  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    down = true; moved = false; inertia = 0; target = null;
    startX = lastX = e.clientX; startOffset = x;
    pause();
    box.setPointerCapture(e.pointerId);
  });
  box.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) > 5) { moved = true; box.classList.add('is-dragging'); }
    if (!moved) return;
    x = startOffset + dx;
    vel = e.clientX - lastX;
    lastX = e.clientX;
  });
  const end = (e) => {
    if (!down) return;
    down = false;
    pause();
    box.classList.remove('is-dragging');
    if (moved) { inertia = vel; swallowClick(box); }
    else {
      // обычный клик по товару
      const link = document.elementFromPoint(e.clientX, e.clientY)?.closest('a.sc-item');
      if (link) link.click();
    }
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
}

// ── Фото товара: смахнуть влево/вправо — соседний товар ──
export function swipeGallery(el, { onPrev, onNext }) {
  let down = false, startX = 0, startY = 0, dx = 0, locked = null;
  const img = () => el.querySelector('.ph');
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    down = true; startX = e.clientX; startY = e.clientY; dx = 0; locked = null;
  });
  el.addEventListener('pointermove', (e) => {
    if (!down) return;
    const mx = e.clientX - startX, my = e.clientY - startY;
    if (locked === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) locked = Math.abs(mx) > Math.abs(my);
    if (!locked) return;
    dx = mx;
    el.setPointerCapture(e.pointerId);
    el.classList.add('is-swiping');
    img().style.transform = `translateX(${dx * .6}px) rotate(${dx * .01}deg)`;
    img().style.opacity = String(1 - Math.min(.5, Math.abs(dx) / 600));
  });
  const end = () => {
    if (!down) return;
    down = false;
    el.classList.remove('is-swiping');
    const ph = img();
    if (Math.abs(dx) > 90) {
      swallowClick(el);
      ph.style.transition = 'transform .25s ease-in, opacity .25s';
      ph.style.transform = `translateX(${Math.sign(dx) * 60}%)`;
      ph.style.opacity = '0';
      setTimeout(() => (dx < 0 ? onNext() : onPrev()), 180);
    } else {
      ph.style.transition = 'transform .35s cubic-bezier(.22,.8,.24,1), opacity .3s';
      ph.style.transform = '';
      ph.style.opacity = '';
      setTimeout(() => { ph.style.transition = ''; }, 360);
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// ── Ползунок цены с двумя ручками ──
export function rangeSlider(root, { min, max, step = 500, from, to, onInput, onChange }) {
  root.innerHTML = `
    <div class="rs-track"><div class="rs-fill"></div>
      <button type="button" class="rs-thumb" data-h="lo" role="slider" aria-label="Цена от"></button>
      <button type="button" class="rs-thumb" data-h="hi" role="slider" aria-label="Цена до"></button>
    </div>`;
  const track = root.querySelector('.rs-track');
  const fill = root.querySelector('.rs-fill');
  const lo = root.querySelector('[data-h="lo"]');
  const hi = root.querySelector('[data-h="hi"]');
  let a = from ?? min, b = to ?? max;
  const pct = (v) => ((v - min) / (max - min)) * 100;
  const render = () => {
    lo.style.left = `${pct(a)}%`; hi.style.left = `${pct(b)}%`;
    fill.style.left = `${pct(a)}%`; fill.style.width = `${pct(b) - pct(a)}%`;
    lo.setAttribute('aria-valuenow', a); hi.setAttribute('aria-valuenow', b);
  };
  const fromPointer = (clientX) => {
    const r = track.getBoundingClientRect();
    const v = min + clamp((clientX - r.left) / r.width, 0, 1) * (max - min);
    return Math.round(v / step) * step;
  };
  let active = null;
  const move = (e) => {
    if (!active) return;
    const v = fromPointer(e.clientX);
    if (active === lo) a = clamp(v, min, b - step); else b = clamp(v, a + step, max);
    render(); onInput?.(a, b);
  };
  [lo, hi].forEach((t) => {
    t.addEventListener('pointerdown', (e) => { active = t; t.setPointerCapture(e.pointerId); t.classList.add('is-active'); });
    t.addEventListener('pointermove', move);
    t.addEventListener('pointerup', () => { t.classList.remove('is-active'); active = null; onChange?.(a, b); });
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : 0;
      if (!d) return;
      e.preventDefault();
      if (t === lo) a = clamp(a + d, min, b - step); else b = clamp(b + d, a + step, max);
      render(); onInput?.(a, b); onChange?.(a, b);
    });
  });
  track.addEventListener('pointerdown', (e) => {
    if (e.target.classList.contains('rs-thumb')) return;
    const v = fromPointer(e.clientX);
    active = Math.abs(v - a) < Math.abs(v - b) ? lo : hi;
    active.setPointerCapture(e.pointerId);
    active.classList.add('is-active');
    move(e);
  });
  render();
  return { set(na, nb) { a = na ?? min; b = nb ?? max; render(); } };
}

// ── Строка корзины: смахнуть влево — удалить ──
export function swipeToDelete(row, onDelete) {
  let down = false, startX = 0, startY = 0, dx = 0, locked = null;
  row.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, a, input')) return;
    down = true; startX = e.clientX; startY = e.clientY; dx = 0; locked = null;
  });
  row.addEventListener('pointermove', (e) => {
    if (!down) return;
    const mx = e.clientX - startX, my = e.clientY - startY;
    if (locked === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) locked = Math.abs(mx) > Math.abs(my);
    if (!locked) return;
    row.setPointerCapture(e.pointerId);
    dx = Math.min(0, mx);
    row.classList.add('is-swiping');
    row.style.setProperty('--sx', `${dx}px`);
    row.classList.toggle('will-delete', dx < -row.offsetWidth * .3);
  });
  const end = () => {
    if (!down) return;
    down = false;
    row.classList.remove('is-swiping');
    if (dx < -row.offsetWidth * .3) { row.style.setProperty('--sx', '-110%'); setTimeout(onDelete, 220); }
    else { row.style.setProperty('--sx', '0px'); row.classList.remove('will-delete'); }
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
}

// ── Шторка (фильтры на телефоне): потянуть вниз — закрыть ──
export function dragSheet(sheet, handle, onClose) {
  let down = false, startY = 0, dy = 0;
  handle.addEventListener('pointerdown', (e) => { down = true; startY = e.clientY; dy = 0; handle.setPointerCapture(e.pointerId); sheet.style.transition = 'none'; });
  handle.addEventListener('pointermove', (e) => {
    if (!down) return;
    dy = Math.max(0, e.clientY - startY);
    sheet.style.transform = `translateY(${dy}px)`;
  });
  const end = () => {
    if (!down) return;
    down = false;
    sheet.style.transition = '';
    sheet.style.transform = '';
    if (dy > 90) onClose();
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

// ── Перетаскиваемый Вольтик: прилипает к ближайшему краю ──
export function draggableDock(dock, handle) {
  const KEY = 'volt:dock';
  const place = (pos) => {
    if (!pos) return;
    dock.style.top = `${clamp(pos.y, 70, innerHeight - 110)}px`;
    dock.style.bottom = 'auto';
    dock.classList.toggle('on-left', pos.side === 'left');
  };
  try { place(JSON.parse(localStorage.getItem(KEY))); } catch { /* ок */ }

  let down = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    down = true; moved = false; sx = e.clientX; sy = e.clientY;
    const r = dock.getBoundingClientRect();
    ox = sx - r.left; oy = sy - r.top;
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!down) return;
    if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) > 6) { moved = true; dock.classList.add('is-dragging'); }
    if (!moved) return;
    dock.style.left = `${e.clientX - ox}px`;
    dock.style.right = 'auto';
    dock.style.top = `${e.clientY - oy}px`;
    dock.style.bottom = 'auto';
  });
  handle.addEventListener('pointerup', (e) => {
    if (!down) return;
    down = false;
    if (!moved) return;
    swallowClick(handle);
    dock.classList.remove('is-dragging');
    const side = e.clientX < innerWidth / 2 ? 'left' : 'right';
    const pos = { side, y: e.clientY - oy };
    dock.style.left = ''; dock.style.right = '';
    place(pos);
    try { localStorage.setItem(KEY, JSON.stringify(pos)); } catch { /* ок */ }
  });
}
