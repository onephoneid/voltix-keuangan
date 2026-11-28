// Uji koneksi bot Telegram.
//   https://voltix-keuangan.vercel.app/api/telegram-test
// - Kalau TELEGRAM_CHAT_ID belum diisi: menampilkan chat id dari pesan terakhir
//   yang dikirim ke bot (kirim "halo" ke bot dulu), untuk disalin ke Vercel.
// - Kalau sudah diisi: mengirim satu pesan tes ke chat yang terdaftar saja.
// Env: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.

const { sendTelegram } = require('./_telegram');

module.exports = async (req, res) => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    res.status(200).json({ ok: false, error: 'TELEGRAM_BOT_TOKEN belum diisi di Vercel' });
    return;
  }

  if (!process.env.TELEGRAM_CHAT_ID) {
    const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
    const j = await r.json().catch(() => ({}));
    if (!j.ok) {
      res.status(200).json({ ok: false, error: 'Token bot ditolak Telegram: ' + (j.description || 'tidak diketahui') });
      return;
    }
    const chats = {};
    for (const u of j.result || []) {
      const c = (u.message || u.channel_post || u.my_chat_member || {}).chat;
      if (c) chats[c.id] = { type: c.type, name: c.title || c.first_name || c.username || '' };
    }
    res.status(200).json({
      ok: true,
      info: Object.keys(chats).length
        ? 'Salin chat id ke TELEGRAM_CHAT_ID di Vercel, lalu Redeploy.'
        : 'Belum ada pesan ke bot. Kirim "halo" ke bot di Telegram lalu muat ulang halaman ini.',
      chats,
    });
    return;
  }

  try {
    const results = await sendTelegram('✅ Bot pesanan Voltix terhubung. Pesanan Shopee baru akan muncul di sini.');
    res.status(200).json({ ok: results.every((r) => r.ok), results: results.map((r) => ({ ok: r.ok, error: r.error })) });
  } catch (e) {
    res.status(200).json({ ok: false, error: e.message });
  }
};
