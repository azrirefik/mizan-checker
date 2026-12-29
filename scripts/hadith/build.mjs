// Writes docs/hadith-data/v1/ from the downloads and the audit result.
//
//   npm run hadith:build   (after npm run hadith:audit)
//
// Source text and grades are copied as they are. Never trim or clean them.
// Stops on a grade that is not in hadith-data/grade-map.json.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOKS, SCHOLAR, cache, gapParts, kept, loadBook, loadHadeethEnc, loadSecondCopy, readJson, root, sha256, wordList } from './lib.mjs';

const VERSION = 'v1';
const DETAILS_PER_FILE = 100;
const out = join(root, 'docs', 'hadith-data', VERSION);
const gradeMap = kept('grade-map.json');
const sources = kept('sources.json');
const audited = readJson(join(cache, 'audit-results.json'));

function grade(by, text) {
  if (!Object.hasOwn(gradeMap, text)) throw new Error(`grade-map.json has no entry for: ${text}`);
  return { by, text, cls: gradeMap[text] };
}

const files = [];
function write(name, body) {
  writeFileSync(join(out, name), body);
  files.push({ name, bytes: Buffer.byteLength(body), sha256: sha256(body) });
}
const lines = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`;

mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) rmSync(join(out, f));

const counts = {};
const hadeethenc = new Map(loadHadeethEnc().map((h) => [h.id, h]));
const list = audited.hadeethenc.map(({ id, unconfirmed }) => {
  const h = hadeethenc.get(id);
  return { c: 'hadeethenc', n: id, text: h.hadeeth, grades: [grade('HadeethEnc', h.grade)], gradeState: 'source', unconfirmed, attribution: h.attribution };
});
counts.hadeethenc = list.length;
write('hadeethenc.json', lines(list));

const second = loadSecondCopy();
const gaps = {};
for (const book of BOOKS) {
  const raw = new Map(loadBook(book).map((h) => [h.hadithnumber, h]));
  const hadiths = audited[book].map(({ id, n, gradeState, grade: g, levelDiffers, othersDiffer, unconfirmed }) => {
    const h = raw.get(id);
    if (!!g !== (gradeState === 'confirmed')) throw new Error(`${book} ${n}: grade and state do not fit`);
    if (g && (g.name !== SCHOLAR[book].by || !h.grades.some((x) => x.name === g.name && x.grade === g.grade)))
      throw new Error(`${book} ${n}: the audited grade is not in the source`);
    return { c: book, n, text: h.text, grades: g ? [grade(g.name, g.grade)] : [], gradeState, ...(levelDiffers && { levelDiffers }), ...(othersDiffer && { othersDiffer }), unconfirmed };
  });
  counts[book] = hadiths.length;
  write(`${book}.json`, lines(hadiths));
  const plain = (texts) => texts.map((t) => wordList(t).join(' '));
  gaps[book] = gapParts(plain(hadiths.map((h) => h.text)), plain(second[book])).join('\n');
}
// Words that a second copy of each book has and ours does not. Only used to stay
// silent about a book. Never shown, because this text was not checked.
write('gaps.json', JSON.stringify(gaps) + '\n');

// Details: 100 HadeethEnc hadiths per file, in the order of hadeethenc.json.
const english = new Map(readJson(join(cache, 'hadeethenc', 'en.json')).map((h) => [h.id, h]));
const moved = kept('moved.json').ids;
const differs = new Set(kept('audit.json').hadeethenc.englishGradeDiffers);
for (let k = 0; k * DETAILS_PER_FILE < list.length; k++) {
  const entries = list.slice(k * DETAILS_PER_FILE, (k + 1) * DETAILS_PER_FILE).map(({ n }) => {
    const h = hadeethenc.get(n);
    const e = english.get(n);
    const detail = {
      titleAr: h.title,
      ...(e && { en: { title: e.title, hadeeth: e.hadeeth, grade: e.grade, attribution: e.attribution, explanation: e.explanation, lessons: e.hints } }),
      // The English grade leaves out a limit that the Arabic grade has. Show the Arabic one.
      ...(differs.has(n) && { enGradeDiffers: true }),
      explanation: h.explanation,
      lessons: h.hints,
      words: h.words_meanings,
      reference: h.reference,
      url: `${sources.hadeethenc.url}/${e ? 'en' : 'ar'}/browse/hadith/${n}`,
      // This page now opens another version, which can have other words and another grade.
      ...(moved[n] && { movedTo: moved[n] }),
    };
    return `${JSON.stringify(n)}:${JSON.stringify(detail)}`;
  });
  write(`details-${k}.json`, `{\n${entries.join(',\n')}\n}\n`);
}

const manifest = {
  version: VERSION,
  total: Object.values(counts).reduce((a, b) => a + b),
  counts,
  detailsPerFile: DETAILS_PER_FILE,
  credits: Object.entries(sources)
    .filter(([, s]) => s.shipped)
    .map(([id, s]) => ({ id, name: s.name, url: s.url, version: s.version, ...(s.updated && { updated: s.updated }), fetched: s.fetched, licence: s.licence })),
  files,
};
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(manifest.total, counts, `${files.length} files, ${(files.reduce((a, f) => a + f.bytes, 0) / 1e6).toFixed(1)} MB`);
