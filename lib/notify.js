// Уведомления о новых заказах.
// 1) Всплывающее уведомление Windows (на компьютере, где запущен сервер).
//    Нажмите на него — откроется PDF-чек.
// 2) Telegram (по желанию): сообщение + PDF-чек приходят вам в Telegram.
//    Нужно заполнить TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID в файле .env (см. .env.example).
const fs = require('node:fs');
const path = require('node:path');
const { exec } = require('node:child_process');
const { fmtDateTime } = require('./deadlines');
const { money, DELIVERY, PAYMENT } = require('./receipt');

let notifier = null;
try { notifier = require('node-notifier'); } catch { /* пакет не установлен — пропускаем */ }

function openFile(file) {
  const cmd = process.platform === 'win32' ? `start "" "${file}"`
    : process.platform === 'darwin' ? `open "${file}"` : `xdg-open "${file}"`;
  exec(cmd, () => {});
}

function summary(o) {
  const count = o.items.reduce((s, i) => s + i.qty, 0);
  return [
    `Новый заказ ${o.number}`,
    `${o.name}, ${o.phone}`,
    `${count} шт. на ${money(o.total)}, ${DELIVERY[o.delivery].toLowerCase()}, ${PAYMENT[o.payment].toLowerCase()}`,
    `Перезвонить до: ${fmtDateTime(new Date(o.callback_by))}`,
    `${o.delivery === 'courier' ? 'Доставить' : 'Выдать'} до: ${fmtDateTime(new Date(o.ready_by))}`,
  ];
}

function desktop(o) {
  if (!notifier || process.env.VERCEL || process.env.RENDER || process.env.VOLT_DESKTOP_NOTIFY === '0') return;
  const [title, who, what, callback] = summary(o);
  notifier.notify(
    {
      title,
      message: `${who}\n${what}\n${callback}`,
      sound: true,
      wait: true,
      appID: 'Вольт — заказы',
    },
    (err, response) => {
      if (!err && o.receipt && /activate|click/i.test(String(response))) openFile(o.receipt);
    },
  );
}

async function telegram(o) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  const caption = summary(o).join('\n').slice(0, 1000);
  try {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', caption);
    const pdf = fs.readFileSync(o.receipt);
    form.append('document', new Blob([pdf], { type: 'application/pdf' }), path.basename(o.receipt));
    const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(15000) });
    if (!res.ok) console.warn(`  ! Telegram ответил ошибкой ${res.status}: ${(await res.text()).slice(0, 200)}`);
  } catch (err) {
    console.warn(`  ! Не удалось отправить в Telegram: ${err.message}`);
  }
}

function notifyNewOrder(o) {
  const lines = summary(o);
  const bar = '━'.repeat(46);
  console.log(`\n${bar}\n🛒 ${lines.join('\n   ')}\n   Чек: ${o.receipt}\n${bar}\n`);
  desktop(o);
  telegram(o);
}

module.exports = { notifyNewOrder };
