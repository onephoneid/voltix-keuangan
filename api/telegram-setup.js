// Sekali buka: mendaftarkan webhook bot Telegram ke /api/telegram-webhook
// dan memasang daftar perintah di menu bot.
//   https://voltix-keuangan.vercel.app/api/telegram-setup
const { webhookSecret } = require('./telegram-webhook');

module.exports = async (req, res) => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) { res.status(200).json({ ok: false, error: 'TELEGRAM_BOT_TOKEN belum diisi' }); return; }
  const api = (m, body) => fetch(`https://api.telegram.org/bot${token}/${m}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then((r) => r.json());

  const hook = await api('setWebhook', {
    url: 'https://voltix-keuangan.vercel.app/api/telegram-webhook',
    secret_token: webhookSecret(),
    allowed_updates: ['message', 'edited_message'],
    drop_pending_updates: true,
  });
  const cmds = await api('setMyCommands', {
    commands: [
      { command: 'untung', description: 'Untung bersih semua pesanan (bisa per hari/minggu/bulan)' },
      { command: 'terlaris', description: 'Produk terlaris 1 bulan penuh + analisis' },
      { command: 'status', description: 'Saldo kas, omzet, laba & stok' },
      { command: 'hariini', description: 'Pesanan hari ini' },
      { command: 'kemarin', description: 'Pesanan kemarin' },
      { command: 'start', description: 'Menu bantuan' },
    ],
  });
  res.status(200).json({ ok: !!(hook.ok && cmds.ok), webhook: hook.description || hook.ok, commands: cmds.ok });
};
