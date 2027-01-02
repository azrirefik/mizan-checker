import { namedBooks } from './book';
import { compareBooks, type BookCheck, type Gaps } from './compare';
import { isOtherLanguage } from '../normalizer';
import { chainEnd, endsWithSpeaker, hasChain, introduction, isFrameWord, isPeace, onlyNarrators, sourceNote, starts } from './frame';
import { GRADE_TEXT, gradeView, type GradeView } from './grade';
import { MIN_SAME, rank, type Close, type HadithIndex, type Match } from './index';
import { mayName, namesIn, saysGodSaid } from './names';
import { goesOn, nextWords, spelling, type Spelling } from './source';
import { atoms, DOTS, type Atom } from './split';
import type { Hadith } from './types';
import { words, type Word } from './words';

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
    /**
     * Set when a condition or an exception follows the quote in the same sentence.
     * What comes next, as [start, end) characters of match.hadith.text.
     */
    goesOn?: [number, number];
    /**
     * Set when the source sentence goes on and goesOn is not set. Up to 8 words that
     * come next, as [start, end) characters of match.hadith.text.
     */
    next?: [number, number];
    /** The text is only a chain of narrators or an introduction. Wording is 'too_short', with no match and no grade. */
    narratorsOnly?: 'chain' | 'intro';
    /** Matched words that the source spells in another way */
    spelling?: Spelling[];
    /** The text names a companion before the quote, and no narration found has that name */
    narratorDiffers?: true;
    /** The text says that Allah said it, and no narration found says so */
    godDiffers?: true;
    /**
     * This is one part of a longer quote. 'cut': one hadith has every part, and the
     * quote shows with "..." that words are left out. 'many': the parts stand side by
     * side, and are from different hadiths.
     */
    joined?: 'cut' | 'many';
    /** The words of the quote with no introduction and no source note, when that is less than `quote` */
    core?: string;
    /** The books that the text names, compared with the books that have the words */
    books?: BookCheck;
}

