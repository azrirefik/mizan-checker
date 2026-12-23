/** One word of a text: its match form, and where it sits in the original. */
export interface Word {
    w: string;
    start: number;
    end: number;
}

// Marks that sit inside a word and never split it: harakat, Quranic marks,
// tatweel, zero-width and direction characters.
const SKIP = /[\u0610-\u061A\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u061C\u034F]/;
const LETTER = /[\u0621-\u063A\u0641-\u064A]/;
const FOLD: Record<string, string> = {
    'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ی': 'ي', 'ئ': 'ي', 'ؤ': 'و', 'ة': 'ه', 'ک': 'ك', 'ہ': 'ه', 'ھ': 'ه', 'ء': '',
};

// Praise that answers add, shorten or drop. It is ignored on both sides.
const PRAISE = [
    'صلي الله عليه وعلي اله وسلم',
    'صلي الله عليه واله وسلم',
    'صلي الله عليه وسلم',
    'رضي الله عنهما',
    'رضي الله عنهم',
    'رضي الله عنهن',
    'رضي الله عنها',
    'رضي الله عنه',
    'جل جلاله',
    'عز وجل',
].map((p) => p.split(' '));

function dropPraise(list: Word[]): Word[] {
    const out: Word[] = [];
    for (let i = 0; i < list.length; ) {
        const hit = PRAISE.find((p) => p.every((w, k) => list[i + k]?.w === w));
        if (hit) i += hit.length;
        else out.push(list[i++]);
    }
    return out;
}

/**
 * Split Arabic text into words for matching. Vowel marks and spelling variants
 * are joined, so two texts match only when they have the same words.
 * `start` and `end` point into the text as given, so the original can be shown.
 */
export function words(text: string): Word[] {
    const out: Word[] = [];
    let w = '';
    let start = -1;
    let end = 0;
    const flush = () => {
        if (w) out.push({ w, start, end });
        w = '';
        start = -1;
    };
    let i = 0;
    for (const ch of text) {
        const next = i + ch.length;
        // NFKC opens ligatures such as ﷲ and ﷺ into plain letters.
        for (const c of ch.normalize('NFKC')) {
            if (SKIP.test(c)) {
                if (start !== -1) end = next;
                continue;
            }
            const folded = FOLD[c] ?? (LETTER.test(c) ? c : null);
            if (folded === null) {
                flush();
                continue;
            }
            if (start === -1) start = i;
            w += folded;
            end = next;
        }
        i = next;
    }
    flush();
    return dropPraise(out);
}
