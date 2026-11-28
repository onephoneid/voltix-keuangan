// Bot Telegram Voltix: menjawab perintah dari pemilik toko.
// Telegram memanggil URL ini setiap ada pesan ke bot (diaktifkan lewat /api/telegram-setup).
// Hanya chat id di TELEGRAM_CHAT_ID yang dilayani, karena isinya data keuangan.

const crypto = require('crypto');
const { sendTelegram, esc } = require('./_telegram');
const { getCsv, num, rp, iso } = require('./_sheet');

const BULAN = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];
const BLN_SINGKAT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function webhookSecret() {
  return crypto.createHash('sha256').update('voltix-webhook:' + (process.env.TELEGRAM_BOT_TOKEN || '')).digest('hex').slice(0, 32);
}

function todayWib() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}
const isoOf = ({ y, m, d }) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const label = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${BLN_SINGKAT[m - 1]} ${y}`; };

// "hari ini", "kemarin", "28", "28 november", "28 nov 2026", "28/11", "28-11-2026"
function parseTanggal(text) {
  const t = text.toLowerCase();
  const now = todayWib();
  if (/kemarin/.test(t)) {
    const d = new Date(Date.UTC(now.y, now.m - 1, now.d - 1));
    return isoOf({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() });
  }
  let m = t.match(/(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?:\s*[\/\-.]\s*(\d{4}))?/);
  if (m) return isoOf({ y: m[3] ? +m[3] : now.y, m: +m[2], d: +m[1] });
  m = t.match(/(\d{1,2})\s+([a-z]{3,})(?:\s+(\d{4}))?/);
  if (m) {
    const bi = BULAN.findIndex((b) => b.startsWith(m[2].slice(0, 3)));
    if (bi >= 0) return isoOf({ y: m[3] ? +m[3] : now.y, m: bi + 1, d: +m[1] });
  }
  m = t.match(/\b(\d{1,2})\b/);
  if (m) return isoOf({ y: now.y, m: now.m, d: +m[1] });
  return isoOf(now); // default: hari ini
}

async function pesanan(tanggal) {
  const ob = await getCsv('Order Banner');
  const rows = ob.slice(1)
    .map((r) => ({ t: iso(r[0]), no: r[1], sn: r[2], uk: r[3], harga: num(r[4]), laba: num(r[10]), cat: r[13] || '' }))
    .filter((o) => o.t === tanggal && (o.harga || o.sn));
  if (!rows.length) return `📭 Belum ada pesanan tercatat untuk <b>${label(tanggal)}</b>.\n\nCatatan: pesanan masuk ke sheet setiap malam ±20.42 WIB setelah file export diunggah.`;
  const omzet = rows.reduce((a, o) => a + o.harga, 0);
  const laba = rows.reduce((a, o) => a + o.laba, 0);
  const list = rows.slice(0, 40).map((o, i) => `${i + 1}. ${esc(o.uk || '-')} · ${rp(o.harga)}${o.sn ? ` · <code>${esc(o.sn)}</code>` : ''}`);
  return [
    `🧾 <b>Pesanan ${label(tanggal)}</b>`,
    `Jumlah: <b>${rows.length}</b> · Omzet: <b>${rp(omzet)}</b> · Laba: <b>${rp(laba)}</b>`,
    '',
    ...list,
    rows.length > 40 ? `… dan ${rows.length - 40} lainnya` : '',
  ].filter((x) => x !== '').join('\n');
}

async function status() {
  const [dSum, stok] = await Promise.all([getCsv('Dashboard', 'A1:B16&headers=0'), getCsv('Stok', 'A3:F10&headers=0').catch(() => [])]);
  const lines = dSum
    .filter((r) => r[0] && String(r[1] ?? '').trim() !== '' && !/^(ringkasan|dashboard)/i.test(r[0]))
    .map((r) => `• ${esc(String(r[0]).trim())}: <b>${esc(String(r[1]).trim())}</b>`);
  const stokLines = stok
    .filter((r) => r[0] && !/^(barang|cara|stok)/i.test(String(r[0]).trim()))
    .map((r) => { const sisa = r[r.length - 1]; return `• ${esc(r[0])}: ${esc(sisa)}${num(sisa) <= 5 ? ' ⚠️' : ''}`; });
  return ['📊 <b>Ringkasan Keuangan Voltix</b>', '', ...lines, ...(stokLines.length ? ['', '📦 <b>Stok</b>', ...stokLines] : []),
    '', '🔗 https://voltix-keuangan.vercel.app/'].join('\n');
}

const MENU = [
  '👋 <b>Voltix Assistant</b>',
  '',
  'Perintah yang bisa dipakai:',
  '/status — saldo kas, omzet, laba & stok',
  '/hariini — pesanan hari ini',
  '/kemarin — pesanan kemarin',
  '<i>pesanan 28 november</i> — pesanan tanggal tertentu (bisa juga <i>pesanan 28</i> atau <i>pesanan 28/11</i>)',
  '',
  'Pesanan Shopee baru juga otomatis dikirim ke sini.',
].join('\n');

async function reply(chatId, text) {
  await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.status(200).send('ok'); return; }
  if (req.headers['x-telegram-bot-api-secret-token'] !== webhookSecret()) { res.status(401).send('no'); return; }

  const msg = (req.body && (req.body.message || req.body.edited_message)) || null;
  if (!msg || !msg.text) { res.status(200).send('ok'); return; }
  const chatId = String(msg.chat.id);
  const allowed = (process.env.TELEGRAM_CHAT_ID || '').split(',').map((s) => s.trim());

  try {
    if (!allowed.includes(chatId)) {
      await reply(chatId, 'Maaf, bot ini khusus untuk pemilik Voltix Printing.');
    } else {
      const t = msg.text.trim().toLowerCase().replace(/@\w+/, '');
      let out;
      if (/^\/?(start|help|menu|bantuan)\b/.test(t)) out = MENU;
      else if (/^\/?(status|saldo|ringkasan|laporan|kas)\b/.test(t)) out = await status();
      else if (/^\/?(hari\s?ini|hariini|today)\b/.test(t)) out = await pesanan(isoOf(todayWib()));
      else if (/^\/?kemarin\b/.test(t)) out = await pesanan(parseTanggal('kemarin'));
      else if (/(pesanan|order|orderan)/.test(t)) out = await pesanan(parseTanggal(t.replace(/.*?(pesanan|orderan|order)/, '')));
      else out = 'Saya belum paham perintah itu.\n\n' + MENU;
      await reply(chatId, out);
    }
  } catch (e) {
    await reply(chatId, '⚠️ Gagal membaca data: ' + esc(e.message)).catch(() => {});
  }
  res.status(200).send('ok');
};

module.exports.webhookSecret = webhookSecret;
module.exports.parseTanggal = parseTanggal;
module.exports.pesanan = pesanan;
module.exports.status = status;
