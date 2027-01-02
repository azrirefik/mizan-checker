import { MESSAGE_TEXT, NOTE_TEXT, wordingView, type CheckResult, type HadithResult, type Wording } from './check';
import type { Book } from './book';
import type { BookCheck } from './compare';
import { COLLECTION_NAMES, GRADE_TEXT, gradeView, sourceName, type GradeView } from './grade';
import type { Op } from './index';
import type { Collection, Hadith } from './types';

// Turns a check result into plain data for the page. The page only escapes and
// draws it, so every decision about what to show is here, where it is tested.

export type Mark = 'match' | 'spelled' | 'changed' | 'added' | 'missing';
/** A piece of text, with a mark or without */
export interface Seg {
    t: string;
    k?: Mark;
}
export interface Difference {
    k: 'changed' | 'added' | 'missing';
    yours?: string;
    theirs?: string;
}
export interface HadithCard {
    c: Collection;
    n: string;
    source: string;
    /** The full narration, unchanged, with the matched part marked. Left out far down a long list. */
    text?: Seg[];
    attribution?: string;
    grade: GradeView;
    link?: string;
}
export interface ResultView {
    wording: Wording;
    title: string;
    text: string;
    /** Says that only a part was compared, or that the quote is cut or joined. Shown right beside the title. */
    aside?: string;
    /** Must be easy to see: the narrator, or "Allah said", is not in this narration */
    warnings: string[];
    /** The book that the text names. With a title it needs attention, else it is a small line. */
    book?: { title?: string; lines: string[] };
    /** The end of the matched part, marked, and the words of the hadith that come after it */
    goesOn?: { note: string; text: Seg[] };
    /** The words of the source after the match, when the sentence goes on. goesOn is the stronger form. */
    next?: Seg[];
    /** The text is not judged, such as a chain of narrators with no hadith. No colour, whatever the wording is. */
    neutral?: true;
    /** Matched words that the source spells in another way */
    spelling?: { yours: string; source: string }[];
    notes: string[];
    yours: Seg[];
    /** Only for "differs": the same part of the hadith */
    theirs?: Seg[];
    differences: Difference[];
    grade?: GradeView;
    /** Whose grade it is, when the wording differs. Shown before the grade. */
    gradeOf?: string;
    hadith?: HadithCard;
    others: HadithCard[];
    /** Set when the Quran module can check this text */
    verse?: string;
    /** Set when the answer calls it a verse, and it is not one we found */
    markedAsVerse?: string;
}
export interface PageView {
    message?: string;
    /** A question for the AI, when the text has no Arabic */
    ask?: string;
    summary?: string;
    notices: string[];
    results: ResultView[];
}

export const PAGE_TEXT = {
    onlyQuote: 'Only the text shown here was compared. The rest of what you pasted was not checked.',
    outside: 'Text outside these quotes was not checked.',
    limit: (found: number, checked: number) => `Your text has ${found} quotes. Mizan checked the first ${checked}. Paste the others separately.`,
    markedAsVerse: 'The answer marks this as a Quran verse. Check it in the Quran module.',
    otherLanguage: 'This looks like Urdu, Persian or Jawi. They use Arabic letters too, but Mizan compares Arabic text only. Ask the AI this question, then paste its answer here.',
    noArabicHelp: 'Mizan compares the Arabic wording only, not a translation. Ask the AI this question, then paste its answer here.',
    askForArabic: 'Give me the full Arabic text of this hadith, and the name of the book it is from.',
};

/** For words that are in the Quran and in a hadith. Without this, a verse looks like an approved hadith. */
export const IN_QURAN = { title: 'In the Quran', text: 'These words are in the Quran. The hadith below also has them, and the grade is for that hadith.' };

export const BOOK_TEXT = {
    title: 'Check the book',
    number: 'The hadith number was not checked.',
    other: 'It may have this hadith in other words.',
    others: 'They may have this hadith in other words.',
};

