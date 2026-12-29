import type { Book, Named } from './book';
import { readBooks } from './book';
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
    /** The books of the six that the text names. A book that we cannot judge is left out. */
    named: Book[];
    /** They have the words */
    has: Book[];
    /** HadeethEnc has the words, and names them as a source */
    stated: Book[];
    /** They do not have the words, but they have something close */
    near: Book[];
    /** They have nothing close */
    none: Book[];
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

/** Does the other copy have it in other words, in a gap of ours? */
function nearGap(quote: string, book: Book, index: HadithIndex, gaps: Gaps): boolean {
    const w = index.weights(quote);
    const known = new Map<string, number | undefined>();
    const at = (x: string) => {
        if (!known.has(x)) known.set(x, w.ids.get(stem(x)));
        return known.get(x);
    };
    return gaps[book].split('\n').some((part) => {
        const list = part.split(' ');
        return bestShare(w, list.length, (i) => at(list[i])) >= NEAR_SHARE;
    });
}

/**
 * `quote` is the text that was found, and `found` holds every hadith that has it.
 * Undefined when there is nothing to say.
 */
export function compareBooks(quote: string, found: Hadith[], text: Named, index: HadithIndex, gaps: Gaps | undefined): BookCheck | undefined {
    const out: BookCheck = { named: [], has: [], stated: [], near: [], none: [], others: text.others };
    const list = words(quote).map((x) => x.w);
    for (const book of text.books) {
        let where: Book[] | undefined;
        if (found.some((h) => h.c === book)) where = out.has;
        else if (found.some((h) => h.attribution && says(h.attribution, book))) where = out.stated;
        // The text claims less than the exact words. Or we cannot know: the list is
        // missing, the book has the words and goes on with "except", or ours has a gap.
        else if (text.meaning || !gaps || index.hasRun(list, book) || inGap(list, book, index, gaps)) continue;
        else if (edits(index, quote, book) <= EDITION) continue;
        else if (index.close(quote, book) || index.share(quote, book) >= NEAR_SHARE || nearGap(quote, book, index, gaps)) where = out.near;
        else where = out.none;
        where.push(book);
        out.named.push(book);
    }
    return out.named.length || out.others.length ? out : undefined;
}

/** How many words differ from the nearest hadith of the book. Infinity when none is near. */
function edits(index: HadithIndex, quote: string, book: Book): number {
    return index.close(quote, book)?.ops.filter((o) => o.op !== 'same').length ?? Infinity;
}

function says(attribution: string, book: Book): boolean {
    const { books, meaning } = readBooks(attribution);
    return books.includes(book) && !meaning;
}
