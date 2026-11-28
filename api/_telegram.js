// Helper kirim pesan ke bot Telegram.
// Env yang dipakai (diisi di Vercel → Settings → Environment Variables):
//   TELEGRAM_BOT_TOKEN  token dari @BotFather (RAHASIA)
//   TELEGRAM_CHAT_ID    chat id tujuan (boleh beberapa, pisahkan koma)

async function sendTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatIds = (process.env.TELEGRAM_CHAT_ID || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!token || chatIds.length === 0) {
    throw new Error('TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID belum diisi di Vercel');
  }
  const results = [];
  for (const chatId of chatIds) {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    const j = await r.json().catch(() => ({}));
    results.push({ chatId, ok: !!j.ok, error: j.description });
  }
  return results;
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

module.exports = { sendTelegram, esc };