/** One plain line for each of the four grade meanings that gradeView gives. */
export const GRADE_MEANING: Record<string, string> = {
    sound: 'Sound (sahih): reliable narrators, an unbroken chain, and no known fault.',
    good: 'Good (hasan): accepted. Its narrators are a little less precise than for a sahih hadith.',
    weak: "Weak (da'if): it does not meet all the conditions to be accepted.",
    fabricated: 'Fabricated (mawdu): this scholar says the Prophet did not say it.',
};

/** A common phrase can be in thousands of hadiths. Only the first ones carry their full text. */
export const MAX_FULL = 200;
const CONTEXT = 60;
const LONG = 420;

const IN_WORD = /[\p{L}\p{M}\u0640\u200C\u200D]/u;
const HAS_WORD = /[\p{L}\p{N}]/u;

/** Widen a range to whole words, so a mark never cuts joined Arabic letters. */
function wholeWords(text: string, start: number, end: number): [number, number] {
    while (start > 0 && IN_WORD.test(text[start - 1])) start--;
    while (end < text.length && IN_WORD.test(text[end])) end++;
    return [start, end];
}

/** text.slice(from, to), cut into marked and unmarked pieces. Nothing is lost or changed. */
export function segments(text: string, from: number, to: number, marks: { start: number; end: number; k: Mark }[]): Seg[] {
    const out: Seg[] = [];
    let at = from;
    for (const m of marks) {
        const [a, b] = wholeWords(text, m.start, m.end);
        const start = Math.max(at, a);
        const end = Math.min(to, b);
        if (end <= start) continue;
        const last = out[out.length - 1];
        const gap = text.slice(at, start);
        // Marked words side by side become one mark.
        if (last?.k === m.k && !HAS_WORD.test(gap)) last.t += gap + text.slice(start, end);
        else {
            if (gap) out.push({ t: gap });
            out.push({ t: text.slice(start, end), k: m.k });
        }
        at = end;
    }
    if (at < to) out.push({ t: text.slice(at, to) });
    return out;
}

/** The nearest space from i on, or before i, so a shortened text ends with a whole word. */
function spaceAfter(t: string, i: number): number {
    const k = t.slice(i).search(/\s/);
    return k < 0 ? t.length : Math.floor(i) + k;
}
const spaceBefore = (t: string, i: number) => t.slice(0, i).search(/\s\S*$/) + 1;

/** One matched part, with the words that are spelled differently marked in their own way. */
function matchMarks(text: string, start: number, end: number, spelled: [number, number][]): { start: number; end: number; k: Mark }[] {
    const out: { start: number; end: number; k: Mark }[] = [];
    let at = start;
    const match = (to: number) => {
        if (HAS_WORD.test(text.slice(at, to))) out.push({ start: at, end: to, k: 'match' });
    };
    for (const [a, b] of spelled) {
        // Up to the last word before it. A mark that ends where a word starts would take that word too.
        match(at + text.slice(at, a).replace(/[^\p{L}\p{M}\p{N}]+$/u, '').length);
        out.push({ start: a, end: b, k: 'spelled' });
        at = b;
    }
    match(end);
    return out;
}

/** The last words of the match and what the hadith says next. */
function nextWords(text: string, start: number, [from, to]: [number, number]): Seg[] {
    const matched = text.slice(start, from).trimEnd();
    const cut = matched.length > CONTEXT ? spaceBefore(matched, matched.length - CONTEXT) : 0;
    return [
        ...(cut ? [{ t: '… ' }] : []),
        { t: matched.slice(cut), k: 'match' },
        { t: text.slice(start + matched.length, to) + (HAS_WORD.test(text.slice(to)) ? ' …' : '') },
    ];
}