export interface CheckResult {
    results: HadithResult[];
    /** True when the paste has words that no result covers */
    uncheckedText: boolean;
    /** Quotes found in the paste, and how many of them were checked */
    quotesFound: number;
    quotesChecked: number;
    message?: 'no_arabic' | 'other_language' | 'too_long';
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
/** Instead of the text for "too short" when narratorsOnly is set. */
export const NARRATORS_TEXT = {
    chain: { title: 'Only narrators', text: 'This is only the chain of narrators. Paste the hadith itself.' },
    intro: { title: 'Only an introduction', text: 'This is only an introduction. Paste the words of the hadith.' },
};
export const NOTE_TEXT = {
    part: 'Only the marked part was compared. The words around it were not checked.',
    leadExtra: 'Your text starts with an extra "and" or "so".',
    leadMissing: 'The hadith starts this part with "and" or "so".',
    oneSource: 'Wording confirmed by one source only.',
    authorNote: 'This part is, or includes, a note by the author of the book.',
    speaker: 'Read the full narration to see who said these words.',
    alsoVerse: 'This text is also a Quran verse',
    goesOn: 'Your quote stops in the middle of a sentence. Read what comes next, it can change the meaning.',
    spelling: 'Some words are spelled differently from the source.',
    cut: 'Your quote is cut at "...". Each part was checked on its own. The words left out can change the meaning.',
    many: 'Your text joins parts of different hadiths. They are not one narration.',
    narrator: 'The narrator named in your text is not in this narration.',
    god: 'Your text says that Allah said these words. This narration does not say that.',
    more: 'Your text has more than the hadith. Paste only the words of the hadith.',
};
/** Instead of the text for "same" when goesOn is set. */
export const GOES_ON_TEXT = 'Every word you pasted is in this hadith, but the hadith goes on.';
/** Instead of the text for "same" when the quote has more parts. */
export const JOINED_TEXT = 'Every word of this part is in this hadith.';
/**
 * Instead of the text for "same" when spelling is set. There is no other title for
 * two real words (أبي and أبى). The data cannot tell them from one word with two
 * spellings (ورياء and ورئاء): the sources use both spellings in both cases.
 */
export const SPELLING_TEXT = 'The words match this hadith, but some are spelled differently. Check them, because spelling can change the meaning.';
export const MESSAGE_TEXT = {
    no_arabic: 'Paste the hadith in Arabic.',
    other_language: 'Paste the hadith in Arabic.',
    too_long: 'This text is too long. Paste up to 50,000 characters at a time.',
};

/** Longest text that can be only a hadith, when it is not found. A longer one may have other words around it. */
const MANY_WORDS = 25;
/** Does this look like more than a hadith: a second sentence, a label, or very many words? */
const hasMore = (quote: string): boolean => words(quote).length > MANY_WORDS || /[:：.\n](?=[^:：.\n]*[\u0621-\u064A])/.test(quote);

/** Title, sentence and notes for the wording part of a result. */
export function wordingView(r: HadithResult): { title: string; text: string; notes: string[] } {
    const notes: string[] = [];
    if (r.narratorsOnly) return { ...NARRATORS_TEXT[r.narratorsOnly], notes };
    if (r.part) notes.push(NOTE_TEXT.part);
    if (r.joined) notes.push(NOTE_TEXT[r.joined]);
    if (r.goesOn) notes.push(NOTE_TEXT.goesOn);
    if (r.spelling) notes.push(NOTE_TEXT.spelling);
    if (r.narratorDiffers) notes.push(NOTE_TEXT.narrator);
    if (r.godDiffers) notes.push(NOTE_TEXT.god);
    if (r.match) {
        if (r.match.lead === 'extra') notes.push(NOTE_TEXT.leadExtra);
        if (r.match.lead === 'missing') notes.push(NOTE_TEXT.leadMissing);
        if (!r.match.wordingConfirmed) notes.push(NOTE_TEXT.oneSource);
        if (r.match.note) notes.push(NOTE_TEXT.authorNote);
        notes.push(NOTE_TEXT.speaker);
    }
    if (r.alsoVerse) notes.push(NOTE_TEXT.alsoVerse);
    if (r.wording === 'not_found' && hasMore(r.quote)) notes.push(NOTE_TEXT.more);
    const text = r.spelling ? SPELLING_TEXT : r.goesOn ? GOES_ON_TEXT : r.joined && r.wording === 'same' ? JOINED_TEXT : WORDING_TEXT[r.wording].text;
    return { title: WORDING_TEXT[r.wording].title, text, notes };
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
    ['‹', '›'],
];

/**
 * German marks close with the mark that opens an English quote, and a single
 * mark is also an apostrophe. So these are read as whole pairs, first.
 */
const WHOLE_PAIRS = [/„([^„“”\n]*)[“”]/g, /(?<![\p{L}\p{N}])[‘‚]([^‘’‚\p{Script=Latin}\n]*)[’‘](?![\p{L}\p{N}])/gu];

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
    let rest = text;
    for (const pair of WHOLE_PAIRS)
        for (const m of text.matchAll(pair)) {
            const end = m.index! + m[0].length;
            add(m.index! + 1, end - 1);
            rest = `${rest.slice(0, m.index!)} ${rest.slice(m.index! + 1, end - 1)} ${rest.slice(end)}`;
        }
    for (const [first, second] of PAIRS) {
        const at = [...rest.matchAll(new RegExp(`[${first}${second}]`, 'g'))];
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

/** text.slice(start, end), with any letter or number that is stuck to it: "xword" is not "word". */
function withStuck(text: string, start: number, end: number): string {
    const stuck = /[\p{L}\p{N}]/u;
    while (start > 0 && stuck.test(text[start - 1])) start--;
    while (end < text.length && stuck.test(text[end])) end++;
    return text.slice(start, end);
}

const CHAIN = new Set('حدثنا وحدثنا حدثني وحدثني اخبرنا واخبرنا اخبرني واخبرني انبانا'.split(' '));
/** Most narrations looked at for a name, or for a better one to show first. */
const MAX_LOOK = 300;

/**
 * Which narration to show first. It is the best supported one, unless the text
 * names a narrator (or Allah) and another narration, just as well supported and
 * with the same colour, has that name.
 */
function choose(found: Match[], intro: { words: string[]; god: boolean }, isAlsoVerse: boolean, view: (m: Match) => GradeView) {
    const names = namesIn(intro.words);
    const named = (m: Match) => names.every((p) => mayName(m.hadith.text, p));
    const god = (m: Match) => !intro.god || isAlsoVerse || saysGodSaid(m.hadith.text, m.from);
    let lead = found[0];
    const flags: Pick<HadithResult, 'narratorDiffers' | 'godDiffers'> = {};
    if (names.length || intro.god) {
        const near = found.slice(0, MAX_LOOK);
        const side = (m: Match) => Math.max(1, rank(m.hadith));
        if (!named(lead) || !god(lead)) {
            const better = near.filter((m) => side(m) === side(lead) && named(m) && god(m)).slice(0, 20);
            const { colour } = view(lead);
            lead = better.find((m) => view(m).colour === colour) ?? lead;
        }
        if (found.length <= MAX_LOOK) {
            if (!near.some(named)) flags.narratorDiffers = true;
            if (!near.some(god)) flags.godDiffers = true;
        }
    }
    return { lead, flags };
}

interface Place {
    start: number;
    end: number;
    verse?: boolean;
    /** Where the words before the quote start. An introduction is looked for there. */
    before?: number;
    /** Only look for the same wording, with every word in it or in the introduction */
    onlySame?: boolean;
    /** Show one of these hadiths first. The text around this place is in them too. */
    lead?: Set<Hadith>;
}

function checkSpan(c: Checker, place: Place): HadithResult;
function checkSpan(c: Checker, place: Place & { onlySame: true }): HadithResult | undefined;
function checkSpan({ text, index, isVerse }: Checker, { start, end, verse = false, before = start, onlySame, lead: wanted }: Place): HadithResult | undefined {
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
    const cut = ([a, b]: [number, number]) => withStuck(text, start + list[a].start, start + list[b - 1].end);
    if (n < MIN_SAME) return onlySame ? undefined : result(0, n, { wording: 'too_short' });

    const isName = (w: string) => index.isName(w);
    const narrators = isPeace(list) ? 'intro' : onlyNarrators(list, isName);
    if (narrators) return onlySame ? undefined : result(0, n, { wording: 'too_short', narratorsOnly: narrators });
    let heads = [0, ...starts(list, isName)];
    // Real chains have far fewer. This keeps "he said, he said, ..." from taking minutes.
    if (heads.length > MAX_STARTS) heads = [...heads.slice(0, MAX_STARTS / 2), ...heads.slice(-MAX_STARTS / 2)];
    let tail = onlySame ? n : sourceNote(piece, list);
    // The quote itself: no introduction, no source note. It alone decides what is
    // found. "The Prophet said" is in thousands of hadiths and proves nothing.
    const core: [number, number] = [heads[heads.length - 1], tail];
    let found = core[1] - core[0] < MIN_SAME ? [] : index.same(cut(core));
    if (tail < n && found.some((m) => words(m.hadith.text)[m.to]?.w === list[tail].w)) {
        // The hadith goes on with this word, so it is no source note.
        core[1] = tail = n;
        found = index.same(cut(core));
    }
    if (core[1] - core[0] < MIN_SAME) return onlySame ? undefined : result(0, n, { wording: 'too_short' });
    // Narrators with only a source note after them, or an introduction before them.
    if (onlyNarrators(list.slice(core[0], core[1]), isName)) return onlySame ? undefined : result(0, n, { wording: 'too_short', narratorsOnly: 'chain' });
    const introTo = (at: number) => introduction(words(text.slice(before, start + list[at].start)), isName);

    if (found.length) {
        // The longest part of the text that this narration has, longest first.
        const parts = heads
            .flatMap((a): [number, number][] => (tail < n ? [[a, n], [a, tail]] : [[a, n]]))
            .sort((x, y) => y[1] - y[0] - (x[1] - x[0]));
        const fit = (ok: (m: Match) => boolean): { p: [number, number]; m: Match } => {
            for (const p of parts) {
                const m = p[0] === core[0] && p[1] === core[1] ? found.find(ok) : index.same(cut(p)).find(ok);
                if (m) return { p, m };
            }
            return { p: core, m: found[0] };
        };
        const view = (m: Match) => gradeView(m.hadith, found.filter((x) => x.hadith !== m.hadith).map((x) => x.hadith), core[1] - core[0]);
        const alsoVerse = isVerse(cut(core));
        let { lead, flags } = choose(wanted ? found.filter((m) => wanted.has(m.hadith)) : found, introTo(core[0]), alsoVerse, view);
        // A pasted chain of narrators belongs to one narration. Show that one.
        if (list.slice(0, core[0]).some((w) => CHAIN.has(w.w))) {
            const own = fit(() => true);
            if ((!wanted || wanted.has(own.m.hadith)) && list.slice(own.p[0], core[0]).some((w) => CHAIN.has(w.w))) {
                lead = own.m;
                flags = {};
            }
        }
        const { p, m: match } = fit((m) => m.hadith === lead.hadith);
        const others = found.filter((m) => m.hadith !== match.hadith);
        const stops = goesOn(match, list.slice(p[0], p[1]));
        const next = stops ? undefined : nextWords(match);
        const other = spelling(result(...p, { wording: 'same' }).quote, match);
        return result(...p, { wording: 'same', match, others, alsoVerse, grade: view(match), ...flags, ...(stops && { goesOn: stops }), ...(next && { next }), ...(other.length && { spelling: other }), ...((p[0] !== core[0] || p[1] !== core[1]) && { core: cut(core) }) });
    }
    if (onlySame) return undefined;

    // Part of a verse is still a verse. So if the quote itself is not one, the
    // longer text is not either, and the slow verse check runs only once.
    if (isVerse(cut(core))) return result(...(isVerse(cut([0, n])) ? ([0, n] as [number, number]) : core), { wording: 'verse' });
    // The same narrators before another saying do not make it the same hadith.
    core[0] = Math.max(core[0], Math.min(chainEnd(piece, list, isName), core[1]));
    const close = core[1] - core[0] < MIN_SAME ? null : index.close(cut(core));
    if (!close) return result(0, n, { wording: 'not_found' });
    const grade = gradeView(close.hadith);
    const intro = introTo(core[0]);
    return result(...core, {
        wording: 'differs',
        close,
        // Never green: that would look like approval of the changed text.
        grade: { ...grade, colour: 'neutral', notes: [GRADE_TEXT.original, ...grade.notes] },
        ...(!namesIn(intro.words).every((x) => mayName(close.hadith.text, x)) && { narratorDiffers: true as const }),
        ...(intro.god && !saysGodSaid(close.hadith.text, words(close.hadith.text.slice(0, close.start)).length) && { godDiffers: true as const }),
    });
}

const longEnough = (c: Checker) => (s: Span) => words(c.text.slice(s.start, s.end)).length >= MIN_SAME;

interface Batch {
    results: HadithResult[];
    /** Quotes there were, checked or not */
    found: number;
}

/** Check quotes in order, up to `room` of them. */
function checkAll(c: Checker, spans: Span[], room: number, before = 0): Batch {
    const out: Batch = { results: [], found: 0 };
    for (const [i, s] of spans.entries()) {
        const left = room - out.results.length;
        const b = left > 0 ? checkNested(c, s, left, i ? spans[i - 1].end : before) : { results: [], found: 1 };
        out.results.push(...b.results);
        out.found += b.found;
    }
    return out;
}

/** A quote in marks. If it is not found as a whole, try the quotes inside it. */
function checkNested(c: Checker, s: Span, room: number, before: number): Batch {
    const whole = checkSpan(c, { ...s, before });
    if (whole.wording === 'not_found' || whole.wording === 'differs') {
        const cut = betweenDots(c, s, before);
        if (cut) return { results: cut.slice(0, room), found: cut.length };
    }
    // When the whole is close to a hadith, keep that: it shows what was changed.
    const inner = whole.wording === 'not_found' ? s.inner.filter(longEnough(c)) : [];
    const deep = checkAll(c, inner, room, before);
    return deep.results.some((r) => r.wording !== 'not_found') ? deep : { results: [whole], found: 1 };
}

/** "The hadith", "to its end": what answers write after the dots */
const TO_THE_END = new Set('الحديث الخ انتهي اخره الي'.split(' '));

/**
 * "Actions are ... his emigration is": a quote with a cut that it shows. Only
 * when one hadith has every piece, in this order.
 */
function betweenDots(c: Checker, s: Pick<Span, 'start' | 'end'> & { verse?: boolean }, before: number): HadithResult[] | undefined {
    const text = c.text.slice(s.start, s.end);
    if (!DOTS.test(text)) return undefined;
    const places: (Place & { onlySame: true })[] = [];
    let parts = 0;
    let at = s.start;
    let last: Match[] | undefined;
    for (const piece of text.split(/(…|\.{2,})/)) {
        const place = { start: at, end: at + piece.length, verse: s.verse, before: places.length ? at : before, onlySame: true as const };
        at = place.end;
        const list = words(piece);
        if (list.every((w) => TO_THE_END.has(w.w)) || onlyNarrators(list, (w) => c.index.isName(w))) continue;
        parts++;
        if (last && list.length < MIN_SAME) {
            // Too short to look for by itself. The same hadith must have it, further on.
            const w = list.map((x) => x.w);
            last = last.slice(0, MAX_LOOK).filter((m) => words(m.hadith.text).some((_, i, all) => i >= m.to && w.every((x, k) => all[i + k]?.w === x)));
            if (!last.length) return undefined;
            continue;
        }
        const r = checkSpan(c, place);
        if (!r) return undefined;
        const here = [r.match!, ...r.others].filter((m) => !last || last.some((x) => x.hadith === m.hadith && x.to <= m.from));
        if (!here.length) return undefined;
        last = here;
        places.push(place);
    }
    if (!last) return undefined;
    // Each part must lead to a hadith that has them all. The grade of a hadith with
    // only one of the parts says nothing about the quote.
    const lead = new Set(last.map((m) => m.hadith));
    return places.map((p) => ({ ...checkSpan(c, { ...p, lead })!, ...(parts > 1 && { joined: 'cut' as const }) }));
}

/**
 * A narration often has marks only around what was said in it. Then the story
 * around the marks belongs to the hadith too, and a change there must not go
 * unseen. This gives the result for the whole text when at least 3 words, and
 * half of the words, outside the marks line up with the same hadith. Words of an
 * introduction do not count: they are in thousands of hadiths.
 */
function oneHadith(c: Checker, spans: Span[]): HadithResult | false {
    const r = checkSpan(c, { start: 0, end: c.text.length });
    if (r.wording !== 'same' && r.wording !== 'differs') return false;
    if (r.wording === 'same' && !r.part) return r;
    const outside = words(r.quote).filter((w) => !isFrameWord(w.w) && !spans.some((s) => r.start + w.start >= s.start && r.start + w.end <= s.end));
    const found = r.close ? new Set(r.close.ops.filter((o) => o.op === 'same').map((o) => o.quoteRange![0])) : null;
    const fits = outside.filter((w) => !found || found.has(w.start)).length;
    return fits >= MIN_SAME && fits * 2 >= outside.length ? r : false;
}

// ---------- text without marks ----------

/** Is this an answer in English, Malay or another language with Latin letters? */
const inEnglish = (text: string): boolean => (text.match(/\p{Script=Latin}/gu)?.length ?? 0) * 10 > (text.match(/[\u0621-\u064A]/g)?.length ?? 0);

/** Most pieces joined into one quote */
const MAX_JOIN = 12;

/**
 * Find hadiths between labels, comments and other hadiths. First the pieces
 * that have the same wording, the longest first. What is left between them is
 * then checked too, and what is not found is said, unless it is a comment.
 */
function checkPieces(c: Checker, from: number, to: number): HadithResult[] {
    const all = atoms(c.text, from, to);
    const out: HadithResult[] = [];
    let before = from;
    let left: Atom[] = [];
    let comment = false;
    /** The piece before this one was a quote, so this one may be the next */
    let after = false;
    // A match inside a longer sentence is not enough: "whoever says so: .." is one
    // text, and its start may be made up. The words around it must be a comment, an
    // introduction, a label of 1 or 2 words before it, or stand outside brackets.
    const size = (a: Atom) => words(c.text.slice(a.start, a.end)).length;
    const light = (a: Atom) => a.comment || introduced(c, a, true);
    const leads = (a: Atom) => light(a) || endsWithSpeaker(words(c.text.slice(a.start, a.end)));
    // In an answer in English or Malay, the Arabic text is a quote. In an Arabic answer, a line with no full stop may be one.
    const foreign = inEnglish(c.text);
    const ownLine = (i: number, j: number) => all[i].line && (j >= all.length || all[j].line) && !/^[\s*_"”»]*[.!؟?:]/.test(c.text.slice(all[j - 1].end));
    const alone = (i: number, j: number, r: HadithResult): boolean =>
        (all[i].opens && all[j - 1].closes) ||
        ((all[i].hard || leads(all[i - 1]) || (all[i - 1].hard && size(all[i - 1]) < MIN_SAME)) && (j >= all.length || all[j].hard || (light(all[j]) && !continues(c, r, all[j]))));
    /** A changed hadith in brackets or behind a label */
    const closeIn = (i: number, j: number): HadithResult[] =>
        j - i < 2
            ? []
            : all.slice(i, j).flatMap((a, k) => {
                  const r = checkSpan(c, { start: a.start, end: a.end, before });
                  return (r.wording === 'differs' || r.wording === 'verse') && alone(i + k, i + k + 1, r) ? [r] : [];
              });
    /** The hadith just found, when the short text beside it is a changed part of it: "... and the paradise of the Muslim" */
    const changed = (r: HadithResult | undefined, u: { start: number; end: number }): HadithResult | undefined => {
        if (r?.wording !== 'same' || r.joined || !besideIt(c, r, u)) return undefined;
        const both = checkSpan(c, { start: Math.min(r.start, u.start), end: Math.max(r.end, u.end), before: Math.min(before, r.start, u.start) });
        return both.wording === 'same' || both.wording === 'verse' ? undefined : both;
    };
    /** Gives what to show in place of `found`, when the text before it is a changed part of it */
    const flush = (found?: HadithResult): HadithResult | undefined => {
        let instead: HadithResult | undefined;
        for (let i = 0; i < left.length && out.length < MAX_QUOTES; ) {
            // "[al-Baqara: 153]" says nothing about the text before or after it
            if (left[i].label === 'source') {
                i++;
                continue;
            }
            if (left[i].label) {
                comment = false;
                after = after || left[i].label === 'hadith';
                i++;
                continue;
            }
            let j = i + 1;
            while (j < left.length && !left[j].hard && !left[j].comment && !left[j - 1].comment) j++;
            const unit = { start: left[i].start, end: left[j - 1].end, before };
            const intro = introduced(c, unit);
            if (left[i].item || intro) comment = false;
            // The hadith just found goes on with this very word. So this is a changed end, not a comment.
            const forced = continues(c, out[out.length - 1], unit);
            if (left[i].comment && !forced) comment = true;
            // A whole sentence on the line of a hadith. The user may take it for a part of it.
            const [from, to] = [all.indexOf(left[i]), all.indexOf(left[i]) + j - i];
            const beside = left[i].hard && (to >= all.length || all[to].hard) && sameLine(c, out, found, unit);
            if (!comment && words(c.text.slice(unit.start, unit.end)).length >= MIN_SAME) {
                const r = checkSpan(c, unit);
                // A saying comes after its narrators.
                if (r.narratorsOnly) after = true;
                const good = r.wording !== 'not_found' && r.wording !== 'too_short' && alone(from, to, r);
                const more = good ? [r] : r.narratorsOnly ? [] : (sideBySide(c, unit) ?? closeIn(from, to));
                if (more.length) out.push(...more);
                else if (r.wording === 'not_found' && (left[i].item || intro || after || forced || beside || foreign || ownLine(from, to))) out.push(r);
                after = after || more.length > 0;
                before = unit.end;
            } else if (comment) after = false;
            else if (!introduced(c, unit, true)) {
                const last = changed(out[out.length - 1], unit);
                if (last) out[out.length - 1] = last;
                else if (j === left.length) instead = changed(found, unit);
            }
            i = j;
        }
        left = [];
        return instead;
    };
    for (let i = 0; i < all.length && out.length < MAX_QUOTES; ) {
        let r: HadithResult[] | undefined;
        let j = Math.min(all.length, i + MAX_JOIN) + 1;
        while (!r && --j > i) {
            const place = { start: all[i].start, end: all[j - 1].end };
            const from = left.length ? left[left.length - 1].end : before;
            const one = checkSpan(c, { ...place, before: from, onlySame: true });
            r = one ? [one] : betweenDots(c, place, from);
            // "Good hadith" and "this is a hadith that .." are also in at-Tirmidhi's own notes.
            const label = all[i].comment && words(r?.[0].quote ?? '').length < 2 * MIN_SAME;
            // A story can quote a verse. The same verse in a hadith does not prove the story.
            const verse = r?.some((x) => x.alsoVerse) && !(all[i].hard && (j >= all.length || all[j].hard));
            if (r && (label || verse || !alone(i, j, r[r.length - 1]))) r = undefined;
        }
        if (!r) {
            left.push(all[i++]);
            continue;
        }
        r[0] = flush(r[0]) ?? r[0];
        out.push(...r);
        before = r[r.length - 1].end;
        comment = false;
        after = true;
        i = j;
    }
    flush();
    return out.slice(0, MAX_QUOTES);
}

/** Does this start with an introduction, such as "the Prophet said"? With `only`: is it nothing else? */
function introduced(c: Checker, u: { start: number; end: number }, only = false): boolean {
    const list = words(c.text.slice(u.start, u.end));
    const heads = starts(list, (w) => c.index.isName(w));
    return only ? heads.includes(list.length) : heads.length > 0;
}

/** Is there a found hadith on the line of this text? */
function sameLine(c: Checker, out: HadithResult[], next: HadithResult | undefined, u: { start: number; end: number }): boolean {
    const last = out[out.length - 1];
    return (last?.wording === 'same' && !c.text.slice(last.end, u.start).includes('\n')) || (!!next && !c.text.slice(u.end, next.start).includes('\n'));
}

/** Is the next word of the text also the next word of the hadith just found? */
function continues(c: Checker, last: HadithResult | undefined, u: { start: number; end: number }): boolean {
    if (!last?.match || words(c.text.slice(last.end, u.start)).length) return false;
    const next = words(c.text.slice(u.start, u.end))[0]?.w;
    return [last.match, ...last.others.slice(0, MAX_LOOK)].some((m) => words(m.hadith.text)[m.to]?.w === next);
}

/** "And praise be to God", "and thank you": a closing, and no part of the hadith before it */
const CLOSING = /^و(?:شكرا|الشكر|الحمد|السلام|عليكم|الله|بارك|جزا|صل|كفي|نسال|هذا|هذه|هو|هي|للحديث|اعلم)/;
/**
 * Does this short text, just before or after a hadith, belong to it? It has a word that the hadith has at that place,
 * or it is the next line and starts with "and".
 */
function besideIt(c: Checker, r: HadithResult, u: { start: number; end: number }): boolean {
    const after = u.start >= r.end;
    if (!r.match || words(after ? c.text.slice(r.end, u.start) : c.text.slice(u.end, r.start)).length) return false;
    const list = words(c.text.slice(u.start, u.end)).map((x) => x.w);
    if (after && /^و../.test(list[0]) && !CLOSING.test(list[0]) && /^[ \t*_،,؛]*\n?[ \t*_]*$/.test(c.text.slice(r.end, u.start))) return true;
    return [r.match, ...r.others.slice(0, MAX_LOOK)].some((m) => {
        const all = words(m.hadith.text);
        const near = after ? all.slice(m.to, m.to + list.length + 1) : all.slice(Math.max(0, m.from - list.length - 1), m.from);
        return near.some((x) => list.includes(x.w) && !isFrameWord(x.w));
    });
}

/** Most words looked at for hadiths with nothing between them */
const MAX_SIDE = 300;
/** Fewest words of each of them */
const MIN_SIDE = 4;

/**
 * Two or more hadiths with nothing between them. Accepted only when they fill
 * the text to the last word, each piece is a whole sentence or saying in the
 * source, and neighbours are not from one hadith (that would be a hidden cut).
 */
function sideBySide(c: Checker, u: { start: number; end: number; before: number }): HadithResult[] | undefined {
    const text = c.text.slice(u.start, u.end);
    const list = words(text);
    const n = list.length;
    const isName = (w: string) => c.index.isName(w);
    const first = Math.max(chainEnd(text, list, isName), ...starts(list, isName));
    // No saying starts with "he told us".
    if (CHAIN.has(list[first]?.w)) return undefined;
    if (n > MAX_SIDE || n - first < 2 * MIN_SIDE) return undefined;
    const same = (a: number, b: number) => c.index.same(withStuck(c.text, u.start + list[a].start, u.start + list[b - 1].end));
    const dead = new Set<number>();
    const fill = (at: number, last: Set<unknown>): [number, number][] | undefined => {
        if (at === n) return [];
        if (dead.has(at) || n - at < MIN_SIDE) return undefined;
        let far = at + MIN_SIDE - 1;
        // A piece that stops just before "except" never matches. So look one word further too.
        while (far < n && (same(at, far + 1).length || (far + 2 <= n && same(at, far + 2).length))) far++;
        for (let b = far; b >= at + MIN_SIDE; b--) {
            const found = same(at, b).filter((m) => !m.lead && !last.has(m.hadith) && standsAlone(m));
            // "for God is one" goes on from the words before it.
            if (at > first && /^[وف]/.test(list[at].w)) break;
            if (!found.length || onlyNarrators(list.slice(at, b), isName)) continue;
            const rest = fill(b, new Set(same(at, b).map((m) => m.hadith)));
            if (rest) return [[at, b], ...rest];
        }
        dead.add(at);
        return undefined;
    };
    const tiles = fill(first, new Set());
    if (!tiles || tiles.length < 2) return undefined;
    return tiles.map(([a, b], i) => ({
        ...checkSpan(c, { start: u.start + list[i ? a : 0].start, end: u.start + list[b - 1].end, before: i ? u.start + list[a].start : u.before }),
        joined: 'many' as const,
    }));
}

/** The matched words are a whole saying in the source: they start one, and end at a pause. */
function standsAlone(m: Match): boolean {
    const t = m.hadith.text;
    const list = words(t);
    const starts = m.from === 0 || /[.؟!«"“\n]/.test(t.slice(list[m.from - 1].end, m.start));
    return starts && (m.to === list.length || /[.،,؟!»"”\n]/.test(t.slice(m.end, list[m.to].start)));
}

/** Text with no quotation marks: one hadith, or several with other text between them. */
function checkPlain(c: Checker): HadithResult[] {
    const whole = checkSpan(c, { start: 0, end: c.text.length });
    // Common words such as "Abu Bakr ibn" are in thousands of chains. Do not look for them.
    if (whole.wording === 'verse' || whole.narratorsOnly) return [whole];
    if (whole.wording === 'same' && words(c.text.slice(whole.end)).length < MIN_SAME) return [whole];
    const pieces = checkPieces(c, 0, c.text.length);
    const same = pieces.filter((r) => r.wording === 'same');
    if (whole.wording === 'same') return same.some((r) => r.start <= whole.start && r.end >= whole.end) ? pieces : [whole];
    const all = atoms(c.text, 0, c.text.length);
    const inside = (a: Atom, list: HadithResult[]) => list.some((r) => a.start >= r.start && a.end <= r.end);
    if (whole.wording !== 'differs') {
        if (pieces.some((r) => r.wording !== 'not_found' && r.wording !== 'too_short')) return pieces;
        // Nothing is found. Show the quotes without their labels, but do not cut one story into its sentences.
        const isName = (w: string) => c.index.isName(w);
        const ownPlace = (r: HadithResult) => all.some((a, i) => a.start === r.start && (a.line || all[i - 1]?.label === 'hadith' || inEnglish(c.text)));
        const light = (list: Word[]) => list.length < MIN_SAME || !!onlyNarrators(list, isName);
        const clean = all.every((a) => a.comment || a.label || inside(a, pieces) || light(words(c.text.slice(a.start, a.end))));
        // "Noble hadith", and then a hadith of two words
        const rest = all.filter((a) => !a.comment && !introduced(c, a, true));
        if (!pieces.length && rest.length === 1 && all.some((a) => a.label === 'hadith')) return [checkSpan(c, { start: rest[0].start, end: rest[0].end })];
        return pieces.length && clean && pieces.every(ownPlace) ? pieces : [whole];
    }

    // The text as a whole is close to one hadith. Keep that, because it shows what
    // was changed. The pieces are better only when every change is before the first
    // or after the last of them, as with a heading.
    const [first, last] = [same[0], same[same.length - 1]];
    const at = (o: { quoteRange?: [number, number] }) => whole.start + o.quoteRange![0];
    const ops = whole.close!.ops;
    const missing = ops.some((o) => o.op === 'missing') && !DOTS.test(c.text);
    const intro = all.filter((a) => introduced(c, a, true));
    const within = (o: { quoteRange?: [number, number] }, list: { start: number; end: number }[]) => list.some((r) => at(o) >= r.start && at(o) < r.end);
    // A list, or an empty line between them: these are two hadiths, if no hadith has both. In one paragraph, two
    // pieces that are right can hide that the words between them are changed or left out.
    const of = (r: HadithResult) => [r.match!, ...r.others].map((m) => m.hadith);
    const apart = same.every((r, i) => !i || (/\n\s*\n|\n[ \t>]*(?:[-*•]|[\d٠-٩]{1,3}[.)-])[ \t]/.test(c.text.slice(same[i - 1].end, r.start)) && !of(r).some((h) => of(same[i - 1]).includes(h))));
    const cut = missing && same.length > 1 && !apart;
    // Numbers and words in Latin letters do not count.
    const fits = ops
        .filter((o) => o.quoteRange && words(whole.quote.slice(...o.quoteRange)).length)
        .every((o) => (o.op === 'same' || apart ? within(o, same) : false) || (first && (at(o) < first.start ? o.op !== 'same' || within(o, intro) : o.op !== 'same' && at(o) >= last.end)));
    // Or when the rest is only headings, greetings and comments.
    return first && (fits || (same.length === 1 && all.every((a) => a.comment || intro.includes(a) || inside(a, same)))) && !cut ? pieces : [whole];
}

/**
 * Quotes of one or two words in marks, when the text has nothing else to check:
 * "The religion is sincerity" (Muslim 55). Each is too short. Together with the
 * text around them they would be one text that no hadith has.
 */
function onlyShort(c: Checker, spans: Span[]): boolean {
    const nothing = (from: number, to: number) => {
        let comment = false;
        return atoms(c.text, from, to).every((a) => {
            // A comment goes on to the next label, list item or introduction: "The meaning of the hadith: sincerity is ..."
            comment = a.label ? false : a.comment || (comment && !a.item && !introduced(c, a));
            return comment || !!a.label || introduced(c, a, true) || words(c.text.slice(a.start, a.end)).length < MIN_SAME;
        });
    };
    // 'Love of the "homeland of faith"': these marks are inside a sentence.
    const alone = (s: Span) => {
        const before = /[^\n:(\[]*$/.exec(c.text.slice(0, s.start))![0];
        const after = /^[^\n(\[.،,-]*/.exec(c.text.slice(s.end))![0];
        return (!words(before).length || introduced(c, { start: s.start - before.length, end: s.start }, true)) && !words(after).length;
    };
    return spans.length > 0 && spans.every(alone) && [...spans, { start: c.text.length }].every((s, i) => nothing(i ? spans[i - 1].end : 0, s.start));
}

/** The text with the sentences in Urdu, Persian or Jawi left empty. Each other character keeps its place. */
const onlyArabic = (text: string): string => text.replace(/[^\n"“”«»‹›﴿﴾۔.!?؟:()[\]]+/g, (t) => (isOtherLanguage(t) ? ' '.repeat(t.length) : t));

/**
 * Check pasted text. `isVerse` says if a text is a Quran verse (the Quran
 * engine gives it). Nothing here changes a source's text or grade. Without
 * `gaps`, a named book that does not have the words is not mentioned.
 */
export function checkHadith(pasted: string, index: HadithIndex, isVerse: (t: string) => boolean, gaps?: Gaps): CheckResult {
    const none = { results: [], uncheckedText: false, quotesFound: 0, quotesChecked: 0 };
    if (pasted.length > MAX_CHARS) return { ...none, message: 'too_long' };
    if (!words(pasted).length) return { ...none, message: 'no_arabic' };
    const text = onlyArabic(pasted);
    if (!words(text).length) return { ...none, message: 'other_language' };

    const c: Checker = { text, index, isVerse };
    const marked = quoted(text).filter((s) => !isPeace(words(text.slice(s.start, s.end))));
    const spans = marked.filter(longEnough(c));
    let results: HadithResult[];
    let found: number;
    if (spans.length) {
        const whole = oneHadith(c, spans);
        ({ results, found } = whole ? { results: [whole], found: 1 } : checkAll(c, spans, MAX_QUOTES));
    } else {
        results = checkPlain(c);
        const short = marked.filter((s) => words(text.slice(s.start, s.end)).length);
        if (results.every((r) => r.wording === 'not_found') && onlyShort(c, short)) results = checkAll(c, short, MAX_QUOTES).results;
        found = results.length;
    }

    // A quote in marks that is too short to check has its own source: "..." (Muslim 55). It does not go to the next quote.
    const skipped = marked.filter((s) => !longEnough(c)(s) && words(text.slice(s.start, s.end)).length > 1 && !results.some((r) => r.start < s.end && s.start < r.end));
    const places = [...results, ...skipped].sort((a, b) => a.start - b.start);
    const books = results.some((r) => r.wording === 'same' && !r.joined) ? namedBooks(text, places) : [];
    const named = results.map((r) => books[places.indexOf(r)]);
    results.forEach((r, i) => {
        if (r.wording !== 'same' || r.joined || !named[i]) return;
        const found = [r.match!, ...r.others].map((m) => m.hadith);
        // A pasted chain belongs to one book. Another book has the saying behind its own chain.
        let quote = r.core ?? r.quote;
        const list = words(quote);
        const from = chainEnd(quote, list, (w) => index.isName(w));
        if (from && list.length - from >= MIN_SAME) {
            quote = quote.slice(list[from].start);
            for (const m of index.same(quote)) if (!found.includes(m.hadith)) found.push(m.hadith);
        }
        // With a chain that we cannot cut off, only what was found is said.
        const check = compareBooks(quote, found, named[i]!, index, hasChain(words(quote)) ? undefined : gaps);
        if (check) r.books = check;
    });

    // Is there a word that no result covers?
    let rest = '';
    let at = 0;
    for (const r of results) {
        rest += text.slice(at, r.start) + '\n';
        at = r.end;
    }
    rest += text.slice(at);
    if (text !== pasted) rest += ' x';
    return {
        results,
        uncheckedText: words(rest).length > 0 || /[\p{L}\p{N}]/u.test(rest.replace(/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/g, '')),
        quotesFound: found,
        quotesChecked: results.length,
    };
}
