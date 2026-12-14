/**
 * Compare Ap.ImportCatalog rows with C:\Eventjoy\DJ\SetList *.mp3 files.
 * Usage: node scripts/compare-setlist-catalog.mjs [jsonPath] [setListDir]
 */
import fs from 'fs';
import path from 'path';

const jsonPath = path.resolve(process.argv[2] || 'scripts/dj-catalog-final.json');
const setDir = path.resolve(process.argv[3] || 'C:\\Eventjoy\\DJ\\SetList');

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

const payload = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const rows = payload.Payload?.Rows || payload.Rows || [];
const files = fs.readdirSync(setDir).filter((f) => /\.mp3$/i.test(f));

const fileByKey = new Map();
const fileByNormName = new Map();
for (const f of files) {
  const { artist, title } = parseFilename(f);
  const k = key(artist, title);
  if (!fileByKey.has(k)) fileByKey.set(k, []);
  fileByKey.get(k).push(f);
  fileByNormName.set(fold(f.replace(/\.mp3$/i, '')), f);
}

const matched = [];
const jsonOnly = [];
const usedFiles = new Set();

for (let i = 0; i < rows.length; i++) {
  const r = rows[i];
  const k = key(r.Artist, r.Title);
  let hit = fileByKey.get(k);
  if (!hit?.length) {
    const loose = files.filter((f) => {
      const p = parseFilename(f);
      return (
        fold(p.artist).includes(fold(r.Artist)) ||
        fold(r.Artist).includes(fold(p.artist))
      ) && fold(p.title).includes(fold(r.Title).slice(0, 12));
    });
    if (loose.length === 1) hit = loose;
  }
  if (hit?.length) {
    const file = hit.find((f) => !usedFiles.has(f)) || hit[0];
    usedFiles.add(file);
    matched.push({ i: i + 1, artist: r.Artist, title: r.Title, file });
  } else {
    jsonOnly.push({ i: i + 1, artist: r.Artist, title: r.Title });
  }
}

const fileOnly = files.filter((f) => !usedFiles.has(f));

const out = {
  jsonRows: rows.length,
  setListMp3: files.length,
  matched: matched.length,
  jsonOnly: jsonOnly.length,
  fileOnly: fileOnly.length,
  jsonOnlySample: jsonOnly.slice(0, 25),
  fileOnlySample: fileOnly.slice(0, 25),
  matchedWithDifferentName: matched.filter((m) => {
    const p = parseFilename(m.file);
    return key(p.artist, p.title) !== key(m.artist, m.title);
  }).slice(0, 30),
};

const reportPath = path.join(path.dirname(jsonPath), 'dj-setlist-compare-report.json');
fs.writeFileSync(reportPath, JSON.stringify({ ...out, matched, jsonOnly, fileOnly }, null, 2), 'utf8');
console.log(JSON.stringify(out, null, 2));
console.error('Full report:', reportPath);