/** The pasted quote with the compared part marked. Long text is shortened with "…". */
function yourQuote(text: string, r: Result): Seg[] {
    const out: Seg[] = [];
    const before = text.slice(r.outer.start, r.start);
    const after = text.slice(r.end, r.outer.end);
    if (r.part && before.trim()) {
        const from = before.length > CONTEXT ? spaceBefore(before, before.length - CONTEXT) : 0;
        out.push({ t: (from ? '… ' : '') + before.slice(from) });
    }
    const q = r.quote;
    const marks = (r.wording === 'same' || r.part) && !r.narratorsOnly ? matchMarks(q, 0, q.length, (r.spelling ?? []).map((s) => s.quoteRange)) : [];
    if (q.length <= LONG) out.push(...segments(q, 0, q.length, marks));
    else out.push(...segments(q, 0, spaceAfter(q, 250), marks), { t: ' … ' }, ...segments(q, spaceBefore(q, q.length - 125), q.length, marks));
    if (r.part && after.trim()) {
        const to = after.length > CONTEXT ? spaceAfter(after, CONTEXT) : after.length;
        out.push({ t: after.slice(0, to) + (to < after.length ? ' …' : '') });
    }
    return out;
}

const marksOf = (ops: Op[], range: 'quoteRange' | 'textRange') =>
    ops.flatMap((o) => (o.op === 'same' || !o[range] ? [] : [{ start: o[range]![0], end: o[range]![1], k: o.op as Mark }]));

/** The changes as a list. Words of the same kind, side by side, are one change. */
function differences(quote: string, text: string, ops: Op[]): Difference[] {
    const out: Difference[] = [];
    const cut = (t: string, a: Op, b: Op, range: 'quoteRange' | 'textRange') =>
        a[range] && b[range] ? t.slice(wholeWords(t, ...a[range]!)[0], wholeWords(t, ...b[range]!)[1]) : undefined;
    for (let i = 0; i < ops.length; i++) {
        const { op } = ops[i];
        if (op === 'same') continue;
        let j = i;
        while (ops[j + 1]?.op === op) j++;
        const yours = cut(quote, ops[i], ops[j], 'quoteRange');
        const theirs = cut(text, ops[i], ops[j], 'textRange');
        out.push({ k: op, ...(yours && { yours }), ...(theirs && { theirs }) });
        i = j;
    }
    return out;
}

/** Our numbers that differ from Sunnah.com, from hadith-data/audit.json. They get no link. */
export const NO_LINK = new Set(
    'tirmidhi:1424b tirmidhi:1425b tirmidhi:2535 tirmidhi:3273 nasai:512 nasai:570 ibnmajah:1965 ibnmajah:2064 ibnmajah:2076 ibnmajah:2077 ibnmajah:2435'.split(' ')
);
function linkTo(h: Hadith): string | undefined {
    if (h.c === 'hadeethenc') return `https://hadeethenc.com/ar/browse/hadith/${h.n}`;
    return /^\d+[a-z]*$/.test(h.n) && !NO_LINK.has(`${h.c}:${h.n}`) ? `https://sunnah.com/${h.c}:${h.n}` : undefined;
}

function card(h: Hadith, start: number, end: number, full = true, spelled: [number, number][] = []): HadithCard {
    const link = linkTo(h);
    return {
        c: h.c,
        n: h.n,
        source: sourceName(h),
        ...(full && { text: segments(h.text, 0, h.text.length, matchMarks(h.text, start, end, spelled)) }),
        ...(full && h.attribution && { attribution: h.attribution }),
        grade: gradeView(h),
        ...(link && { link }),
    };
}

const nameList = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
const bookList = (list: Book[]) => nameList(list.map((b) => COLLECTION_NAMES[b]));

/** Most hadiths named as the place where the words are */
const MAX_PLACES = 3;

