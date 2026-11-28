// Penerima Push Mechanism Shopee Open Platform → notifikasi Telegram.
// Pasang URL ini di Shopee Open Platform → Push Mechanism:
//   https://voltix-keuangan.vercel.app/api/shopee-push
// lalu aktifkan push "Order Status Update" (code 3).
//
// Env (Vercel → Settings → Environment Variables):
//   SHOPEE_PARTNER_KEY  Partner Key LIVE dari aplikasi Voltix Keuangan (RAHASIA)
//   SHOPEE_PUSH_URL     (opsional) URL persis yang didaftarkan di Shopee,
//                       default https://voltix-keuangan.vercel.app/api/shopee-push
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID  (lihat api/_telegram.js)

const crypto = require('crypto');
const { sendTelegram, esc } = require('./_telegram');

const STATUS_ID = {
  UNPAID: 'Belum Bayar',
  READY_TO_SHIP: 'Perlu Dikirim',
  PROCESSED: 'Sudah Diproses',
  SHIPPED: 'Sedang Dikirim',
  TO_CONFIRM_RECEIVE: 'Telah Dikirim',
  COMPLETED: 'Selesai',
  IN_CANCEL: 'Pengajuan Batal',
  CANCELLED: 'Batal',
  TO_RETURN: 'Pengembalian',
};

// Status yang dikirim ke Telegram. Lainnya diabaikan supaya tidak berisik.
const NOTIFY = {
  READY_TO_SHIP: '🛒 <b>PESANAN BARU SHOPEE</b> — sudah dibayar, perlu dikirim',
  IN_CANCEL: '⚠️ <b>Pembeli mengajukan pembatalan</b>',
  CANCELLED: '❌ <b>Pesanan dibatalkan</b>',
  TO_RETURN: '↩️ <b>Pengajuan pengembalian</b>',
};

function readRawBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
    req.on('error', () => resolve(data));
  });
}

function wib(ts) {
  const d = ts ? new Date(Number(ts) * 1000) : new Date();
  return d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.status(200).send('Voltix Shopee push endpoint OK');
    return;
  }

  const raw = await readRawBody(req);
  let body = {};
  try {
    body = raw ? JSON.parse(raw) : req.body || {};
  } catch (e) {
    body = {};
  }

  // Verifikasi tanda tangan Shopee: HMAC-SHA256(partner_key, url + "|" + body)
  const key = process.env.SHOPEE_PARTNER_KEY;
  const url = process.env.SHOPEE_PUSH_URL || 'https://voltix-keuangan.vercel.app/api/shopee-push';
  const auth = req.headers['authorization'] || '';
  if (!key) {
    // Tanpa Partner Key tidak bisa memastikan push benar dari Shopee: tolak.
    res.status(503).send('SHOPEE_PARTNER_KEY belum diisi');
    return;
  }
  const expected = crypto.createHmac('sha256', key).update(`${url}|${raw}`).digest('hex');
  if (!auth || auth !== expected) {
    res.status(401).send('invalid signature');
    return;
  }

  // Shopee minta balasan 200 dengan body kosong secepatnya.
  try {
    if (Number(body.code) === 3 && body.data) {
      const d = body.data;
      const status = d.status;
      const title = NOTIFY[status];
      if (title) {
        const sn = d.ordersn || d.order_sn || '-';
        const lines = [
          title,
          '',
          `No. Pesanan: <code>${esc(sn)}</code>`,
          `Status: ${esc(STATUS_ID[status] || status)}`,
          `Waktu: ${esc(wib(d.update_time || body.timestamp))}`,
          '',
          `<a href="https://seller.shopee.co.id/portal/sale/order?keyword=${encodeURIComponent(sn)}">Buka di Seller Centre</a>`,
        ];
        await sendTelegram(lines.join('\n'));
      }
    }
  } catch (e) {
    console.error('Gagal kirim Telegram:', e.message);
  }

  res.status(200).send('');
};
