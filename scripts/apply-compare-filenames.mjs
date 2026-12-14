import fs from 'fs';
import path from 'path';

const reportPath = path.resolve('scripts/dj-setlist-compare-report.json');
const enrichedPath = path.resolve('scripts/dj-catalog-final-enriched.json');

const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const doc = JSON.parse(fs.readFileSync(enrichedPath, 'utf8'));
const rows = doc.Payload.Rows;

let added = 0;
for (const m of report.matched || []) {
  const row = rows[m.i - 1];
  if (!row) continue;
  if (!row.FileName && m.file) {
    row.FileName = m.file;
    added++;
  }
}

fs.writeFileSync(enrichedPath, JSON.stringify(doc, null, 2), 'utf8');
const withFile = rows.filter((r) => r.FileName).length;
console.log(JSON.stringify({ addedFromReport: added, withFile, total: rows.length }, null, 2));