/** What to say about the books that the text names. It says what was found, and never "wrong". */
function bookView(c: BookCheck, found: Hadith[]): { title?: string; lines: string[] } {
    const { named, has, stated, near, none, unsure, others } = c;
    const notOurs = (also: string, what: string) => `Your text ${also}names ${nameList(others)}. Mizan does not have ${others.length > 1 ? 'them' : 'it'}, so ${what} was not checked.`;
    if (!named.length) return { lines: [notOurs('', 'this')] };
    const start = `Your text names ${bookList(named)}. `;

    if (none.length === named.length && !others.length && !unsure.length) {
        const places = new Map<string, Hadith>();
        for (const h of found) if (h.c !== 'hadeethenc' && !places.has(h.c)) places.set(h.c, h);
        const enc = found.find((h) => h.attribution);
        const where = places.size
            ? ` We found them in ${nameList([...places.values()].slice(0, MAX_PLACES).map(sourceName))}.`
            : enc
              ? ` HadeethEnc has them, and gives this source: ${enc.attribution!.trim()}`
              : '';
        return {
            title: BOOK_TEXT.title,
            lines: [`${start}We did not find these words there.${where}`, `The named book${named.length > 1 ? 's' : ''} may have this hadith in other words.`],
        };
    }
    const all = has.length === named.length;
    const parts: string[] = [];
    if (has.length) parts.push(`These words are in ${!all ? bookList(has) : has.length === 1 ? 'it' : has.length === 2 ? 'both' : 'all of them'}${c.intro ? (named.length > 1 ? '. In Sahih Muslim, they are in the introduction' : ', in the introduction') : ''}.`);
    if (stated.length) parts.push(`HadeethEnc gives ${stated.length < named.length ? bookList(stated) : stated.length > 1 ? 'them' : 'it'} as ${stated.length > 1 ? 'sources' : 'a source'} of this hadith.`);
    const not = [...near, ...none];
    if (not.length) parts.push(`Our ${not.length > 1 ? 'copies' : 'copy'} ${not.length < named.length ? `of ${bookList(not)} ` : ''}${not.length > 1 ? 'do' : 'does'} not have these exact words. ${not.length > 1 ? BOOK_TEXT.others : BOOK_TEXT.other}`);
    return { lines: [start + parts.join(' '), ...(others.length ? [notOurs('also ', 'that')] : []), ...(has.length || stated.length ? [BOOK_TEXT.number] : [])] };
}

const WARNINGS = [NOTE_TEXT.narrator, NOTE_TEXT.god];
/** Notes that are not in the list of small notes. They have a place of their own. The one about spelling is said by the sentence under the title. */
const OWN_PLACE = [NOTE_TEXT.part, NOTE_TEXT.cut, NOTE_TEXT.many, NOTE_TEXT.goesOn, NOTE_TEXT.spelling, ...WARNINGS];

/** Fields that the engine adds. They can be missing. */
type Result = HadithResult & { next?: [number, number]; narratorsOnly?: 'chain' | 'intro' };

