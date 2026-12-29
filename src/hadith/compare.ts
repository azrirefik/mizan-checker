import type { Book, Named } from './book';
import { mentionsBook, readBooks } from './book';
import type { HadithIndex } from './index';
import { bestShare, stem } from './stem';
import type { Hadith } from './types';
import { words } from './words';

// Compares the books that a text names with the books that have the words. The
// words were found already. Nothing here changes the wording or the grade.

/**
 * Runs of words that another copy of each book has and ours does not, one on a
 * line. Our copy has entries with no text or with a damaged letter, so without
 * this list "not in this book" could be false.
 */
export type Gaps = Record<Book, string>;

export interface BookCheck {
    /** The books of the six that the text names, without the unsure ones */
    named: Book[];
    /** They have the words */
    has: Book[];
    /** HadeethEnc has the words, and names them as a source */
    stated: Book[];
    /** They do not have the words, but they have something close */
    near: Book[];
    /** They have nothing close */
    none: Book[];
    /** Nothing is said about these: our copy has a gap, or editions differ */
    unsure: Book[];
    /** Sahih Muslim has the words, but only in its introduction */
    intro?: true;
    /** Named books that Mizan does not have */
    others: string[];
}

/** Words in one piece of the gap list */
const RUN = 5;
/**
 * From this share of the words on, the book may have the hadith in other words.
 * Chosen with the IslamicEval 2026 train and dev sets.
 */
export const NEAR_SHARE = 0.65;

/** Two printed editions of a book often differ by this many words in one hadith. */
const EDITION = 2;

/** For the build: the runs of words in `theirs` that are not in `ours`. Texts are words joined by one space. */
export function gapParts(ours: Iterable<string>, theirs: Iterable<string>): string[] {
    const known = new Set<string>();
    for (const t of ours) {
        const w = t.split(' ');
        const size = Math.min(RUN, w.length);
        for (let i = 0; i + size <= w.length; i++) known.add(w.slice(i, i + size).join(' '));
    }
    const out: string[] = [];
    for (const t of theirs) {
        const w = t.split(' ').filter(Boolean);
        const size = Math.min(RUN, w.length);
        let from = -1;
        let to = -1;
        const put = () => {
            if (from >= 0) out.push(w.slice(from, to).join(' '));
            from = -1;
        };
        for (let i = 0; size && i + size <= w.length; i++) {
            const run = w.slice(i, i + size).join(' ');
            if (known.has(run)) continue;
            known.add(run);
            if (from < 0 || i + size !== to + 1) {
                put();
                from = i;
            }
            to = i + size;
        }
        put();
    }
    return out;
}

const spaced = new WeakMap<Gaps, Partial<Record<Book, string>>>();
/** One long text for a fast search, with a space on both sides of every word */
function gapText(gaps: Gaps, book: Book): string {
    let all = spaced.get(gaps);
    if (!all) spaced.set(gaps, (all = {}));
    return (all[book] ??= ` ${gaps[book].replace(/\n/g, ' \n ')} `);
}

/** Does the other copy of the book have these words, in a place where ours has a gap? */
function inGap(list: string[], book: Book, index: HadithIndex, gaps: Gaps): boolean {
    const text = gapText(gaps, book);
    if (text.length < 3) return false;
    const [first, ...rest] = list;
    // As in same(): a leading "and" or "so" is no change.
    const starts = [first, `و${first}`, `ف${first}`, ...(/^[وف].{2}/.test(first) ? [first.slice(1)] : [])];
    return starts.some((s) => {
        const w = [s, ...rest];
        const size = Math.min(RUN, w.length);
        let gap = false;
        for (let i = 0; i + size <= w.length; i++) {
            const run = w.slice(i, i + size);
            if (index.hasRun(run, book)) continue;
            if (!text.includes(` ${run.join(' ')} `)) return false;
            gap = true;
        }
        return gap;
    });
}

const stemmed = new WeakMap<Gaps, Partial<Record<Book, { ids: Map<string, number>; list: Int32Array }>>>();
/** The stems of each word in the list, as numbers. -1 ends a part. Made once. */
function gapStems(gaps: Gaps, book: Book) {
    let all = stemmed.get(gaps);
    if (!all) stemmed.set(gaps, (all = {}));
    if (!all[book]) {
        const ids = new Map<string, number>();
        const known = new Map<string, number>();
        const list: number[] = [];
        for (const part of gaps[book].split('\n')) {
            for (const w of part.split(' ')) {
                let id = known.get(w);
                if (id === undefined) {
                    const s = stem(w);
                    id = ids.get(s) ?? ids.size;
                    ids.set(s, id);
                    known.set(w, id);
                }
                list.push(id);
            }
            list.push(-1);
        }
        all[book] = { ids, list: Int32Array.from(list) };
    }
    return all[book]!;
}

/** Does the other copy have it in other words, in a gap of ours? */
function nearGap(quote: string, book: Book, index: HadithIndex, gaps: Gaps): boolean {
    const w = index.weights(quote);
    const { ids, list } = gapStems(gaps, book);
    const of = new Int32Array(ids.size).fill(-1);
    for (const [s, k] of w.ids) if (ids.has(s)) of[ids.get(s)!] = k;
    for (let from = 0, i = 0, hits = 0; i < list.length; i++) {
        if (list[i] >= 0) {
            if (of[list[i]] >= 0) hits++;
            continue;
        }
        const start = from;
        from = i + 1;
        if (hits && bestShare(w, i - start, (k) => (of[list[start + k]] < 0 ? undefined : of[list[start + k]])) >= NEAR_SHARE) return true;
        hits = 0;
    }
    return false;
}

/**
 * `quote` is the text that was found, and `found` holds every hadith that has it.
 * Undefined when there is nothing to say.
 */
export function compareBooks(quote: string, found: Hadith[], text: Named, index: HadithIndex, gaps: Gaps | undefined): BookCheck | undefined {
    const out: BookCheck = { named: [], has: [], stated: [], near: [], none: [], unsure: [], others: text.others };
    const list = words(quote).map((x) => x.w);
    for (const book of text.books) {
        const where = judge(book);
        out[where].push(book);
        if (where !== 'unsure') out.named.push(book);
    }
    const inMuslim = found.filter((h) => h.c === 'muslim');
    if (out.has.includes('muslim') && inMuslim.every((h) => h.gradeState === 'intro')) out.intro = true;
    return out.named.length || out.others.length ? out : undefined;

    function judge(book: Book): 'has' | 'stated' | 'near' | 'none' | 'unsure' {
        if (found.some((h) => h.c === book)) return 'has';
        const lines = found.flatMap((h) => h.attribution ?? []);
        if (lines.some((a) => says(a, book))) return 'stated';
        // HadeethEnc mentions the book in another way, such as "the meaning is in Muslim".
        if (lines.some((a) => mentionsBook(a, book))) return 'unsure';
        // The text claims less than the exact words. Or we cannot know: the list is
        // missing, the book has the words and goes on with "except", or ours has a gap.
        if (text.meaning || !gaps || index.hasRun(list, book) || inGap(list, book, index, gaps)) return 'unsure';
        const close = index.close(quote, book);
        if (close) return close.ops.filter((o) => o.op !== 'same').length <= EDITION ? 'unsure' : 'near';
        return index.hasRunButOne(list, book) || index.isNear(quote, book, NEAR_SHARE) || nearGap(quote, book, index, gaps) ? 'near' : 'none';
    }
}

function says(attribution: string, book: Book): boolean {
    const { books, meaning } = readBooks(attribution);
    return books.includes(book) && !meaning;
}
