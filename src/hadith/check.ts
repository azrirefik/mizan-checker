import { sourceNote, starts } from './frame';
import { GRADE_TEXT, gradeView, type GradeView } from './grade';
import { MIN_SAME, type Close, type HadithIndex, type Match } from './index';
import { words } from './words';

export const MAX_CHARS = 50_000;
/** Most quotes checked in one paste. The result says how many there were. */
export const MAX_QUOTES = 60;

/** Most places tried as the start of a hadith, after an introduction. */
const MAX_STARTS = 60;

/** Quotes inside quotes: how deep to look. */
const MAX_DEPTH = 4;

export type Wording = 'same' | 'differs' | 'not_found' | 'too_short' | 'verse';

export interface HadithResult {
    /** The part that was compared: text.slice(start, end). Ranges in close.ops count from its start. */
    quote: string;
    start: number;
    end: number;
    /** The whole quote as pasted, with any introduction and source note. Holds start and end. */
    outer: { start: number; end: number };
    /** True when words of the quote lie outside start and end. They were not compared. */
    part: boolean;
    wording: Wording;
    match?: Match;
    close?: Close;
    /** Other hadiths with the same wording, each with its own grades */
    others: Match[];
    alsoVerse: boolean;
    /** The answer put this quote in verse brackets ﴿ ﴾ */
    markedAsVerse: boolean;
    grade?: GradeView;
}

export interface CheckResult {
    results: HadithResult[];
    /** True when the paste has words that no result covers */
    uncheckedText: boolean;
    /** Quotes found in the paste, and how many of them were checked */
    quotesFound: number;
    quotesChecked: number;
    message?: 'no_arabic' | 'too_long';
}

// ---------- page text, from the design ----------

export const WORDING_TEXT: Record<Wording, { title: string; text: string }> = {
    same: { title: 'Same wording', text: 'Every word matches this hadith.' },
    differs: { title: 'Wording differs', text: 'Close to this hadith, but the wording is different.' },
    not_found: {
        title: 'Not found',
        text: 'Not found in the collections we checked. This does not prove it is false. Check with a scholar or a larger collection.',
    },
    too_short: { title: 'Too short', text: 'Paste at least 3 words.' },
    verse: { title: 'This is a verse', text: 'This is a Quran verse, not a hadith.' },
};
export const NOTE_TEXT = {
    part: 'Only the marked part was compared. The words around it were not checked.',
    leadExtra: 'Your text starts with an extra "and" or "so".',
    leadMissing: 'The hadith starts this part with "and" or "so".',
    oneSource: 'Wording confirmed by one source only.',
    authorNote: 'This part is, or includes, a note by the author of the book.',
    speaker: 'Read the full narration to see who said these words.',
    alsoVerse: 'This text is also a Quran verse',
};
export const MESSAGE_TEXT = {
    no_arabic: 'Paste the hadith in Arabic.',
    too_long: 'This text is too long. Paste up to 50,000 characters at a time.',
};

/** Title, sentence and notes for the wording part of a result. */
export function wordingView(r: HadithResult): { title: string; text: string; notes: string[] } {
    const notes: string[] = [];
    if (r.part) notes.push(NOTE_TEXT.part);
    if (r.match) {
        if (r.match.lead === 'extra') notes.push(NOTE_TEXT.leadExtra);
        if (r.match.lead === 'missing') notes.push(NOTE_TEXT.leadMissing);
        if (!r.match.wordingConfirmed) notes.push(NOTE_TEXT.oneSource);
        if (r.match.note) notes.push(NOTE_TEXT.authorNote);
        notes.push(NOTE_TEXT.speaker);
    }
    if (r.alsoVerse) notes.push(NOTE_TEXT.alsoVerse);
    return { ...WORDING_TEXT[r.wording], notes };
}

// ---------- quotes ----------

interface Span {
    /** Inside the marks */
    start: number;
    end: number;
    verse: boolean;
    inner: Span[];
}

const PAIRS: [string, string][] = [
    ['«', '»'],
    ['“', '”'],
    ['﴿', '﴾'],
];

/**
 * Pairs of ". This mark has no direction, but the spaces around it often show
 * one: an opening mark stands against the word after it, a closing mark against
 * the word before it. So one missing mark does not turn the words between two
 * quotes into a quote.
 */
