// Measure the check of the named book on the IslamicEval 2026 test set. The rules were not chosen with this set.
// Mizan finds the quotes itself. The people who marked the answers also marked where each answer names its source.
// Use: npx tsx scripts/hadith/measure-books.mjs <IslamicEval 2026 folder>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// This package has no "type": "module", so tsx gives the .ts files as one default export.
import indexFile from '../../src/hadith/index.ts';
import checkFile from '../../src/hadith/check.ts';
import measureFile from '../../src/hadith/measure.ts';
import viewFile from '../../src/hadith/view.ts';
import bookFile from '../../src/hadith/book.ts';

const { HadithIndex } = indexFile;
const { checkHadith } = checkFile;
const { verseScan } = measureFile;
const { pageView } = viewFile;
const { readBooks, namedBooks } = bookFile;

const dir = process.argv[2];
if (!dir) throw new Error('Give the IslamicEval 2026 folder');
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const index = new HadithIndex(['hadeethenc', 'bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'].flatMap((n) => read(`docs/hadith-data/v1/${n}.json`)));
const isVerse = verseScan(read('data/quran-verses.min.json'));
const gaps = read('docs/hadith-data/v1/gaps.json');

const count = { answers: 0, read: 0, sameBooks: 0, missed: 0, checkTheBook: 0 };
for (const line of readFileSync(join(dir, 'test_set/reference.jsonl'), 'utf8').split('\n').filter(Boolean)) {
    const answer = JSON.parse(line);
    const text = answer.generated_answer;
    count.answers++;
    if (text.length > 50000) continue;
    // The places in the file count characters, not UTF-16 units.
    const at = [0];
    for (const c of text) at.push(at.at(-1) + c.length);
    const part = (s) => ({ start: at[s.span_start], end: at[s.span_end] });
    const marked = answer.annotations
        .filter((a) => a.label === 'Hadith')
        .flatMap((a) => {
            const quote = a.segments.filter((s) => s.type === 'matn');
            const sources = a.segments.filter((s) => s.type === 'claimed_source').map(part);
            return quote.length === 1 ? [{ ...part(quote[0]), books: new Set(sources.flatMap((s) => readBooks(text.slice(s.start, s.end)).books)) }] : [];
        });
    const result = checkHadith(text, index, isVerse, gaps);
    count.checkTheBook += pageView(text, result).results.filter((r) => r.book?.title).length;
    if (!marked.length) continue;
    const named = namedBooks(text, result.results.map(({ start, end }) => ({ start, end })));
    result.results.forEach((r, i) => {
        const same = marked.find((m) => Math.min(m.end, r.end) - Math.max(m.start, r.start) > 0.5 * (r.end - r.start));
        if (!same) return;
        const books = named[i]?.books ?? [];
        if (!books.length) return void (count.missed += same.books.size ? 1 : 0);
        count.read++;
        if (books.length === same.books.size && books.every((b) => same.books.has(b))) count.sameBooks++;
    });
}
console.log(count);
