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

// Words that are printed in more than one way. Each rule leads to one form that no other word has: with one و in رءوس,
// "they narrate" (يروون) would be "they see" (يرون).
const LEAD = '^[\u0648\u0641]?(?:[\u0628\u0643\u0644]?(?:\u0627\u0644)?|\u0644\u0644)';
const SPELLINGS: [RegExp, string][] = [
    // مسئول, مسؤول; رءوس, رؤوس; اقرءوا, اقرؤوا
    [/[ؤئء](?=و)/g, 'و'],
    // The same words typed without the hamza: جاوا, شاوا, روسهم
    [/^[وف]?[جش]ا(?=وا$)|^[وف]?[بل]?(?:ال)?ر(?=وس(?:$|ه|ك|نا))/, '$&و'],
    // اقرأوا, a common mistake for اقرؤوا. Not رأوا, which is right.
    [/(?<=قر|بد|وض|خط|لج)أ(?=وا$)/, 'و'],
    // مئة, مائة; ثلاثمئة, ثلاثمائة
    [new RegExp(`(?<=${LEAD}(?:ثلاث|[أا]ربع|خمس|ست|سبع|ثمان|تسع)?م)ئ(?=[ةه]$|ت(?:ا|[يى])ن?$)`), 'ائ'],
    [/^(?:[وف]|ال)?م(?=ي[ةه]$)/, '$&ا'],
    // السموات, السماوات
    [/سموات/, 'سماوات'],
    // داوود, داود; طاووس, طاوس
    [/(?<=^.{0,3}[دط]او)و(?=[دس]$)/, ''],
    // A common mistake for امرئ
    [/^([وفلب]?ل?[اإ]مر)ء$/, '$1ئ'],
];
const VARIES = /[ؤئء]و|[أا]وا$|روس|مئ|مي[ةه]$|سموات|اوو|مرء$/;
const letters = (raw: string): string => {
    let w = '';
    for (const c of raw) w += FOLD[c] ?? c;
    return w;
};
/** The match form of each word seen so far. The same words come back thousands of times. */
const known = new Map<string, string>();
const MAX_KNOWN = 200_000;
const fold = (raw: string): string => {
    let w = known.get(raw);
    if (w === undefined) {
        w = letters(VARIES.test(raw) ? SPELLINGS.reduce((t, [from, to]) => t.replace(from, to), raw) : raw);
        if (known.size < MAX_KNOWN) known.set(raw, w);
    }
    return w;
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
        const folded = fold(w);
        if (folded) out.push({ w: folded, start, end });
        w = '';
        start = -1;
    };
    let i = 0;
    for (const ch of text) {
        const next = i + ch.length;
        // NFKC opens ligatures such as ﷲ and ﷺ into plain letters. It leaves basic Latin and Arabic characters as they are.
        const code = ch.charCodeAt(0);
        for (const c of code < 0x80 || (code >= 0x600 && code < 0x675) ? ch : ch.normalize('NFKC')) {
            if (SKIP.test(c)) {
                if (start !== -1) end = next;
                continue;
            }
            if (!(c in FOLD) && !LETTER.test(c)) {
                flush();
                continue;
            }
            if (start === -1) start = i;
            w += c;
            end = next;
        }
        i = next;
    }
    flush();
    return dropPraise(out);
}
