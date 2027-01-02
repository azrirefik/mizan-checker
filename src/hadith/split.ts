import { isBookName, isEnd, isGreeting, isHadithLabel, isHeading, isSurah, leadingLabel, startsComment, startsIntro, surahNote } from './frame';
import { words, type Word } from './words';

// An answer without quotation marks can still hold several hadiths, with labels
// and comments between them. This file finds the places where one may end.
// Cutting here proves nothing: each piece is still compared word by word.

export interface Atom {
    start: number;
    end: number;
    /** A new line or a full stop stands before it. Otherwise it is part of the same sentence. */
    hard: boolean;
    /** A new line stands before it */
    line: boolean;
    /** The first one after an opening bracket, the last one before a closing bracket */
    opens: boolean;
    closes: boolean;
    /** First one of a list item */
    item: boolean;
    /** A label, a heading, a source note or the start of a comment */
    comment: boolean;
    /** 'hadith': a label that says that a hadith comes next, "The hadith:". 'other': a greeting or a heading. 'source': the surah of a verse. */
    label?: 'hadith' | 'other' | 'source';
}

/** Most pieces looked at in one text. The rest counts as not checked. */
const MAX_ATOMS = 1000;

const LIST_MARK = /^[ \t>]*(?:[-*•–]|[\d٠-٩]{1,3}[.)-])[ \t]+/;
// A question mark is not here: in a hadith the answer follows it.
const HARD = /\n|<(?:br|\/?(?:p|div|li|h\d))\b[^<>]*>|(?<!\.)[.!](?![.])(?=\s|$|[»"”*)\]])/;
/** A word in Latin letters. It is never a part of the hadith. */
const LATIN = /(?<![\p{L}\p{M}\p{N}_</])\p{Script=Latin}[\p{Script=Latin}\p{M}'’-]*(?![\p{L}\p{N}_])/u;
const SEPARATOR = new RegExp(`${HARD.source}|\\*\\*|__|[:؛;()（）\\[\\]]|${LATIN.source}`, 'gu');

/** Dots that show a cut */
export const DOTS = /…|\.{2,}/;

export function atoms(text: string, from: number, to: number): Atom[] {
    const out: Atom[] = [];
    let hard = true;
    let line = true;
    let item = false;
    let heading = false;
    let opens = false;
    const add = (start: number, end: number, heads: boolean, colon = false) => {
        const piece = text.slice(start, end);
        const list = words(piece);
        if (!list.length) return;
        // "Noble hadith 🌹 ...": a label with no colon after it
        const first = line ? leadingLabel(list) : 0;
        if (first && first < list.length) {
            const rest = start + list[first].start;
            add(start, rest, false, true);
            return add(rest, end, heads, colon);
        }
        let at = 0;
        const label = (colon && isHadithLabel(list)) || (first && first === list.length) ? 'hadith' : isGreeting(list) || isHeading(list) ? 'other' : isSource(start, list) ? 'source' : undefined;
        let comment = heading || heads || !!label || startsComment(list, 0) || (isBookName(list, 0) && list.length < 6);
        for (let i = 1; i <= list.length; i++) {
            // Inside a sentence, a comment or the next introduction can start with no mark before it.
            const next = i < list.length && (startsComment(list, i) || isEnd(list, i));
            if (i < list.length && !next && !(comment && !label && startsIntro(list, i))) continue;
            out.push({ start: start + list[at].start, end: start + list[i - 1].end, hard, line, item, comment, label, opens, closes: false });
            hard = opens = false;
            // "- Surah al-Baqara, verse 255: ...": the verse after its source is the list item
            if (label !== 'source') line = item = false;
            comment = next;
            at = i;
        }
    };
    /** "[al-Baqara: 153]", or "surah al-Baqara" alone */
    const isSource = (start: number, list: Word[]) => {
        const here = list.map((x) => ({ ...x, start: start + x.start, end: start + x.end }));
        return surahNote(text, here, 0) === list.length || isSurah(list);
    };
    const open = (at: number) => {
        const line = text.slice(at, to);
        if (/^[ \t]*#/.test(line)) heading = true;
        const m = LIST_MARK.exec(line);
        if (m) item = true;
        return at + (m?.[0].length ?? 0);
    };
    let at = open(from);
    SEPARATOR.lastIndex = at;
    for (let m = SEPARATOR.exec(text); m && m.index < to && out.length < MAX_ATOMS; m = SEPARATOR.exec(text)) {
        if (m.index < at) continue;
        // "Hadiths about knowledge:" at the end of a line is a label.
        const label = m[0] === ':' && /^[\s*_]*(\n|$)/.test(text.slice(m.index + 1, m.index + 20)) && !words(text.slice(at, m.index)).some((_, i, l) => startsIntro(l, i));
        add(at, m.index, label, m[0] === ':');
        at = m.index + m[0].length;
        if (/[)）]/.test(m[0]) && out.length) out[out.length - 1].closes = true;
        opens = /[(（]/.test(m[0]) || (opens && m[0] !== '\n');
        if (new RegExp(`^(?:${HARD.source})$`).test(m[0]) || /^[.!]$/.test(m[0]) || LATIN.test(m[0])) hard = true;
        if (/^[\n<]/.test(m[0])) line = true;
        if (m[0] === '\n') {
            heading = item = false;
            at = open(at);
        }
    }
    if (out.length < MAX_ATOMS) add(at, to, false);
    return out;
}
