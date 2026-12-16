// Сроки по заказу: когда перезвонить и когда выдать / доставить.
// Всё считаем по времени Бишкека, даже если компьютер стоит в другом часовом поясе.
const TZ = 'Asia/Bishkek';
const OFFSET_MIN = 6 * 60; // Бишкек: UTC+6, без перехода на летнее время

const HOURS = { open: 10, close: 20 };  // магазин работает 10:00–20:00
const CALLBACK_MIN = 15;                 // перезваниваем в течение 15 минут
const CUTOFF = 18;                       // заказ до 18:00 — курьер привезёт завтра

// «Бишкекские» часы и дата для момента времени
function local(date) {
  const d = new Date(date.getTime() + OFFSET_MIN * 60000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes() };
}

// Момент времени из «бишкекских» даты и часов
function fromLocal(y, m, d, h, min = 0) {
  return new Date(Date.UTC(y, m, d, h, min) - OFFSET_MIN * 60000);
}

function addDays(l, days) {
  const t = fromLocal(l.y, l.m, l.d, 12);
  return local(new Date(t.getTime() + days * 86400000));
}

function computeDeadlines(now, delivery) {
  const l = local(now);
  const minutes = l.h * 60 + l.min;

  // Перезвонить
  let callbackBy;
  if (minutes >= HOURS.open * 60 && minutes < HOURS.close * 60 - CALLBACK_MIN) {
    callbackBy = new Date(now.getTime() + CALLBACK_MIN * 60000);
  } else {
    const day = minutes < HOURS.open * 60 ? l : addDays(l, 1);
    callbackBy = fromLocal(day.y, day.m, day.d, HOURS.open, CALLBACK_MIN);
  }

  // Выдать / доставить до конца рабочего дня
  let readyDay;
  if (delivery === 'courier') {
    readyDay = addDays(l, l.h < CUTOFF ? 1 : 2);
  } else {
    // самовывоз: соберём сегодня, если заказ пришёл в рабочее время, иначе — завтра
    readyDay = l.h >= HOURS.open && l.h < CUTOFF ? l : addDays(l, l.h < HOURS.open ? 0 : 1);
  }
  const readyBy = fromLocal(readyDay.y, readyDay.m, readyDay.d, HOURS.close);

  return { callbackBy, readyBy };
}

const fmtDateTime = (date) => new Intl.DateTimeFormat('ru-RU', {
  timeZone: TZ, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
}).format(date);

const fmtShort = (date) => new Intl.DateTimeFormat('ru-RU', {
  timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
}).format(date).replace(',', '');

const fileStamp = (date) => {
  const l = local(date);
  const p = (n) => String(n).padStart(2, '0');
  return `${l.y}-${p(l.m + 1)}-${p(l.d)}`;
};

module.exports = { computeDeadlines, fmtDateTime, fmtShort, fileStamp, HOURS };
