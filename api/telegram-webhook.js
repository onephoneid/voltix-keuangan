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

// Periode untuk /untung: semua, hari ini, kemarin, minggu ini, 7 hari, bulan ini,
// bulan lalu, "november", "28 november", "1-15 november"
function parsePeriode(text) {
  const t = text.toLowerCase().trim();
  const now = todayWib();
  const day = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return isoOf({ y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }); };
  const today = isoOf(now);
  const akhirBulan = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (!t || /semua|total|all|seluruh/.test(t)) return { from: '0000-01-01', to: '9999-12-31', nama: 'Semua data' };
  if (/hari\s?ini|today/.test(t)) return { from: today, to: today, nama: 'Hari ini (' + label(today) + ')' };
  if (/kemarin/.test(t)) { const k = day(now.y, now.m, now.d - 1); return { from: k, to: k, nama: 'Kemarin (' + label(k) + ')' }; }
  if (/minggu\s?ini|pekan\s?ini/.test(t)) {
    const dow = (new Date(Date.UTC(now.y, now.m - 1, now.d)).getUTCDay() + 6) % 7; // Senin = 0
    const f = day(now.y, now.m, now.d - dow);
    return { from: f, to: today, nama: `Minggu ini (${label(f)} – ${label(today)})` };
  }
  let m = t.match(/(\d+)\s*hari/);
  if (m) { const f = day(now.y, now.m, now.d - (+m[1] - 1)); return { from: f, to: today, nama: `${m[1]} hari terakhir` }; }
  if (/bulan\s?lalu/.test(t)) {
    const y = now.m === 1 ? now.y - 1 : now.y, mo = now.m === 1 ? 12 : now.m - 1;
    return { from: isoOf({ y, m: mo, d: 1 }), to: isoOf({ y, m: mo, d: akhirBulan(y, mo) }), nama: `${BULAN[mo - 1]} ${y}` };
  }
  if (/bulan\s?ini/.test(t)) return { from: isoOf({ y: now.y, m: now.m, d: 1 }), to: today, nama: `${BULAN[now.m - 1]} ${now.y}` };
  // rentang "1-15 november"
  m = t.match(/(\d{1,2})\s*(?:-|s\/d|sampai)\s*(\d{1,2})\s+([a-z]{3,})(?:\s+(\d{4}))?/);
  if (m) {
    const bi = BULAN.findIndex((b) => b.startsWith(m[3].slice(0, 3)));
    if (bi >= 0) { const y = m[4] ? +m[4] : now.y; return { from: isoOf({ y, m: bi + 1, d: +m[1] }), to: isoOf({ y, m: bi + 1, d: +m[2] }), nama: `${m[1]}–${m[2]} ${BULAN[bi]} ${y}` }; }
  }
  // satu tanggal "28 november" / "28/11"
  if (/\d/.test(t) && (/\d{1,2}\s*[\/\-.]\s*\d{1,2}/.test(t) || /\d{1,2}\s+[a-z]{3,}/.test(t))) {
    const d = parseTanggal(t); return { from: d, to: d, nama: label(d) };
  }
  // nama bulan "november" / "nov 2026"
  m = t.match(/([a-z]{3,})(?:\s+(\d{4}))?/);
  if (m) {
    const bi = BULAN.findIndex((b) => b.startsWith(m[1].slice(0, 3)));
    if (bi >= 0) { const y = m[2] ? +m[2] : now.y; return { from: isoOf({ y, m: bi + 1, d: 1 }), to: isoOf({ y, m: bi + 1, d: akhirBulan(y, bi + 1) }), nama: `${BULAN[bi]} ${y}` }; }
  }
  return { from: '0000-01-01', to: '9999-12-31', nama: 'Semua data' };
}

