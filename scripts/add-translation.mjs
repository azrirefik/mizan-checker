// Writes the English translation in data/ from QuranEnc.com (english_saheeh,
// Noor International Center), word for word, with its footnotes.
//
// QuranEnc allows republishing if the text is not changed, the publisher and
// source are credited, the version is stated, and updates are followed. So:
//   - never trim, clean or shorten `translation` or `translationNotes`
//   - data/translation-source.json holds the credit and version that is shown
//   - rerun this script when QuranEnc issues a new version
//
//   node scripts/add-translation.mjs         fetch and write
//   node scripts/add-translation.mjs <dir>   use saved responses (1.json ... 114.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = 'english_saheeh';
const API = 'https://quranenc.com/api/v1';

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

const info = (await getJson(`${API}/translations/list`)).translations.find((t) => t.key === KEY);
if (!info) throw new Error(`${KEY} is not in the QuranEnc list`);

const saved = process.argv[2];
const byRef = new Map();
for (let s = 1; s <= 114; s++) {
  const body = saved
    ? JSON.parse(readFileSync(join(saved, `${s}.json`), 'utf8'))
    : await getJson(`${API}/translation/sura/${KEY}/${s}`);
  for (const r of body.result) byRef.set(`${r.sura}:${r.aya}`, r);
}
if (byRef.size !== 6236) throw new Error(`Expected 6236 verses, got ${byRef.size}`);

for (const [file, pretty] of [['quran-verses.min.json', false], ['quran-verses.json', true]]) {
  const path = join(root, 'data', file);
  const verses = JSON.parse(readFileSync(path, 'utf8'));
  for (const v of verses) {
    const r = byRef.get(`${v.surah}:${v.ayah}`);
    if (!r?.translation) throw new Error(`${file}: no translation for ${v.surah}:${v.ayah}`);
    v.translation = r.translation;
    if (r.footnotes) v.translationNotes = r.footnotes;
    else delete v.translationNotes;
  }
  writeFileSync(path, pretty ? JSON.stringify(verses, null, 2) : JSON.stringify(verses));
  console.log(`updated data/${file}`);
}
const source = {
  key: KEY,
  name: 'Saheeh International',
  publisher: 'Noor International Center',
  source: 'QuranEnc.com',
  url: `https://quranenc.com/en/browse/${KEY}`,
  version: info.version,
};
writeFileSync(join(root, 'data', 'translation-source.json'), JSON.stringify(source, null, 2) + '\n');
console.log(`QuranEnc ${KEY} v${info.version}. If the version changed, update it in docs/ (the tests check).`);