function straightPairs(text: string): [number, number][] {
    const out: [number, number][] = [];
    // Bold marks and direction marks say nothing about the side.
    const skip = /[*_\u200B-\u200F\u202A-\u202E\u2060-\u2069]/;
    const word = (i: number, step: 1 | -1) => {
        while (skip.test(text[i] ?? '')) i += step;
        return /[\p{L}\p{M}\p{N}.!?؟،؛…]/u.test(text[i] ?? '');
    };
    let open = -1;
    for (let i = text.indexOf('"'); i !== -1; i = text.indexOf('"', i + 1)) {
        const before = word(i - 1, -1);
        const after = word(i + 1, 1) && !/[.!?؟،؛…]/.test(text[i + 1]);
        const side = before === after ? '' : before ? 'close' : 'open';
        if (open < 0 ? side !== 'close' : side === 'open') open = i;
        else if (open >= 0) {
            out.push([open, i]);
            open = -1;
        }
    }
    return out;
}

/** Pairs of quotation marks, outermost first, with the ones inside them. */
function quoted(text: string): Span[] {
    const all: Span[] = [];
    const add = (start: number, end: number, verse = false) => all.push({ start, end, verse, inner: [] });
    for (const [first, second] of PAIRS) {
        const at = [...text.matchAll(new RegExp(`[${first}${second}]`, 'g'))];
        // Some answers have the two marks the wrong way round.
        const turned = at.length > 1 && at[0][0] === second && at[at.length - 1][0] === first;
        const open = turned ? second : first;
        const stack: number[] = [];
        for (const m of at) {
            if (m[0] === open) stack.push(m.index!);
            else if (stack.length) add(stack.pop()! + 1, m.index!, first === '﴿');
        }
    }
    for (const [a, b] of straightPairs(text)) add(a + 1, b);

    all.sort((a, b) => a.start - b.start || b.end - a.end);
    const top: Span[] = [];
    for (const s of all) {
        let list = top;
        for (let depth = 0; depth < MAX_DEPTH; depth++) {
            const last = list[list.length - 1];
            if (!last || s.start > last.end) {
                list.push(s);
                break;
            }
            // Pairs that cross each other, or are too deep, make no sense. They
            // are left out, and their text counts as not checked.
            if (s.end > last.end) break;
            list = last.inner;
        }
    }
    return top;
}

// ---------- one quote ----------

interface Checker {
    text: string;
    index: HadithIndex;
    isVerse: (t: string) => boolean;
}

function checkSpan({ text, index, isVerse }: Checker, start: number, end: number, verse = false): HadithResult {
    const piece = text.slice(start, end);
    const list = words(piece);
    const n = list.length;
    /** The result for words a to b of the quote */
    const result = (a: number, b: number, more: Partial<HadithResult> & { wording: Wording }): HadithResult => {
        const from = n ? start + list[a].start : start;
        const to = n ? start + list[b - 1].end : end;
        const base = { quote: text.slice(from, to), start: from, end: to, outer: { start, end }, part: b - a < n };
        return { ...base, others: [], alsoVerse: false, markedAsVerse: verse, ...more };
    };
    const cut = ([a, b]: [number, number]) => piece.slice(list[a].start, list[b - 1].end);
    if (n < MIN_SAME) return result(0, n, { wording: 'too_short' });

    let heads = [0, ...starts(list, (w) => index.isName(w))];
    // Real chains have far fewer. This keeps "he said, he said, ..." from taking minutes.
    if (heads.length > MAX_STARTS) heads = [...heads.slice(0, MAX_STARTS / 2), ...heads.slice(-MAX_STARTS / 2)];
    const tail = sourceNote(piece, list);
    // Nothing but "the Prophet said": there is no hadith here to compare.
    if (heads[heads.length - 1] >= tail) return result(0, n, { wording: 'too_short' });

    // The whole quote first, then without the source note, then without the
    // introduction. Longest first, so as much as possible is compared.
    const parts = heads
        .flatMap((a): [number, number][] => (tail < n ? [[a, n], [a, tail]] : [[a, n]]))
        .filter(([a, b]) => b - a >= MIN_SAME)
        .sort((x, y) => y[1] - y[0] - (x[1] - x[0]));
    for (const p of parts) {
        const found = index.same(cut(p));
        if (!found.length) continue;
        const [match, ...others] = found;
        const grade = gradeView(match.hadith, others.map((m) => m.hadith), match.to - match.from);
        return result(...p, { wording: 'same', match, others, alsoVerse: isVerse(cut(p)), grade });
    }

    // The slower checks only try the whole quote and its shortest part.
    const ends = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
    // Part of a verse is still a verse. So if the shortest part is not one, the
    // longer ones are not either, and the slow verse check runs only once.
    if (isVerse(cut(ends[ends.length - 1]))) {
        const p = ends.find((x) => isVerse(cut(x)))!;
        return result(...p, { wording: 'verse' });
    }
    let best: { p: [number, number]; close: Close } | undefined;
    for (const p of ends) {
        const close = index.close(cut(p));
        if (close && (!best || close.score > best.close.score)) best = { p, close };
    }
    if (!best) return result(0, n, { wording: 'not_found' });
    const view = gradeView(best.close.hadith);
    const grade = { ...view, notes: [GRADE_TEXT.original, ...view.notes] };
    return result(...best.p, { wording: 'differs', close: best.close, grade });
}

