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
    // Two limits, because the page makes two different claims. "Whole": every word of
    // the quote was compared. This includes a quote cut with "...", when one hadith has
    // all its parts in order. The page says there that words are left out.
    // "Part": the page says that the other words were not checked. Such a quote is
    // often marked as incorrect because of those other words, not because of the part.
    // All 80 were read against the source (60 whole, 20 part): 72 right, 7 unclear,
    // 1 wrong. The list is in design/same-wording-review.md of mizan-checker. Read the
    // new ones before you raise a limit.
    it('gives "same wording" to at most 1.5% of the quotes marked as incorrect', () => {
        expect(wrong.engine.same / wrong.total).toBeLessThanOrEqual(0.015);
        expect(wrong.seen.same / wrong.total).toBeLessThanOrEqual(0.015);
    });
    it('gives it for only a part of the quote to at most 0.5% more', () => expect(wrong.seen.same_part / wrong.total).toBeLessThanOrEqual(0.005));
    it('shows a grade or a collection status for at least 95% of the real quotes with the same wording', () =>
        expect(real.withGrade / same(real)).toBeGreaterThanOrEqual(0.95));
}, 120_000);
