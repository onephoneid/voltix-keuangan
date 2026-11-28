// Uji koneksi bot Telegram.
//   https://voltix-keuangan.vercel.app/api/telegram-test?secret=NOTIFY_SECRET
// - Kalau TELEGRAM_CHAT_ID belum diisi: menampilkan chat id dari pesan terakhir
//   yang dikirim ke bot (kirim "halo" ke bot dulu), untuk disalin ke Vercel.
// - Kalau sudah diisi: mengirim pesan tes ke Telegram.
//
// Env: NOTIFY_SECRET (kata sandi bebas, supaya halaman ini tidak bisa dipakai orang lain),
//      TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.

const { sendTelegram } = require('./_telegram');

module.exports = async (req, res) => {
  const secret = process.env.NOTIFY_SECRET;
  if (!secret || req.query.secret !== secret) {
    res.status(403).json({ ok: false, error: 'secret salah atau NOTIFY_SECRET belum diisi' });
    return;
  }
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    res.status(200).json({ ok: false, error: 'TELEGRAM_BOT_TOKEN belum diisi di Vercel' });
    return;
  }

  if (!process.env.TELEGRAM_CHAT_ID) {
    const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
    const j = await r.json().catch(() => ({}));
    const chats = {};
    for (const u of j.result || []) {
      const c = (u.message || u.channel_post || u.my_chat_member || {}).chat;
      if (c) chats[c.id] = c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username;
    }
    res.status(200).json({
      ok: true,
      info: 'Salin angka chat id ke TELEGRAM_CHAT_ID di Vercel, lalu Redeploy.',
      chats,
    });
    return;
  }

  try {
    const results = await sendTelegram('✅ Bot pesanan Voltix terhubung. Pesanan Shopee baru akan muncul di sini.');
    res.status(200).json({ ok: results.every((r) => r.ok), results });
  } catch (e) {
    res.status(200).json({ ok: false, error: e.message });
  }
};
