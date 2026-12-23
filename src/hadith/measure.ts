import { checkHadith } from './check';
import { GRADE_TEXT } from './grade';
import type { HadithIndex } from './index';
import { words } from './words';

// Only for real-answers.test.ts and scripts/hadith/measure-2025.mjs. Nothing on
// the page uses it. It counts what the engine says about quotes that people
// marked as correct or incorrect.

export interface LabelledQuote {
    text: string;
    label: 'correct' | 'incorrect';
}

/** What a user sees after pasting one quote. */
export type Seen =
    | 'same' // same wording, and every word was compared
    | 'same_part' // same wording, but the page says that some words were not checked
    | 'differs'
    | 'not_found'
    | 'verse'
    | 'too_short';

export interface Counts {
    total: number;
    /** same() and close() on the quote alone */
    engine: { same: number; differs: number; not_found: number };
    /** checkHadith on the quote, as pasted */
    seen: Record<Seen, number>;
    /** Of all that show "same" (also in part): those with a grade or a collection status */
    withGrade: number;
}

/** What one paste shows. With several results, "same" counts only if all of them are. */
export function seen(text: string, index: HadithIndex, isVerse: (t: string) => boolean): { as: Seen; graded: boolean } {
    const r = checkHadith(text, index, isVerse);
    const has = (w: string) => r.results.some((x) => x.wording === w);
    if (has('same') && r.results.every((x) => x.wording === 'same')) {
        const no: string[] = [GRADE_TEXT.unconfirmed, GRADE_TEXT.none];
        const graded = r.results.every((x) => x.grade!.lines.length > 0 || !no.includes(x.grade!.title));
        return { as: r.uncheckedText ? 'same_part' : 'same', graded };
    }
    const as = (['differs', 'not_found', 'verse'] as const).find(has) ?? 'too_short';
    return { as, graded: false };
}

/** Count quotes of 3 words or more, for each label. */
export function measure(quotes: LabelledQuote[], index: HadithIndex, isVerse: (t: string) => boolean): Record<LabelledQuote['label'], Counts> {
    const empty = (): Counts => ({
        total: 0,
        engine: { same: 0, differs: 0, not_found: 0 },
        seen: { same: 0, same_part: 0, differs: 0, not_found: 0, verse: 0, too_short: 0 },
        withGrade: 0,
    });
    const out = { correct: empty(), incorrect: empty() };
    for (const q of quotes) {
        if (words(q.text).length < 3) continue;
        const c = out[q.label];
        c.total++;
        c.engine[index.same(q.text).length ? 'same' : index.close(q.text) ? 'differs' : 'not_found']++;
        const s = seen(q.text, index, isVerse);
        c.seen[s.as]++;
        if (s.graded) c.withGrade++;
    }
    return out;
}

/** A plain verse check: the same words, next to each other, in the Quran in modern spelling. */
export function verseScan(verses: { textImlaei: string }[]): (t: string) => boolean {
    const all = ` ${verses.flatMap((v) => words(v.textImlaei).map((x) => x.w)).join(' ')} `;
    return (t) => {
        const w = words(t).map((x) => x.w);
        return w.length > 0 && all.includes(` ${w.join(' ')} `);
    };
}
