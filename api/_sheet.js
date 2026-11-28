// Baca Google Sheet "Voltix Printing - Cash Flow" lewat CSV publik (sama seperti website).
const SHEET_ID = '1CX-Me2OOm8V-Ren9pneR5C7wT4NPVDhkm5suRPb_kfA';

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

async function getCsv(sheet, range) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheet)}${range ? '&range=' + range : ''}&t=${Date.now()}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Gagal membaca tab "${sheet}" (${r.status})`);
  const t = await r.text();
  if (t.trim().startsWith('<')) throw new Error('Sheet belum dibagikan "Anyone with the link → Viewer".');
  return parseCsv(t);
}

const num = (x) => {
  const t = String(x ?? '').trim();
  const neg = /^\(.*\)$/.test(t) || /^[-−]/.test(t);
  const n = Number(t.replace(/[^0-9.]/g, ''));
  return isFinite(n) ? (neg ? -n : n) : 0;
};
const rp = (v) => (v < 0 ? '−' : '') + 'Rp ' + Math.round(Math.abs(v)).toLocaleString('id-ID');
const iso = (s) => {
  const m = String(s).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
};

module.exports = { getCsv, num, rp, iso };
