// Rumus modal vendor Interica Print (Flexy China 280 gr, mata ayam)
// Rp 15.315 per m², PPN 11%. 50x50 ditagih sebagai 100x100.
// Sama dengan rumus di tugas impor harian ke Google Sheet.
const HARGA_M2 = 15315;
const PPN = 0.11;
const STAND = 18000; // stand banner wisuda 60x160
const BIAYA_LAIN = 2000;

function vendorBanner(p, l, qty = 1) {
  if (p === 50 && l === 50) { p = 100; l = 100; }
  const sub = Math.floor(Math.round((p / 100) * (l / 100) * HARGA_M2 * qty * 1e6) / 1e6);
  return sub + Math.floor(sub * PPN);
}

// Perkiraan uang yang diterima dari Shopee setelah potongan (rumus yang sama dengan sheet)
const bersihShopee = (hargaShopee) => Math.round(0.785 * hargaShopee - 1250);

function hitung(p, l, qty, hargaShopee) {
  const vendor = vendorBanner(p, l, qty);
  const lain = p === 60 && l === 160 ? STAND * qty : BIAYA_LAIN;
  const bersih = bersihShopee(hargaShopee);
  return { vendor, lain, bersih, untung: bersih - vendor - lain };
}

module.exports = { vendorBanner, bersihShopee, hitung, HARGA_M2, PPN };
