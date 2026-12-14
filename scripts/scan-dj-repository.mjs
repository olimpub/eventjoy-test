/**
 * Scan C:\Eventjoy\DJ (HU / EN) → Ap.ImportCatalog JSON + file manifest.
 * Era/Genre default: Retro + Other (szerkeszthető import után).
 *
 * Usage: node scripts/scan-dj-repository.mjs [rootDir]
 */
import fs from 'fs';
import path from 'path';

const root = path.resolve(process.argv[2] || 'C:\\Eventjoy\\DJ');
const outDir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const catalogOut = path.join(outDir, 'dj-catalog-import.json');
const manifestOut = path.join(outDir, 'dj-file-manifest.json');
const listCsvOut = path.join(outDir, 'dj-track-list-115.csv');

const NOISE =
  /\s*[\[\(](?:official|lyrics?|lyric|music video|audio|remaster|4k|hd|mv|dalszöveg|dalszoveg|stúdió|studio)[^\]\)]*[\]\)]/gi;
const TRAILING_NOISE =
  /\s*(?:\(Lyrics?\)|\[Lyrics?\]|Official (?:Music )?Video|OFFICIAL LYRIC VIDEO|Official Audio|\(Official Audio\)|\(Remastered\)|\(audio\)|\(The Official [^)]+\)|BUGG Lyrics|feat\.[^.]+)$/gi;

function cleanBaseName(name) {
  let s = name.replace(/\.(mp3|flac|wav|m4a)$/i, '');
  s = s.replace(NOISE, ' ');
  s = s.replace(TRAILING_NOISE, '');
  s = s.replace(/^\d{1,3}[.)]\s*/, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function splitArtistTitle(cleaned) {
  const delims = [' - ', ' – ', ' — ', ' | '];
  for (const d of delims) {
    const i = cleaned.indexOf(d);
    if (i > 0) {
      return {
        artist: cleaned.slice(0, i).trim(),
        title: cleaned.slice(i + d.length).trim(),
      };
    }
  }
  return { artist: '', title: cleaned };
}

function walk(dir, isHungarian, acc) {
  if (!fs.existsSync(dir)) return;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      const hu = ent.name.toUpperCase() === 'HU' ? true : ent.name.toUpperCase() === 'EN' ? false : isHungarian;
      walk(full, hu, acc);
      continue;
    }
    if (!/\.mp3$/i.test(ent.name)) continue;
    const cleaned = cleanBaseName(ent.name);
    let { artist, title } = splitArtistTitle(cleaned);
    if (!title) title = cleaned;
    if (!artist) artist = 'Ismeretlen';
    acc.push({
      Artist: artist.slice(0, 250),
      Title: title.slice(0, 250),
      IsHungarian: isHungarian,
      Era: 'Retro',
      Genre: 'Other',
      _file: full,
      _ext: path.extname(ent.name).toLowerCase(),
    });
  }
}

const rows = [];
walk(root, null, rows);

// Root-level files: infer HU from path
for (const r of rows) {
  if (r.IsHungarian == null) {
    r.IsHungarian = /\\HU\\|\bHU\\|\/HU\//i.test(r._file);
  }
}

const catalogRows = rows.map(({ Artist, Title, IsHungarian, Era, Genre }) => ({
  Artist,
  Title,
  IsHungarian,
  Era,
  Genre,
}));

const importPayload = {
  EventID: 113,
  Action: 'Ap.ImportCatalog',
  Payload: {
    Mode: 'upsert',
    Rows: catalogRows,
  },
};

fs.writeFileSync(catalogOut, JSON.stringify(importPayload, null, 2), 'utf8');

const manifest = rows.map((r, i) => ({
  index: i + 1,
  artist: r.Artist,
  title: r.Title,
  isHungarian: r.IsHungarian,
  localPath: r._file,
  ext: r._ext,
}));
fs.writeFileSync(manifestOut, JSON.stringify(manifest, null, 2), 'utf8');

function csvEscape(s) {
  const t = String(s ?? '');
  if (/[",\r\n]/.test(t)) return `"${t.replace(/"/g, '""')}"`;
  return t;
}

const csvHeader = 'No;Magyar;Artist;Title;Era;Genre;Megjegyzes';
const csvLines = [csvHeader];
catalogRows.forEach((r, i) => {
  csvLines.push(
    [
      i + 1,
      r.IsHungarian ? 'igen' : 'nem',
      csvEscape(r.Artist),
      csvEscape(r.Title),
      '',
      '',
      '',
    ].join(';')
  );
});
fs.writeFileSync(listCsvOut, '\uFEFF' + csvLines.join('\r\n'), 'utf8');

const hu = catalogRows.filter((r) => r.IsHungarian).length;
const en = catalogRows.length - hu;
const needsReview = catalogRows.filter((r) => r.Artist === 'Ismeretlen' || r.Title.length < 2).length;

console.log(JSON.stringify({
  root,
  total: catalogRows.length,
  hungarian: hu,
  english: en,
  needsReview,
  catalogOut,
  manifestOut,
  listCsvOut,
}, null, 2));