function resultView(text: string, r: Result, uncheckedText: boolean, single: boolean): ResultView {
    const found = r.match ?? r.close;
    const words = wordingView(r);
    const aside = [r.joined && NOTE_TEXT[r.joined], r.part ? NOTE_TEXT.part : uncheckedText && (found || (single && r.wording === 'not_found')) && PAGE_TEXT.onlyQuote].filter(Boolean).join(' ');
    const view: ResultView = {
        wording: r.wording,
        title: words.title,
        text: words.text,
        ...(aside && { aside }),
        warnings: words.notes.filter((n) => WARNINGS.includes(n)),
        ...(r.books && r.match && { book: bookView(r.books, [r.match, ...r.others].map((m) => m.hadith)) }),
        ...(r.match && r.goesOn && { goesOn: { note: NOTE_TEXT.goesOn, text: nextWords(r.match.hadith.text, r.match.start, r.goesOn) } }),
        ...(r.match && r.next && !r.goesOn && { next: [{ t: `… ${r.match.hadith.text.slice(...r.next)}${HAS_WORD.test(r.match.hadith.text.slice(r.next[1])) ? ' …' : ''}` }] }),
        ...(r.narratorsOnly && { neutral: true as const }),
        ...(r.spelling?.length && { spelling: r.spelling.map(({ yours, source }) => ({ yours, source })) }),
        notes: words.notes.filter((n) => !OWN_PLACE.includes(n)),
        yours: yourQuote(text, r),
        differences: [],
        ...(r.grade && { grade: { ...r.grade, notes: r.grade.notes.filter((n) => n !== GRADE_TEXT.original) } }),
        ...(r.grade?.notes.includes(GRADE_TEXT.original) && { gradeOf: GRADE_TEXT.original }),
        ...(found && { hadith: card(found.hadith, found.start, found.end, true, r.spelling?.map((s) => s.textRange)) }),
        others: r.others.map((m, i) => card(m.hadith, m.start, m.end, i < MAX_FULL)),
    };
    if (r.wording === 'verse' || r.alsoVerse) view.verse = r.quote;
    // A part of a quote that is cut at "..." stands beside the rest of the same hadith.
    if (r.alsoVerse && r.joined !== 'cut') {
        Object.assign(view, { ...IN_QURAN, wording: 'verse', notes: view.notes.filter((n) => n !== NOTE_TEXT.alsoVerse) });
        if (view.grade) view.grade.colour = 'neutral';
    }
    // When the whole paste is one quote in verse marks, the engine does not say so. Look at the mark itself.
    if (!view.verse && (r.markedAsVerse || /﴿\P{L}*$/u.test(text.slice(0, r.start)))) {
        view.verse = r.quote;
        view.markedAsVerse = PAGE_TEXT.markedAsVerse;
    }
    if (r.close) {
        const { hadith, ops, start, end } = r.close;
        const dots = (s: Seg[], before: string, after: string) => [...(HAS_WORD.test(before) ? [{ t: '… ' }] : []), ...s, ...(HAS_WORD.test(after) ? [{ t: ' …' }] : [])];
        view.yours = dots(segments(r.quote, 0, r.quote.length, marksOf(ops, 'quoteRange')), text.slice(r.outer.start, r.start), text.slice(r.end, r.outer.end));
        view.theirs = dots(segments(hadith.text, start, end, marksOf(ops, 'textRange')), hadith.text.slice(0, start), hadith.text.slice(end));
        view.differences = differences(r.quote, hadith.text, ops);
    }
    return view;
}

const SHORT: Record<Wording, (n: number) => string> = {
    same: () => 'same wording',
    differs: () => 'wording differs',
    not_found: () => 'not found',
    too_short: () => 'too short',
    verse: (n) => (n === 1 ? 'Quran verse' : 'Quran verses'),
};

export function pageView(text: string, res: CheckResult): PageView {
    if (res.message === 'no_arabic') return { message: MESSAGE_TEXT.no_arabic, notices: [PAGE_TEXT.noArabicHelp], ask: PAGE_TEXT.askForArabic, results: [] };
    if (res.message === 'other_language') return { message: MESSAGE_TEXT.other_language, notices: [PAGE_TEXT.otherLanguage], ask: PAGE_TEXT.askForArabic, results: [] };
    if (res.message) return { message: MESSAGE_TEXT[res.message], notices: [], results: [] };
    const results = res.results.map((r) => resultView(text, r, res.uncheckedText, res.results.length === 1));
    const view: PageView = { notices: [], results };
    if (res.quotesFound > res.quotesChecked) view.notices.push(PAGE_TEXT.limit(res.quotesFound, res.quotesChecked));
    if (results.length > 1) {
        if (res.uncheckedText) view.notices.push(PAGE_TEXT.outside);
        const parts = (Object.keys(SHORT) as Wording[]).flatMap((w) => {
            const n = results.filter((r) => r.wording === w && !r.neutral).length;
            return n ? [`${n} ${SHORT[w](n)}`] : [];
        });
        const chains = results.filter((r) => r.neutral).length;
        if (chains) parts.push(`${chains} only a chain of narrators`);
        view.summary = `${results.length} quotes: ${parts.join(', ')}`;
    }
    return view;
}
