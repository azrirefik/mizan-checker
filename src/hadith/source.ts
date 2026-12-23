import type { Match } from './index';
import { words, type Word } from './words';

// Looks at the source text around and inside a match. It never changes what
// matched. It only finds what a reader must be told.

// ---------- what comes after the quote ----------

const STOP = /[.؛;!?؟\n\r"»”)\]}]/;
const SAID = /^[وف]?(قال|قالت|قالوا|قيل|يقول|حدثنا|اخبرنا)$/;
const NOT = new Set('لا ما لم لن ليس ليست ولا وما فلا'.split(' '));
/** A condition more than this many words after the quote is a new thought. */
const NEAR = 4;
/** Words shown of what comes next */
const SHOW = 8;

/** Is word i a condition or an exception: except, until, as long as not, more than, if? */
function isCondition(text: string, list: Word[], i: number): boolean {
    const { w, start, end } = list[i];
    const raw = text.slice(start, end);
    const next = list[i + 1]?.w ?? '';
    if (w === 'الا') return !/^[^\u0621-\u064A]*أ/.test(raw);
    if (w === 'ما') return next === 'لم' || next === 'دام';
    if (w === 'غير') return /^انه?م?$/.test(next);
    // إذا, not أذى or إذًا
    if (w === 'اذا') return !/أ|\u064B/.test(raw);
    if (w === 'ان') {
        // إنَّ (indeed) starts a new sentence. إنْ (if) is a condition.
        if (!raw.includes('إ') || /\u0651/.test(raw)) return false;
        return /ن\u0652/.test(raw) || /^(لم|شا|كان|كنت|كانت|كانوا|كنتم|استطاع|استطعت)$/.test(next);
    }
    return w === 'حتي' || w === 'مالم' || w === 'مادام' || w === 'فوق' || w === 'سوي';
}

/** The words that follow the quote, when they hold a condition or an exception in the same sentence. */
export function goesOn(m: Match, quote: Word[]): [number, number] | undefined {
    const text = m.hadith.text;
    const list = words(text);
    const stops = (i: number) => i >= list.length || STOP.test(text.slice(list[i - 1].end, list[i].start));
    let found = false;
    for (let i = m.to; i < m.to + NEAR && !found; i++) {
        if (stops(i)) return undefined;
        const { w } = list[i];
        // "He does not commit adultery .. while he is a believer"
        const while_ = i === m.to && (w === 'وهو' || w === 'وهي') && quote.some((x) => NOT.has(x.w));
        if (while_ || isCondition(text, list, i)) found = true;
        // "and ..", "so ..", "he said": a new clause
        else if (/^[وف]/.test(w) || w === 'ثم' || SAID.test(w)) return undefined;
    }
    if (!found) return undefined;
    let to = m.to + 1;
    while (to < m.to + SHOW && !stops(to)) to++;
    return [list[m.to].start, list[to - 1].end];
}

/** The next words of the same sentence, when the source goes on after the quote. */
export function nextWords(m: Match): [number, number] | undefined {
    const text = m.hadith.text;
    const list = words(text);
    let to = m.to;
    while (to < list.length && to < m.to + SHOW && !STOP.test(text.slice(list[to - 1].end, list[to].start)) && !SAID.test(list[to].w)) to++;
    return to > m.to ? [list[m.to].start, list[to - 1].end] : undefined;
}

// ---------- spelling ----------

export interface Spelling {
    yours: string;
    source: string;
    /** Characters of the quote, as [start, end) */
    quoteRange: [number, number];
    /** Characters of match.hadith.text, as [start, end) */
    textRange: [number, number];
}

const MARKS = /[\u0610-\u061A\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u061C\u034F]/g;

/** The letters as written, without vowel marks. */
function letters(raw: string): string {
    return (
        raw
            .normalize('NFKC')
            // Many sources type ya without dots. Its place or its vowel mark shows that it is a ya.
            .replace(/ى(?=[\u0651\u064C-\u0650\u0652]|[\u064B-\u0652\u0640]*[\u0621-\u064A])/g, 'ي')
            .replace(/(\u0650)ى/g, '$1ي')
            .replace(MARKS, '')
            .replace(/ٱ/g, 'ا')
            .replace(/ک/g, 'ك')
            .replace(/[ہھ]/g, 'ه')
            .replace(/ی(?=.)/g, 'ي')
    );
}

/** Same letters, or a hamza left out on alif: أ, إ and آ written as ا. */
function sameLetters(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    const alif = (x: string) => 'اأإآ'.includes(x);
    return [...a].every((x, i) => {
        const y = b[i];
        // The Persian ya at the end of a word stands for both ي and ى.
        return x === y || (alif(x) && alif(y) && (x === 'ا' || y === 'ا')) || ((x === 'ی' || y === 'ی') && 'يىی'.includes(x) && 'يىی'.includes(y));
    });
}

/** The short vowel (fatha, damma or kasra) written on each letter, or ''. */
function vowels(raw: string): string[] {
    const out: string[] = [];
    for (const c of raw.normalize('NFC')) {
        if (/[\u0621-\u063A\u0641-\u064Aٱ]/.test(c)) out.push('');
        else if (/[\u064E-\u0650]/.test(c) && out.length) out[out.length - 1] = c;
    }
    return out;
}

/**
 * Both write a vowel on the same letter, and not the same one: يَرَى (he sees) and
 * يُرَى (it is seen). The last letter is left out. Its vowel changes with the place
 * in the sentence, and people drop it where they stop.
 */
function vowelsConflict(a: string, b: string): boolean {
    const [x, y] = [vowels(a), vowels(b)];
    return x.length === y.length && x.slice(0, -1).some((v, i) => v !== '' && y[i] !== '' && v !== y[i]);
}

/** Matched words that the source spells in another way. words() joins these spellings, and some are other words. */
export function spelling(quote: string, m: Match): Spelling[] {
    const text = m.hadith.text;
    const source = words(text).slice(m.from, m.to);
    return words(quote).flatMap((x, i): Spelling[] => {
        const y = source[i];
        // The first word with an extra "and" has its own note.
        if (!y || (i === 0 && m.lead)) return [];
        const yours = quote.slice(x.start, x.end);
        const theirs = text.slice(y.start, y.end);
        if (sameLetters(letters(yours), letters(theirs)) && !vowelsConflict(yours, theirs)) return [];
        return [{ yours, source: theirs, quoteRange: [x.start, x.end], textRange: [y.start, y.end] }];
    });
}
