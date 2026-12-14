/**
 * Attach SetList filenames that fuzzy match missed (exact known pairs).
 */
import fs from 'fs';
import path from 'path';

const enrichedPath = path.resolve('scripts/dj-catalog-final-enriched.json');
const setDir = path.resolve('C:\\Eventjoy\\DJ\\SetList');

const manual = [
  { artist: 'Daft Punk', title: 'Get Lucky ft. Pharrell Williams, Nile Rodgers', file: 'Daft Punk - Get Lucky (Official Audio) ft. Pharrell Williams, Nile Rodgers.mp3' },
  { artist: 'Kaoma', title: 'Lambada 1989', file: 'Kaoma - Lambada (Lyrics)  1989.mp3' },
  { artist: 'Pitbull', title: 'Timber ft. Keha', file: 'Pitbull - Timber (Lyrics) ft. Keha.mp3' },
  { artist: 'La Casa De Papel', title: 'Bella Ciao (Money Heist)', file: 'La Casa De Papel - Bella Ciao [Lyrics] (Money Heist).mp3' },
  { artist: 'Ismeretlen', title: 'Fenyő Miklós Csavard fel a szőnyeget', file: 'Fenyő Miklós   Csavard fel a szőnyeget.mp3' },
  { artist: 'Ismeretlen', title: 'Fenyő Miklós Csókkirály', file: 'Fenyő Miklós   Csókkirály.mp3' },
  { artist: 'Ismeretlen', title: 'Halott pénz', file: 'Halott pénz feat. Byealex - Oh igen [DALSZÖVEG].mp3' },
  { artist: 'Ismeretlen', title: 'Kelemen Kabátban', file: 'Kelemen Kabátban feat. Eckü - Maradjatok gyerekek (dalszöveggel).mp3' },
];

const filesOnDisk = new Set(fs.readdirSync(setDir));
const doc = JSON.parse(fs.readFileSync(enrichedPath, 'utf8'));
const rows = doc.Payload.Rows;
let patched = 0;

for (const m of manual) {
  if (!filesOnDisk.has(m.file)) {
    console.warn('missing on disk:', m.file);
    continue;
  }
  const row = rows.find((r) => r.Artist === m.artist && r.Title === m.title);
  if (!row) {
    console.warn('row not found:', m.artist, m.title);
    continue;
  }
  if (row.FileName !== m.file) {
    row.FileName = m.file;
    patched++;
  }
}

fs.writeFileSync(enrichedPath, JSON.stringify(doc, null, 2), 'utf8');
const withFile = rows.filter((r) => r.FileName).length;
console.log(JSON.stringify({ patched, withFile, total: rows.length }, null, 2));