/**
 * Match SetList mp3 files to catalog rows; add FileName to each row.
 * Input: dj-catalog-final.json (Ap.ImportCatalog shape)
 * Output: dj-catalog-final-enriched.json
 */
import fs from 'fs';
import path from 'path';

const jsonPath = path.resolve('scripts/dj-catalog-final.json');
const setDir = path.resolve('C:\\Eventjoy\\DJ\\SetList');
const outPath = path.resolve('scripts/dj-catalog-final-enriched.json');

function fold(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function key(artist, title) {
  return `${fold(artist)}|${fold(title)}`;
}

function parseFilename(file) {
  const base = file.replace(/\.mp3$/i, '');
  const i = base.indexOf(' - ');
  if (i > 0) return { artist: base.slice(0, i).trim(), title: base.slice(i + 3).trim() };
  return { artist: '', title: base.trim() };
}

const doc = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const rows = doc.Payload?.Rows || doc.Rows || [];
const files = fs.readdirSync(setDir).filter((f) => /\.mp3$/i.test(f));

const fileByKey = new Map();
for (const f of files) {
  const { artist, title } = parseFilename(f);
  const k = key(artist, title);
  if (!fileByKey.has(k)) fileByKey.set(k, []);
  fileByKey.get(k).push(f);
}

const used = new Set();
let matched = 0;
const enriched = rows.map((r) => {
  const row = { ...r };
  const k = key(r.Artist, r.Title);
  let hits = fileByKey.get(k);
  if (!hits?.length && r.Artist === 'Ismeretlen') {
    hits = files.filter((f) => fold(f).includes(fold(r.Title).slice(0, 14)));
  }
  if (!hits?.length) {
    hits = files.filter((f) => {
      const p = parseFilename(f);
      const tk = fold(r.Title);
      return tk.length >= 8 && fold(p.title).includes(tk.slice(0, Math.min(16, tk.length)));
    });
  }
  if (hits?.length) {
    const f = hits.find((x) => !used.has(x)) || hits[0];
    used.add(f);
    row.FileName = f;
    matched++;
  }
  return row;
});

doc.Payload = doc.Payload || {};
doc.Payload.Rows = enriched;
fs.writeFileSync(outPath, JSON.stringify(doc, null, 2), 'utf8');

const fileOnly = files.filter((f) => !used.has(f));
console.log(
  JSON.stringify(
    {
      rows: rows.length,
      mp3: files.length,
      matched,
      jsonWithoutFile: rows.length - matched,
      mp3WithoutJson: fileOnly.length,
      outPath,
      fileOnlySample: fileOnly.slice(0, 20),
    },
    null,
    2
  )
);