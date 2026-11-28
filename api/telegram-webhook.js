// Bot Telegram Voltix: menjawab perintah dari pemilik toko.
// Telegram memanggil URL ini setiap ada pesan ke bot (diaktifkan lewat /api/telegram-setup).
// Hanya chat id di TELEGRAM_CHAT_ID yang dilayani, karena isinya data keuangan.

const crypto = require('crypto');
const { sendTelegram, esc } = require('./_telegram');
const { getCsv, num, rp, iso } = require('./_sheet');
const { hitung, bersihShopee } = require('./_vendor');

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
    .map((r) => ({ t: iso(r[0]), no: r[1], sn: r[2], uk: r[3], harga: num(r[4]), vendor: num(r[6]), lain: num(r[8]), laba: num(r[10]), cat: r[13] || '' }))
    .filter((o) => o.t === tanggal && (o.harga || o.sn));
  if (!rows.length) return `📭 Belum ada pesanan tercatat untuk <b>${label(tanggal)}</b>.\n\nCatatan: pesanan masuk ke sheet setiap malam ±20.42 WIB setelah file export diunggah.`;
  const sum = (f) => rows.reduce((a, o) => a + f(o), 0);
  const omzet = sum((o) => o.harga), vendor = sum((o) => o.vendor), lain = sum((o) => o.lain);
  const untung = omzet - vendor - lain;
  const list = rows.slice(0, 30).map((o, i) => {
    const u = o.harga - o.vendor - o.lain;
    return `${i + 1}. <b>${esc(o.uk || '-')}</b>${o.sn ? ` · <code>${esc(o.sn)}</code>` : ''}\n` +
      `    ${rp(o.harga)} − vendor ${rp(o.vendor)}${o.lain ? ` − lain ${rp(o.lain)}` : ''} = <b>${u < 0 ? '🔻' : ''}${rp(u)}</b>`;
  });
  return [
    `🧾 <b>Pesanan ${label(tanggal)}</b> — ${rows.length} order`,
    '',
    ...list,
    rows.length > 30 ? `… dan ${rows.length - 30} lainnya` : null,
    '',
    `💰 Dari Shopee (setelah potongan): <b>${rp(omzet)}</b>`,
    `🏭 Vendor (Rp15.315/m² + PPN 11%): <b>−${rp(vendor)}</b>`,
    `📦 Biaya lain/stand: <b>−${rp(lain)}</b>`,
    `✅ <b>Untung: ${rp(untung)}</b>`,
  ].filter((x) => x !== null).join('\n');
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

// "hitung 200x100 85000", "hitung 60x160 2 150000", "hitung 60x160 x2 150rb"
function angka(s) {
  return [...s.matchAll(/(\d[\d.,]*)\s*(rb|ribu|k|jt)?/g)].map((x) => {
    let n = Number(x[1].replace(/[.,]/g, ''));
    if (x[2] === 'jt') n *= 1e6; else if (x[2]) n *= 1000;
    return n;
  });
}

// "hitung nfc 45000", "hitung nfc stand 2 45000"
function kalkulatorNfc(t) {
  const stand = /stand/.test(t);
  const nums = angka(t.replace(/.*?nfc/, ''));
  let qty = 1, harga = 0;
  if (nums.length >= 2) { qty = nums[0] || 1; harga = nums[nums.length - 1]; } else if (nums.length === 1) harga = nums[0];
  const kartu = 5000 * qty, st = stand ? 5000 * qty : 0, lain = stand ? 0 : 2000;
  const bersih = harga ? bersihShopee(harga) : 0;
  const untung = bersih - kartu - st - lain;
  return [
    `🧮 <b>Kartu NFC${stand ? ' + stand' : ''}${qty > 1 ? ` × ${qty}` : ''}</b>`,
    harga ? `Harga di Shopee: ${rp(harga)}` : '',
    harga ? `Diterima setelah potongan Shopee (±21,5% − 1.250): <b>${rp(bersih)}</b>` : '',
    `Modal kartu NFC (Rp5.000/pcs): <b>−${rp(kartu)}</b>`,
    stand ? `Stand kartu NFC (Rp5.000/pcs): <b>−${rp(st)}</b>` : `Biaya lain: <b>−${rp(lain)}</b>`,
    harga ? `✅ <b>Untung: ${untung < 0 ? '🔻' : ''}${rp(untung)}</b>` : 'Tambahkan harga Shopee, contoh: hitung nfc stand 2 45000',
  ].filter(Boolean).join('\n');
}

function kalkulator(t) {
  if (/nfc/.test(t)) return kalkulatorNfc(t);
  const m = t.match(/(\d{2,3})\s*x\s*(\d{2,3})/);
  if (!m) return 'Format: <i>hitung 200x100 85000</i>\nAtau dengan jumlah: <i>hitung 60x160 2 150000</i>\n(harga = harga jual di Shopee, total untuk semua pcs)';
  const p = +m[1], l = +m[2];
  const rest = t.slice(m.index + m[0].length);
  const nums = [...rest.matchAll(/(\d[\d.,]*)\s*(rb|ribu|k|jt)?/g)].map((x) => {
    let n = Number(x[1].replace(/[.,]/g, ''));
    if (x[2] === 'jt') n *= 1e6; else if (x[2]) n *= 1000;
    return n;
  });
  let qty = 1, harga = 0;
  if (nums.length >= 2) { qty = nums[0] || 1; harga = nums[nums.length - 1]; } else if (nums.length === 1) harga = nums[0];
  const v = hitung(p, l, qty, harga);
  const tagih = p === 50 && l === 50 ? ' (ditagih 100x100)' : '';
  return [
    `🧮 <b>${p}x${l}${qty > 1 ? ` × ${qty}` : ''}</b>${tagih}`,
    harga ? `Harga di Shopee: ${rp(harga)}` : '',
    harga ? `Diterima setelah potongan Shopee (±21,5% − 1.250): <b>${rp(v.bersih)}</b>` : '',
    `Modal vendor (Rp15.315/m² + PPN 11%): <b>−${rp(v.vendor)}</b>`,
    `Biaya lain${p === 60 && l === 160 ? ' (stand)' : ''}: <b>−${rp(v.lain)}</b>`,
    harga ? `✅ <b>Untung: ${v.untung < 0 ? '🔻' : ''}${rp(v.untung)}</b>` : 'Tambahkan harga Shopee untuk melihat untungnya, contoh: hitung 200x100 85000',
  ].filter(Boolean).join('\n');
}

const MENU = [
  '👋 <b>Voltix Assistant</b>',
  '',
  'Perintah yang bisa dipakai:',
  '/status — saldo kas, omzet, laba & stok',
  '/hariini — pesanan hari ini',
  '/kemarin — pesanan kemarin',
  '<i>pesanan 28 november</i> — pesanan tanggal tertentu + untung per order',
  '<i>hitung 200x100 85000</i> — hitung untung: harga Shopee − potongan − vendor − biaya lain',
  '<i>hitung nfc stand 2 45000</i> — hitung untung kartu NFC (kartu Rp5.000 + stand Rp5.000 per pcs)',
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
      else if (/^\/?(hitung|untung|kalkulator)\b/.test(t)) out = kalkulator(t);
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