async function untung(text) {
  const p = parsePeriode(text);
  const [ob, kas] = await Promise.all([getCsv('Order Banner'), getCsv('Kas Lainnya')]);
  const inP = (d) => d && d >= p.from && d <= p.to;
  const orders = ob.slice(1)
    .map((r) => ({ t: iso(r[0]), uk: String(r[3] || '').trim(), harga: num(r[4]), vendor: num(r[6]), lain: num(r[8]) }))
    .filter((o) => inP(o.t) && (o.harga || o.vendor));
  const kasRows = kas.slice(1).map((r) => ({ t: iso(r[0]), jenis: String(r[1] || '').trim().toLowerCase(), masuk: num(r[3]), keluar: num(r[4]) }))
    .filter((k) => inP(k.t));
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const omzet = sum(orders, (o) => o.harga), vendor = sum(orders, (o) => o.vendor), lain = sum(orders, (o) => o.lain);
  const labaOrder = omzet - vendor - lain;
  const iklan = sum(kasRows.filter((k) => /iklan/.test(k.jenis)), (k) => k.keluar - k.masuk);
  const keluarLain = sum(kasRows.filter((k) => !/iklan/.test(k.jenis)), (k) => k.keluar);
  const masukLain = sum(kasRows.filter((k) => !/iklan/.test(k.jenis)), (k) => k.masuk);
  const bersih = labaOrder - iklan - keluarLain + masukLain;
  if (!orders.length && !kasRows.length) return `📭 Belum ada data untuk <b>${esc(p.nama)}</b>.`;

  // rincian per jenis produk
  const grup = {};
  for (const o of orders) {
    const k = /^\d+x\d+$/i.test(o.uk) ? o.uk : (o.uk || 'Lainnya');
    const g = grup[k] || (grup[k] = { n: 0, u: 0 });
    g.n++; g.u += o.harga - o.vendor - o.lain;
  }
  const top = Object.entries(grup).sort((a, b) => b[1].u - a[1].u).slice(0, 8)
    .map(([k, g]) => `• ${esc(k)}: ${g.n} order → ${rp(g.u)}`);
  const hari = new Set(orders.map((o) => o.t)).size || 1;

  return [
    `📈 <b>Untung — ${esc(p.nama)}</b>`,
    `${orders.length} order dalam ${hari} hari`,
    '',
    `💰 Diterima dari Shopee: <b>${rp(omzet)}</b>`,
    `🏭 Modal vendor: −${rp(vendor)}`,
    `📦 Stand & biaya lain: −${rp(lain)}`,
    `= Laba order: <b>${rp(labaOrder)}</b>`,
    '',
    `📣 Iklan Shopee: −${rp(iklan)}`,
    keluarLain ? `🧾 Pengeluaran lain: −${rp(keluarLain)}` : null,
    masukLain ? `➕ Pemasukan lain: +${rp(masukLain)}` : null,
    `✅ <b>UNTUNG BERSIH: ${bersih < 0 ? '🔻' : ''}${rp(bersih)}</b>`,
    `Rata-rata: ${rp(bersih / hari)} / hari · ${rp(orders.length ? labaOrder / orders.length : 0)} laba / order`,
    '',
    top.length ? '🏆 <b>Untung per ukuran/produk</b>' : null,
    ...top,
  ].filter((x) => x !== null).join('\n');
}

// Analisis produk terlaris. Default: bulan berjalan penuh (1 s/d akhir bulan).
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
function namaProduk(uk, cat) {
  const c = String(cat || '').toUpperCase();
  if (uk === 'KARTU') return /UNDANGAN/.test(c) ? 'Kartu Undangan' : /STAND/.test(c) ? 'Kartu NFC + stand' : /NFC/.test(c) ? 'Kartu NFC' : 'Kartu';
  if (uk === '60x160') return 'Banner wisuda 60x160';
  if (/^\d+x\d+$/i.test(uk)) return 'Banner ' + uk;
  return uk || 'Lainnya';
}
function jenisDesain(cat) {
  const c = String(cat || '').toUpperCase();
  if (/TINGGAL CETAK|PUNYA DESAIN/.test(c)) return 'Desain dari pembeli';
  if (/TEMA|VOL[\s-]*\d/.test(c)) return 'Pilih tema/template';
  if (/CUSTOM/.test(c)) return 'Custom (didesain Voltix)';
  return null;
}

