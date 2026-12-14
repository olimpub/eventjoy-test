import fs from 'fs';
import path from 'path';

const transcriptPath = process.argv[2];
const outPath = path.resolve('scripts/dj-catalog-final.json');

const lines = fs.readFileSync(transcriptPath, 'utf8').trim().split('\n');
let text = '';
for (let i = lines.length - 1; i >= 0; i--) {
  try {
    const o = JSON.parse(lines[i]);
    if (o.role === 'user' && o.message?.content?.[0]?.text?.includes('Ap.ImportCatalog')) {
      text = o.message.content[0].text;
      break;
    }
  } catch {
    /* skip */
  }
}
if (!text) {
  console.error('ImportCatalog user message not found');
  process.exit(1);
}
let raw = text;
const uq = raw.indexOf('<user_query>');
if (uq >= 0) raw = raw.slice(uq + '<user_query>'.length);
const endTag = raw.indexOf('</user_query>');
if (endTag >= 0) raw = raw.slice(0, endTag);
raw = raw.replace(/^<timestamp>[\s\S]*?<\/timestamp>\s*/i, '').trim();
const jsonStart = raw.indexOf('{');
const jsonEnd = raw.lastIndexOf('}');
if (jsonStart < 0 || jsonEnd < jsonStart) {
  console.error('JSON braces not found');
  process.exit(1);
}
raw = raw.slice(jsonStart, jsonEnd + 1);
const doc = JSON.parse(raw);
fs.writeFileSync(outPath, JSON.stringify(doc, null, 2), 'utf8');
console.log('rows', doc.Payload.Rows.length, '->', outPath);