const longEnough = (c: Checker) => (s: Span) => words(c.text.slice(s.start, s.end)).length >= MIN_SAME;

interface Batch {
    results: HadithResult[];
    /** Quotes there were, checked or not */
    found: number;
}

/** Check quotes in order, up to `room` of them. */
function checkAll(c: Checker, spans: Span[], room: number): Batch {
    const out: Batch = { results: [], found: 0 };
    for (const s of spans) {
        const left = room - out.results.length;
        const b = left > 0 ? checkNested(c, s, left) : { results: [], found: 1 };
        out.results.push(...b.results);
        out.found += b.found;
    }
    return out;
}

/** A quote in marks. If it is not found as a whole, try the quotes inside it. */
function checkNested(c: Checker, s: Span, room: number): Batch {
    const whole = checkSpan(c, s.start, s.end, s.verse);
    // When the whole is close to a hadith, keep that: it shows what was changed.
    const inner = whole.wording === 'not_found' ? s.inner.filter(longEnough(c)) : [];
    const deep = checkAll(c, inner, room);
    return deep.results.some((r) => r.wording !== 'not_found') ? deep : { results: [whole], found: 1 };
}

/**
 * A narration often has marks only around what was said in it. Then the story
 * around the marks belongs to the hadith too, and a change there must not go
 * unseen. This gives the result for the whole text when at least 3 words, and
 * half of the words, outside the marks line up with the same hadith.
 */
function oneHadith(c: Checker, spans: Span[]): HadithResult | false {
    const r = checkSpan(c, 0, c.text.length);
    if (r.wording !== 'same' && r.wording !== 'differs') return false;
    const outside = words(r.quote).filter((w) => !spans.some((s) => r.start + w.start >= s.start && r.start + w.end <= s.end));
    const found = r.close ? new Set(r.close.ops.filter((o) => o.op === 'same').map((o) => o.quoteRange![0])) : null;
    const fits = outside.filter((w) => !found || found.has(w.start)).length;
    if (r.wording === 'same' && !r.part) return r;
    return fits >= MIN_SAME && fits * 2 >= outside.length ? r : false;
}

/**
 * Check pasted text. `isVerse` says if a text is a Quran verse (the Quran
 * engine gives it). Nothing here changes a source's text or grade.
 */
export function checkHadith(text: string, index: HadithIndex, isVerse: (t: string) => boolean): CheckResult {
    const none = { results: [], uncheckedText: false, quotesFound: 0, quotesChecked: 0 };
    if (text.length > MAX_CHARS) return { ...none, message: 'too_long' };
    if (!words(text).length) return { ...none, message: 'no_arabic' };

    const c: Checker = { text, index, isVerse };
    const spans = quoted(text).filter(longEnough(c));
    const whole = spans.length ? oneHadith(c, spans) : checkSpan(c, 0, text.length);
    const { results, found } = whole ? { results: [whole], found: 1 } : checkAll(c, spans, MAX_QUOTES);

    // Is there a word that no result covers?
    let rest = '';
    let at = 0;
    for (const r of results) {
        rest += text.slice(at, r.start) + '\n';
        at = r.end;
    }
    rest += text.slice(at);
    return {
        results,
        uncheckedText: words(rest).length > 0 || /[\p{L}\p{N}]/u.test(rest.replace(/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/g, '')),
        quotesFound: found,
        quotesChecked: results.length,
    };
}