async function terlaris(text) {
  const t = text.trim();
  let p;
  if (!t || /bulan\s?ini/.test(t)) {
    const now = todayWib();
    const akhir = new Date(Date.UTC(now.y, now.m, 0)).getUTCDate();
    p = { from: isoOf({ y: now.y, m: now.m, d: 1 }), to: isoOf({ y: now.y, m: now.m, d: akhir }), nama: `${BULAN[now.m - 1]} ${now.y}` };
  } else p = parsePeriode(t);

  const ob = await getCsv('Order Banner');
  const rows = ob.slice(1)
    .map((r) => ({ t: iso(r[0]), uk: String(r[3] || '').trim(), harga: num(r[4]), vendor: num(r[6]), lain: num(r[8]), cat: r[13] || '' }))
    .filter((o) => o.t && o.t >= p.from && o.t <= p.to && (o.harga || o.vendor));
  if (!rows.length) return `📭 Belum ada pesanan untuk <b>${esc(p.nama)}</b>.`;

  const qtyOf = (o) => { const m = o.cat.match(/\|\s*(\d+)\s*(pcs|lembar)/i); return m ? (/lembar/i.test(m[2]) ? 1 : +m[1]) : 1; };
  const prod = {}, desain = {}, hari = {}, tgl = {};
  let totOmzet = 0, totUntung = 0, totQty = 0;
  for (const o of rows) {
    const u = o.harga - o.vendor - o.lain, q = qtyOf(o), k = namaProduk(o.uk, o.cat);
    const g = prod[k] || (prod[k] = { order: 0, qty: 0, omzet: 0, untung: 0 });
    g.order++; g.qty += q; g.omzet += o.harga; g.untung += u;
    totOmzet += o.harga; totUntung += u; totQty += q;
    const j = jenisDesain(o.cat); if (j) desain[j] = (desain[j] || 0) + 1;
    const [y, m, d] = o.t.split('-').map(Number);
    const h = HARI[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    hari[h] = (hari[h] || 0) + 1;
    tgl[o.t] = (tgl[o.t] || 0) + 1;
  }
  const list = Object.entries(prod).sort((a, b) => b[1].qty - a[1].qty || b[1].order - a[1].order);
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0) + '%';
  const medal = ['🥇', '🥈', '🥉'];
  const rank = list.slice(0, 10).map(([k, g], i) =>
    `${medal[i] || `${i + 1}.`} <b>${esc(k)}</b> — ${g.qty} pcs (${g.order} order, ${pct(g.order, rows.length)})\n` +
    `    Omzet ${rp(g.omzet)} · Untung ${rp(g.untung)} · ${rp(g.untung / g.order)}/order · margin ${pct(g.untung, g.omzet)}`);

  const byUntung = [...list].sort((a, b) => b[1].untung - a[1].untung)[0];
  const margins = list.filter(([, g]) => g.order >= 3).map(([k, g]) => [k, g.untung / g.omzet, g.untung / g.order]);
  const best = [...margins].sort((a, b) => b[1] - a[1])[0];
  const worst = [...margins].sort((a, b) => a[1] - b[1])[0];
  const hariTop = Object.entries(hari).sort((a, b) => b[1] - a[1]);
  const tglTop = Object.entries(tgl).sort((a, b) => b[1] - a[1])[0];
  const nHari = Object.keys(tgl).length;
  const desainTot = Object.values(desain).reduce((a, b) => a + b, 0);
  const desainLines = Object.entries(desain).sort((a, b) => b[1] - a[1]).map(([k, n]) => `• ${k}: ${n} order (${pct(n, desainTot)})`);

  // tren: paruh pertama vs paruh kedua periode yang ada datanya
  const days = Object.keys(tgl).sort();
  const mid = days[Math.floor(days.length / 2)];
  const awal = rows.filter((o) => o.t < mid).length, akhir = rows.length - awal;
  const nAwal = days.filter((d) => d < mid).length || 1, nAkhir = days.length - nAwal || 1;
  const trenAwal = awal / nAwal, trenAkhir = akhir / nAkhir;
  const tren = trenAwal ? Math.round(((trenAkhir - trenAwal) / trenAwal) * 100) : 0;

  return [
    `🏆 <b>Produk Terlaris — ${esc(p.nama)}</b>`,
    `${rows.length} order · ${totQty} pcs · ${nHari} hari berjualan`,
    `Omzet ${rp(totOmzet)} · Untung order ${rp(totUntung)} (margin ${pct(totUntung, totOmzet)})`,
    '',
    ...rank,
    '',
    '📊 <b>Analisis</b>',
    `• Paling laku: <b>${esc(list[0][0])}</b> (${list[0][1].qty} pcs)`,
    `• Paling besar untungnya: <b>${esc(byUntung[0])}</b> (${rp(byUntung[1].untung)})`,
    best ? `• Margin tertinggi: <b>${esc(best[0])}</b> (${Math.round(best[1] * 100)}%, ${rp(best[2])}/order)` : null,
    worst && worst[0] !== (best && best[0]) ? `• Margin terendah: <b>${esc(worst[0])}</b> (${Math.round(worst[1] * 100)}%, ${rp(worst[2])}/order) — cek harga jualnya` : null,
    `• Hari paling ramai: <b>${hariTop.slice(0, 2).map(([h, n]) => `${h} (${n})`).join(', ')}</b> · paling sepi: ${hariTop[hariTop.length - 1][0]} (${hariTop[hariTop.length - 1][1]})`,
    `• Tanggal tersibuk: ${label(tglTop[0])} (${tglTop[1]} order) · rata-rata ${(rows.length / nHari).toFixed(1)} order/hari`,
    days.length >= 6 ? `• Tren: paruh akhir ${tren >= 0 ? 'naik' : 'turun'} <b>${Math.abs(tren)}%</b> (${trenAwal.toFixed(1)} → ${trenAkhir.toFixed(1)} order/hari)` : null,
    desainLines.length ? '' : null,
    desainLines.length ? '🎨 <b>Jenis desain</b>' : null,
    ...desainLines,
    '',
    '<i>Bisa juga: terlaris bulan lalu, terlaris oktober, terlaris minggu ini, terlaris 1-15 november</i>',
  ].filter((x) => x !== null).join('\n');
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

// "hitung undangan 35 35000" → 35 lembar kartu 6x9, harga Shopee 35.000
function kalkulatorUndangan(t) {
  const nums = angka(t.replace(/.*?undangan/, ''));
  const lembar = nums[0] || 0, harga = nums.length >= 2 ? nums[nums.length - 1] : 0;
  if (!lembar) return 'Format: <i>hitung undangan 35 35000</i> (35 lembar, harga Shopee Rp35.000)';
  const kertas = Math.ceil(lembar / 32), modal = kertas * 5000;
  const bersih = harga ? Math.round(0.785 * harga) : 0;
  return [
    `🧮 <b>Kartu undangan 6x9 cm × ${lembar} lembar</b>`,
    `Butuh ${kertas} kertas (1 kertas = 32 kartu)`,
    harga ? `Harga di Shopee: ${rp(harga)}` : '',
    harga ? `Diterima setelah potongan Shopee (±21,5%): <b>${rp(bersih)}</b>` : '',
    `Modal kertas (Rp5.000/kertas): <b>−${rp(modal)}</b>`,
    harga ? `✅ <b>Untung: ${bersih - modal < 0 ? '🔻' : ''}${rp(bersih - modal)}</b>` : 'Tambahkan harga Shopee, contoh: hitung undangan 35 35000',
  ].filter(Boolean).join('\n');
}

function kalkulator(t) {
  if (/undangan/.test(t)) return kalkulatorUndangan(t);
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
  '/terlaris — produk terlaris 1 bulan penuh + analisis (bisa juga: <i>terlaris bulan lalu</i>, <i>terlaris oktober</i>)',
  '/status — saldo kas, omzet, laba & stok',
  '/untung — untung bersih semua data (bisa juga: <i>untung hari ini</i>, <i>untung kemarin</i>, <i>untung minggu ini</i>, <i>untung bulan ini</i>, <i>untung november</i>, <i>untung 1-15 november</i>, <i>untung 7 hari</i>)',
  '/hariini — pesanan hari ini',
  '/kemarin — pesanan kemarin',
  '<i>pesanan 28 november</i> — pesanan tanggal tertentu + untung per order',
  '<i>hitung 200x100 85000</i> — hitung untung: harga Shopee − potongan − vendor − biaya lain',
  '<i>hitung nfc stand 2 45000</i> — hitung untung kartu NFC (kartu Rp5.000 + stand Rp5.000 per pcs)',
  '<i>hitung undangan 35 35000</i> — hitung untung kartu undangan (1 kertas Rp5.000 = 32 kartu)',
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
      else if (/^\/?(untung|laba|profit|keuntungan)\b/.test(t)) out = await untung(t.replace(/^\/?(untung|laba|profit|keuntungan)\s*(bersih)?/, ''));
      else if (/^\/?(terlaris|laris|best\s?seller|analisis|analisa|produk)\b/.test(t)) out = await terlaris(t.replace(/^\/?(terlaris|laris|best\s?seller|analisis|analisa|produk)\s*(produk)?/, ''));
      else if (/^\/?(hitung|kalkulator)\b/.test(t)) out = kalkulator(t);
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
