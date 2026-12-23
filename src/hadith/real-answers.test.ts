import { existsSync, readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { HadithIndex } from './index';
import { measure, verseScan, type Counts, type LabelledQuote } from './measure';
import type { Hadith } from './types';

// 7,636 hadith quotes from real AI answers, marked by people as correct or
// incorrect (IslamicEval 2026, CC BY 4.0, see the credit in the file). The rules
// were chosen with this set. scripts/hadith/measure-2025.mjs has a set they
// were not chosen with.
const DIR = 'docs/hadith-data/v1';
const NAMES = ['hadeethenc', 'bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'];
const missing = NAMES.filter((n) => !existsSync(`${DIR}/${n}.json`));
if (missing.length) console.warn(`SKIPPED: hadith measurement. No data for ${missing.join(', ')} in ${DIR}. Build the hadith data first.`);
const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));

describe.skipIf(missing.length > 0)('hadith quotes from real AI answers', () => {
    if (missing.length) return;
    const all: Hadith[] = NAMES.flatMap((n) => read(`${DIR}/${n}.json`));
    const quotes: LabelledQuote[] = read('test-data/hadith-quotes.json').quotes;
    const { correct: real, incorrect: wrong } = measure(quotes, new HadithIndex(all), verseScan(read('data/quran-verses.min.json')));
    const same = (c: Counts) => c.seen.same + c.seen.same_part;

    it('reads every quote of 3 words or more', () => {
        console.log(JSON.stringify({ real, wrong }, null, 1));
        expect([real.total, wrong.total]).toEqual([2919, 4656]);
    });
    it('finds at least 90% of the real quotes', () => {
        expect((real.engine.same + real.engine.differs) / real.total).toBeGreaterThanOrEqual(0.9);
        expect((same(real) + real.seen.differs) / real.total).toBeGreaterThanOrEqual(0.9);
    });
    // The page finds more than the engine alone: a hadith inside a longer answer, and
    // the pieces of a quote with "...". Each piece is right word by word, and the page
    // says what was not compared. So its limit is a little higher.
    it('gives "same wording" to at most 1.5% of the quotes marked as incorrect, and 2% with parts', () => {
        expect(wrong.engine.same / wrong.total).toBeLessThanOrEqual(0.015);
        expect(wrong.seen.same / wrong.total).toBeLessThanOrEqual(0.015);
        expect(same(wrong) / wrong.total).toBeLessThanOrEqual(0.02);
    });
    it('shows a grade or a collection status for at least 95% of the real quotes with the same wording', () =>
        expect(real.withGrade / same(real)).toBeGreaterThanOrEqual(0.95));
}, 120_000);
