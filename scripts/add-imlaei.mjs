// Adds `textImlaei` to every verse in data/: the same verse in standard
// modern (imla'i) spelling, from Tanzil's "simple-clean" edition via
// AlQuran.cloud. This is the spelling AI models and most keyboards produce
// (الكتاب, الصلاة, يا قوم), while `text` stays the Uthmani script.
//
// Only this one field is written. Every other field is left as it is, and the
// script stops if any surah or ayah does not line up with the existing data.
//
//   node scripts/add-imlaei.mjs            fetch and write
//   node scripts/add-imlaei.mjs file.json  use a saved API response instead
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL = 'https://api.alquran.cloud/v1/quran/quran-simple-clean';

const saved = process.argv[2];
const body = saved
  ? JSON.parse(readFileSync(saved, 'utf8'))
  : await (await fetch(URL)).json();
if (body.code !== 200 || body.data?.edition?.identifier !== 'quran-simple-clean') {
  throw new Error('Unexpected response from AlQuran.cloud');
}

const imlaei = new Map();
for (const s of body.data.surahs) {
  for (const a of s.ayahs) {
    const text = a.text.replace(/[\uFEFF\u200B-\u200D\uFFFE\uFFFF]/g, '').replace(/\s+/g, ' ').trim();
    imlaei.set(`${s.number}:${a.numberInSurah}`, text);
  }
}
if (imlaei.size !== 6236) throw new Error(`Expected 6236 verses, got ${imlaei.size}`);

for (const [file, pretty] of [['quran-verses.min.json', false], ['quran-verses.json', true]]) {
  const path = join(root, 'data', file);
  const verses = JSON.parse(readFileSync(path, 'utf8'));
  if (verses.length !== imlaei.size) throw new Error(`${file}: verse count differs`);
  for (const v of verses) {
    const t = imlaei.get(`${v.surah}:${v.ayah}`);
    if (!t) throw new Error(`${file}: no modern spelling for ${v.surah}:${v.ayah}`);
    v.textImlaei = t;
  }
  writeFileSync(path, pretty ? JSON.stringify(verses, null, 2) : JSON.stringify(verses));
  console.log(`updated data/${file}`);
}
console.log('Run npm run sync-data to copy it to docs/, extension/ and api/.');
