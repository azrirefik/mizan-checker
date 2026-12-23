// Measure the hadith checks on the IslamicEval 2025 dev set. The rules were not
// chosen with this set, so it shows how well they hold on other answers.
// Do not change the engine because of what this prints.
// Use: npx tsx scripts/hadith/measure-2025.mjs <IslamicEval 2025 folder>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// This package has no "type": "module", so tsx gives the .ts files as one default export.
import indexFile from '../../src/hadith/index.ts';
import measureFile from '../../src/hadith/measure.ts';
import wordsFile from '../../src/hadith/words.ts';

const { HadithIndex } = indexFile;
const { measure, seen, verseScan } = measureFile;
const { words } = wordsFile;

const dir = process.argv[2];
if (!dir) throw new Error('Give the IslamicEval 2025 folder');
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));

// The combined file holds the sets for subtasks B and C, so those are not read again.
const xml = readFileSync(join(dir, 'dev_SubtasksABC/dev.xml'), 'utf8');
const answers = new Map([...xml.matchAll(/<Question>[\s\S]*?<ID>(.*?)<\/ID>[\s\S]*?<Response>([\s\S]*?)<\/Response>/g)].map((m) => [m[1].trim(), Array.from(m[2])]));
const [head, ...rows] = readFileSync(join(dir, 'dev_SubtasksABC/dev.tsv'), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'));
const col = (name) => head.indexOf(name);
const quotes = [];
for (const r of rows) {
    const label = { CorrectHadith: 'correct', WrongHadith: 'incorrect' }[r[col('Label')]];
    if (!label) continue;
    const text = answers.get(r[col('Question_ID')]).slice(+r[col('Span_Start')], +r[col('Span_End')]).join('');
    // The file shows the first and last letters of each quote. They must fit.
    const [a, ...b] = r[col('Original_Span')].trim().split('...');
    if (!text.trim().startsWith(a) || !text.trim().endsWith(b.at(-1) ?? '')) throw new Error(`Wrong place for ${r[0]} ${r[1]}`);
    quotes.push({ text, label });
}

const index = new HadithIndex(['hadeethenc', 'bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'].flatMap((n) => read(`docs/hadith-data/v1/${n}.json`)));
const isVerse = verseScan(read('data/quran-verses.min.json'));
const form = (q) => words(q.text).map((x) => x.w).join(' ');
const known = new Set(read('test-data/hadith-quotes.json').quotes.map(form));
const fresh = quotes.filter((q) => !known.has(form(q)));

const show = (name, list) => {
    console.log(`\n${name}`);
    for (const [label, c] of Object.entries(measure(list, index, isVerse))) {
        const pct = (n) => `${n} (${((100 * n) / c.total).toFixed(1)}%)`;
        const row = (o) => Object.entries(o).filter(([, n]) => n).map(([k, n]) => `${k} ${pct(n)}`).join(', ');
        console.log(` ${label}, ${c.total} quotes\n  same() and close(): ${row(c.engine)}\n  as a user sees it:  ${row(c.seen)}\n  "same" with a grade or status: ${c.withGrade}`);
    }
};
show('IslamicEval 2025, all quotes of 3 words or more', quotes);
show('Only quotes that are not in the 2026 set', fresh);
console.log('\nMarked incorrect, but shown as "same":');
for (const q of quotes) if (q.label === 'incorrect' && words(q.text).length >= 3 && seen(q.text, index, isVerse).as.startsWith('same')) console.log(` ${q.text.replace(/\s+/g, ' ')}`);
