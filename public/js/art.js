// Рисунки устройств в SVG — вместо фотографий.
// Цвет корпуса берётся из базы (поле color). Чтобы поставить настоящее фото,
// достаточно заменить вызов deviceArt() на <img src="...">.

let uid = 0;

function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(v + (amount > 0 ? (255 - v) * amount : v * amount))));
  const r = ch(n >> 16), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function screenDefs(id) {
  return `<defs>
    <linearGradient id="s${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="var(--screen-a)"/><stop offset="1" stop-color="var(--screen-b)"/>
    </linearGradient>
    <radialGradient id="g${id}" cx=".75" cy=".25" r=".7">
      <stop offset="0" stop-color="var(--spark)" stop-opacity=".55"/><stop offset="1" stop-color="var(--spark)" stop-opacity="0"/>
    </radialGradient>
  </defs>`;
}

const EDGE = 'stroke="rgba(20,24,34,.14)" stroke-width="1"';
const shadow = (cx, w) => `<ellipse cx="${cx}" cy="184" rx="${w}" ry="6" fill="rgba(20,24,34,.10)"/>`;

const draw = {
  phone(c, id) {
    return `${shadow(100, 40)}
      <rect x="60" y="20" width="80" height="160" rx="18" fill="${c}" ${EDGE}/>
      <rect x="65" y="25" width="70" height="150" rx="14" fill="url(#s${id})"/>
      <rect x="65" y="25" width="70" height="150" rx="14" fill="url(#g${id})"/>
      <rect x="87" y="31" width="26" height="8" rx="4" fill="#0c0f17"/>
      <path d="M78 140 q22 -26 44 -6" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="2" stroke-linecap="round"/>
      <path d="M70 30 L96 30 L72 120 Z" fill="rgba(255,255,255,.06)"/>`;
  },
  laptop(c, id) {
    return `${shadow(100, 78)}
      <rect x="36" y="44" width="128" height="88" rx="8" fill="${c}" ${EDGE}/>
      <rect x="41" y="49" width="118" height="77" rx="4" fill="url(#s${id})"/>
      <rect x="41" y="49" width="118" height="77" rx="4" fill="url(#g${id})"/>
      <rect x="54" y="62" width="44" height="6" rx="3" fill="rgba(255,255,255,.22)"/>
      <rect x="54" y="74" width="28" height="6" rx="3" fill="rgba(255,255,255,.12)"/>
      <path d="M20 134 H180 L172 148 H28 Z" fill="${shade(c, .25)}" ${EDGE}/>
      <rect x="86" y="134" width="28" height="4" rx="2" fill="rgba(20,24,34,.16)"/>`;
  },
  headphones(c) {
    const pad = shade(c, -.35);
    return `${shadow(100, 58)}
      <path d="M50 118 V96 a50 50 0 0 1 100 0 V118" fill="none" stroke="${c}" stroke-width="11" stroke-linecap="round"/>
      <path d="M50 96 a50 50 0 0 1 100 0" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="3" stroke-linecap="round" transform="translate(0 -3)"/>
      <rect x="32" y="104" width="34" height="58" rx="16" fill="${c}" ${EDGE}/>
      <rect x="58" y="110" width="12" height="46" rx="6" fill="${pad}"/>
      <rect x="134" y="104" width="34" height="58" rx="16" fill="${c}" ${EDGE}/>
      <rect x="130" y="110" width="12" height="46" rx="6" fill="${pad}"/>`;
  },
  buds(c) {
    const dark = shade(c, -.18);
    return `${shadow(100, 50)}
      <rect x="56" y="104" width="88" height="70" rx="26" fill="${c}" ${EDGE}/>
      <path d="M57 126 H143" stroke="${dark}" stroke-width="1.5"/>
      <circle cx="100" cy="146" r="3" fill="var(--spark)" opacity=".9"/>
      <g transform="rotate(-16 76 64)">
        <ellipse cx="76" cy="58" rx="15" ry="17" fill="${c}" ${EDGE}/>
        <rect x="70" y="62" width="11" height="34" rx="5.5" fill="${c}" ${EDGE}/>
        <ellipse cx="72" cy="54" rx="6" ry="7" fill="${dark}" opacity=".6"/>
      </g>
      <g transform="rotate(16 124 64)">
        <ellipse cx="124" cy="58" rx="15" ry="17" fill="${c}" ${EDGE}/>
        <rect x="119" y="62" width="11" height="34" rx="5.5" fill="${c}" ${EDGE}/>
        <ellipse cx="128" cy="54" rx="6" ry="7" fill="${dark}" opacity=".6"/>
      </g>`;
  },
  watch(c) {
    const strap = shade(c, -.25);
    return `${shadow(100, 34)}
      <rect x="78" y="14" width="44" height="172" rx="14" fill="${strap}"/>
      <rect x="62" y="54" width="76" height="92" rx="24" fill="${c}" ${EDGE}/>
      <rect x="68" y="60" width="64" height="80" rx="19" fill="#0e1220"/>
      <rect x="138" y="80" width="6" height="18" rx="3" fill="${c}"/>
      <circle cx="100" cy="100" r="22" fill="none" stroke="var(--accent)" stroke-width="5" stroke-dasharray="104 200" stroke-linecap="round" transform="rotate(-90 100 100)"/>
      <circle cx="100" cy="100" r="14" fill="none" stroke="var(--spark)" stroke-width="5" stroke-dasharray="62 200" stroke-linecap="round" transform="rotate(-90 100 100)"/>
      <circle cx="100" cy="100" r="22" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="5"/>
      <circle cx="100" cy="100" r="14" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="5"/>`;
  },
};

/** SVG-рисунок устройства. kind: phone | laptop | headphones | buds | watch */
export function deviceArt(kind, color = '#8a93a3', label = '') {
  const id = ++uid;
  const body = (draw[kind] || draw.phone)(color, id);
  const a11y = label ? `role="img" aria-label="${label.replace(/"/g, '&quot;')}"` : 'aria-hidden="true"';
  return `<svg viewBox="0 0 200 200" ${a11y}>${screenDefs(id)}${body}</svg>`;
}

/** Рисунок для категории */
export const categoryArt = {
  smartphones: ['phone', '#9a9184'],
  laptops: ['laptop', '#a9b4c2'],
  audio: ['headphones', '#5b7fa6'],
  watches: ['watch', '#55606e'],
};
