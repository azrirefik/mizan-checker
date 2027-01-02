import type {
    AnswerCheck,
    AnswerQuote,
    QuranVerse,
    QuranSurah,
    ValidationResult,
    DetectionResult,
    ValidatorOptions,
    MatchType,
    FabricationAnalysis,
    WordAnalysis,
    VerseSegment,
} from './types';
import {
    normalizeArabic,
    containsArabic,
    extractArabicSegments, cleanQuranInput } from './normalizer';

/**
 * Aggressive normalization for fabrication checking using stripHamza option.
 * This handles LLM output vs Uthmani differences by stripping hamza carriers
 * and normalizing alef maqsura.
 */
function normalizeFabrication(text: string): string {
    return normalizeArabic(text, { stripHamza: true });
}

/**
 * Normalization for verse lookup. Strips diacritics and normalizes alef
 * variants but does NOT strip hamza (which would destroy alef wasla ٱ).
 */
function verseLookupKey(text: string): string {
    let s = text.normalize('NFKC');
    s = s.replace(/[\u200c\u200d\u200e\u200f\u061c]/g, '');
    s = s.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
    s = s.replace(/[أإآٱ]/g, 'ا');
    s = s.replace(/ءا/g, 'ا');
    s = s.replace(/ى/g, 'ي');
    s = s.replace(/ة/g, 'ه');
    s = s.replace(/ؤ/g, 'و');
    s = s.replace(/ئ/g, 'ي');
    s = s.replace(/[\u0640\u06E5\u06E6]/g, '');
    s = s.replace(/\s+/g, ' ').trim();
    // The vocative before أيها/أيتها is one word in Uthmani script and two in
    // modern spelling. Join it everywhere so both spellings produce one key.
    s = s.replace(/(^| )يا (ايها|ايتها)(?= |$)/g, '$1يا$2');
    s = s.replace(/(^| )ياايها(?= |$)/g, '$1يايها').replace(/(^| )ياايتها(?= |$)/g, '$1يايتها');
    return s;
}

/**
 * Structural normalization for isExact comparison. Handles Unicode encoding
 * variants (alef wasla U+0671 vs U+0627+U+0670) but keeps diacritics.
 */
/**
 * Does `key` appear in `verseKey` as whole words? Also tries the same text
 * with spaces removed (some words are joined in one spelling and split in
 * another), but only when the match starts and ends on a word boundary of the
 * verse, so a fragment cut from the middle of a word never counts.
 */
function wholeWordMatch(verseKey: string, key: string, keyNoSpace: string): boolean {
    if ((' ' + verseKey + ' ').includes(' ' + key + ' ')) return true;
    const words = verseKey.split(' ');
    const starts = new Set<number>();
    const ends = new Set<number>();
    let offset = 0;
    for (const w of words) {
        starts.add(offset);
        offset += w.length;
        ends.add(offset);
    }
    const verseNoSpace = words.join('');
    let idx = verseNoSpace.indexOf(keyNoSpace);
    while (idx !== -1) {
        if (starts.has(idx) && ends.has(idx + keyNoSpace.length)) return true;
        idx = verseNoSpace.indexOf(keyNoSpace, idx + 1);
    }
    return false;
}

/** "112:1-4" for consecutive verses in one surah, else "first-last" like "1:7-2:1". */
/** Drop Basmala segments (1:1) that sit directly before the first ayah of another surah. */
function withoutLeadingBasmalas(segments: VerseSegment[]): VerseSegment[] {
    return segments.filter((seg, i) => {
        const next = segments[i + 1];
        return !(seg.surah === 1 && seg.ayah === 1 && next !== undefined && next.ayah === 1 && next.surah !== 1);
    });
}

function verseRange(allSegments: VerseSegment[]): string {
    const segments = withoutLeadingBasmalas(allSegments);
    const first = segments[0];
    const last = segments[segments.length - 1];
    if (first.surah === last.surah) {
        return first.ayah === last.ayah ? first.reference : `${first.surah}:${first.ayah}-${last.ayah}`;
    }
    return `${first.reference}-${last.reference}`;
}

function exactKey(text: string): string {
    let s = text.normalize('NFKD');
    s = s.replace(/[\u200c\u200d\u200e\u200f\u061c]/g, '');
    s = s.replace(/\u0671/g, '\u0627');
    s = s.replace(/\u0670/g, '');
    s = s.replace(/[\u0640\u06E5\u06E6]/g, '');
    s = s.replace(/\s+/g, ' ').trim();
    return s;
}

const ARABIC_LETTER = /[\u0621-\u064A\u066E-\u06D3\u06D5\u06FA-\u06FC\u0750-\u077F\u08A0-\u08FF\uFB50-\uFD3D\uFD40-\uFDFF\uFE70-\uFEFC]/;
const ARABIC_BLOCK = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const OTHER_LETTER = /\p{L}/u;
const DIGITS = '0-9\u0660-\u0669\u06F0-\u06F9';
const REFERENCE = new RegExp(
    `(?<![${DIGITS}])([${DIGITS}]{1,3})\\s*[:：]\\s*([${DIGITS}]{1,3})(?:\\s*[-–]\\s*([${DIGITS}]{1,3}))?(?![${DIGITS}])`,
    'g'
);
const toAscii = (s: string) =>
    s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

// Hadith sources. "(Sahih al-Bukhari 1:1)" is the number of a hadith, not of a verse.
// They are compared with the text before the number, in lower case and without marks.
// Muslim and Ahmad are also ordinary words, and Ahmad is a name in 61:6, so they need a sign that a book is meant.
// docs/index.html, src/validator.ts and api/main.py have the same list.
const ARABIC = '\u0621-\u064A';
const QUOTE_MARK = "['\u2018\u2019`\u02BB-\u02BF\u00B4]?";
const BOOK_LATIN =
    '(?<![a-z])(?:al|an|at)?(?:b(?:u|ou|o)(?:kh|k|ch)aa?r(?:ii?|ee|y)|t[iue]rm[ie](?:dh|dz|th|d|z)(?:ii?|ee|y)|nasaa?' + QUOTE_MARK +
    '(?:ii?|ee|y)|(?:abu|abi|aboo|abou)[\\s-]+da' + QUOTE_MARK + 'a?w?(?:uu?|oo|ou)?d|ibn[iu]?[\\s-]+(?:maa?j[ae]h?|h?ibbaa?n)|ba[iy]haq(?:ii?|ee|y)' +
    '|tabaraa?ni|daa?rimi|muttafaq(?:un?)?\\s+' + QUOTE_MARK + 'ala[iy]h[ia]?|muwatt?aa?' + QUOTE_MARK +
    "(?:\\s+(?:imam\\s+)?malik)?|riyadh?[a-z\\s'-]{0,6}sal[a-z]{3,8})(?![a-z])";
const BOOK_ARABIC =
    `(?<![${ARABIC}])[وفبل]{0,2}(?:ال|ل)?(?:بخار[يى]|ترم[ذز][يى]|نسا[يى]{1,2}|بيهق[يى]|طبران[يى]|دارم[يى]` +
    `|موطا(?:\\s+(?:الامام\\s+)?مالك)?|اب[ويا]\\s+داوو?د|ابن\\s+(?:ماج[هة]|حبان)|رياض\\s+الصالحين|متفق\\s+عليه)(?![${ARABIC}])`;
// What may stand between the name and the number: signs, "Book 1", "no.", "كتاب الايمان", "حديث رقم".
// Not "no. 5010, 2:255": the hadith has its number, so the pair is something else.
const PART =
    '(?:[\\s(\\[{,\u060C:*_"\u201C\u201D\'\u2018\u2019\u00AB\u00BB/#\u2013\u2014-]' +
    "|(?<![a-z])(?:(?:book of|kitab) (?!allah|god)[a-z]+(?:'[a-z]+)?(?:[ -](?!sura|quran|qur'an|verse|aya|allah|god|baqara|on |for |about |qs )[a-z]+(?:'[a-z]+)?){0,3}" +
    `|(?:book|bk|vol|volume|kitab|jilid|chapter)(?![a-z])\\.?(?:[\\s:(#]*[${DIGITS}]{1,5}(?![${DIGITS}:]))?` +
    '|(?:no|nos|num|number|nombor|nomor|hadith|hadeeth|hadis|hadits)(?![a-z])\\.?)' +
    `|(?<![${ARABIC}])(?:كتاب(?:\\s+(?!سور[هة]|(?:ال)?اي[هة]|(?:ال)?قران|الله|[ولبف]{0,2}(?:قال|قول|يقول|تعال[يى]))[${ARABIC}]+){1,4}` +
    `|(?:رقم|برقم|(?:ال)?حديث|(?:ال)?جز\u0621|باب|(?:ال)?صفح[هة]|(?:ف[يى]\\s+)?(?:(?:ال)?صحيح|صحيحه|سننه|مسنده)|ج|ص)(?![${ARABIC}])))`;
// "Bukhari and Muslim", "Bukhari 1:1, Muslim"
const LIST_LATIN = `${BOOK_LATIN}(?:${PART}{0,12}[${DIGITS}][${DIGITS}:,;\u060C\u061B\\s\u2013-]{0,30})?\\)?\\s*[,;/&]?\\s*(?:(?:and|dan|or)\\s+)?`;
const LIST_ARABIC = `${BOOK_ARABIC}(?:${PART}{0,12}[${DIGITS}][${DIGITS}:,;\u060C\u061B\\s\u2013-]{0,30})?\\)?\\s*[,\u060C;\u061B/]?\\s*(?:وايضا\\s+|و\\s*)?`;
const LEAD_LATIN =
    '(?<![a-z])(?:(?:source|reference|ref|sumber)\\**\\s*:\\**\\s*|(?:sahih|saheeh|shahih|shohih|sohih|sunan|musnad(?: of)?|imam|riwayat|h\\.?\\s?r\\.?|oleh' +
    '|hadith|hadeeth|hadis|hadits|(?:reported|narrated|recorded|collected|related|transmitted) by)\\s+)';
const LEAD_ARABIC =
    `(?<![${ARABIC}])(?:(?:(?:ال)?مصدر|(?:ال)?مرجع|الحديث|الاستشهاد)\\**\\s*:\\**\\s*|و?(?:صحيح[يى]?|سنن|مسند|الامام|رو[اي]ه|رو[يى]|اخرجه|(?:ال)?حديث)\\s+)`;
const OPENING = '^\\s*(?:[-\u2013\u2014*\u2022]\\s+)?|["\u201D\u00BB]\\s*[-\u2013\u2014]\\s*|[(\\[{]\\s*';
const MUSLIM =
    `(?:${OPENING}|${LEAD_LATIN}|${LIST_LATIN}|(?<![a-z])in\\s+)muslim(?![a-z])` +
    `|(?:${OPENING}|${LEAD_ARABIC}|${LIST_ARABIC}|(?<![${ARABIC}])و?(?:عند|ف[يى])\\s+)(?:ال)?مسلم(?![${ARABIC}])`;
const AHMAD =
    `(?:${LEAD_LATIN}|${LIST_LATIN})ahm[ae]d(?:\\s+(?:ibn|bin)\\s+hanbal)?(?![a-z])` +
    `|(?:${LEAD_ARABIC}|${LIST_ARABIC})احمد(?:\\s+بن\\s+حنبل)?(?![${ARABIC}])`;
const HADITH_BOOK_BEFORE = new RegExp(`(?:${BOOK_LATIN}|${BOOK_ARABIC}|${MUSLIM}|${AHMAD})${PART}*$`);
// End of hadith sources.

/** Does a hadith source stand right before this position, on the same line? */
function followsHadithBook(text: string, index: number): boolean {
    const line = text.slice(Math.max(0, index - 90), index).split('\n').pop()!;
    return HADITH_BOOK_BEFORE.test(line.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '').toLowerCase());
}

interface FoundReference {
    raw: string;
    index: number;
    end: number;
    /** The number of a hadith, such as Bukhari 1:1, and not a surah and ayah */
    hadith: boolean;
}

/** surah:ayah references in the text, with their positions. */
function findReferences(text: string): FoundReference[] {
    const out: FoundReference[] = [];
    for (const m of text.matchAll(REFERENCE)) {
        const [s, a, b] = [m[1], m[2], m[3]].map((x) => (x ? String(Number(toAscii(x))) : x));
        out.push({ raw: b ? `${s}:${a}-${b}` : `${s}:${a}`, index: m.index!, end: m.index! + m[0].length, hadith: followsHadithBook(text, m.index!) });
    }
    return out;
}

/** Blessings after a name. Their words are not in the Quran in this order, and they are not a quote. */
const BLESSINGS = new Set(
    [
        'صلى الله عليه وسلم',
        'صلى الله عليه وآله وسلم',
        'صلى الله عليه وعلى آله وسلم',
        'عليه الصلاة والسلام',
        'عليه السلام',
        'عليها السلام',
        'عليهم السلام',
        'رضي الله عنه',
        'رضي الله عنها',
        'رضي الله عنهما',
        'عز وجل',
        'جل جلاله',
        'جل وعلا',
    ].map(verseLookupKey)
);
const AFTER_BLESSING = /[()[\]:"\u201C\u201D\u00AB\u00BB\uFD3E\uFD3F]/;
const AFTER_NAME = /\p{L}[\p{M}\p{Cf}\s(\[*_]*$/u;
const BEFORE_NUMBER = new RegExp(`^[^\\p{L}\\p{N}]{0,8}[${DIGITS}]{1,3}\\s*:\\s*[${DIGITS}]`, 'u');

/**
 * Is this part a blessing after a name?
 * "Umar (X) said" has a blessing. 'Allah says: "X" (98:8)' has a quote, and it is wrong, so it must be checked.
 */
function isBlessing(text: string, start: number, end: number): boolean {
    const part = text.slice(start, end);
    if (!BLESSINGS.has(verseLookupKey(cleanQuranInput(part)))) return false;
    return /^[\uFDFA\uFDFB]/.test(part) || (AFTER_NAME.test(text.slice(Math.max(0, start - 20), start)) && !BEFORE_NUMBER.test(text.slice(end, end + 20)));
}

// Arabic sentences around a quote. In a reply that is written in Arabic, the words of the AI and the verse are in
// one alphabet, so the quote is found by its marks, or by "Allah said:" before it.
// docs/index.html, src/validator.ts and api/main.py have the same rules. test-data/arabic-replies.json has the cases.
type Range = { start: number; end: number };
const MARKED = [
    /["\u201C-\u201E]([^"\u201C-\u201E\n]*)["\u201C\u201D]/g,
    /\u201C([^\u201C\u201D]*)\u201D/g,
    /\u00AB([^\u00AB\u00BB]*)\u00BB/g,
    /\{([^{}]*)\}/g,
];
// Ornate brackets with ayah numbers in them, and the same brackets typed the other way around
const ORNATE = new RegExp(`\uFD3F((?:[^\uFD3E\uFD3F]|\uFD3F[\\s${DIGITS}]*\uFD3E)*)\uFD3E`, 'g');
const ORNATE_TURNED = new RegExp(`\uFD3E((?:[^\uFD3E\uFD3F]|\uFD3E[\\s${DIGITS}]*\uFD3F)*)\uFD3F`, 'g');
// Signs that are only marks around a quote right after "Allah said:", and the text up to the closing one
const AFTER_COLON: Record<string, RegExp> = { '(': /^(?:[^()]|\([^()]*\))*/, '*': /^[^*]*/, "'": /^[^']*/, '\u2018': /^[^\u2019]*/ };
const MARK = '"\u201C-\u201E\u00AB\u00BB{}';
const SPEAKER = '(?:الله|تعال[ىي]|سبحانه|ربنا|ايضا|رسول|النبي|الرسول|نبينا|تبارك|عز وجل|جل وعلا|جل جلاله)';
const AFTER_SPEAKER =
    `(?:${SPEAKER}|وتعال[ىي]|شانه|في|كتابه|القران|الكريم|العزيز|محكم|تنزيله|التنزيل|سور[ةه]\\s+[${ARABIC}]+(?:\\s+عمران)?|(?:ال)?اي[ةه]` +
    '|الحديث|الشريف|القدسي|محمد|صل[ىي] الله عليه وسلم|عليه الصلا[ةه] والسلام|[\uFDFA\uFDFB])';
// "Allah said:". The colon is needed when there are no quotation marks, because verses have these words too (5:119).
const LEAD_IN = new RegExp(
    `(?<![${ARABIC}])[وف]?(?:[بكل]?قوله|قال|يقول|قول)\\s+${SPEAKER}(?:[\\s،,()]+${AFTER_SPEAKER})*` +
        `[\\s()\\[\\]]*(?:[${DIGITS}]{1,3}\\s*:\\s*[${DIGITS}]{1,3}(?:\\s*[-\u2013]\\s*[${DIGITS}]{1,3})?[\\s()\\[\\]]*)?(?:[:：]|(?=[${MARK}\uFD3E\uFD3F]))`,
    'g'
);
// "[الشرح: 6]" after a quote: one or two words, and a number
const SURAH_NAME = new RegExp(
    `^[^\\p{L}\\p{N}\\n]{0,6}(?:سور[ةه]\\s+)?[${ARABIC}]+(?:\\s+[${ARABIC}]+)?[\\s،,:-]*(?:(?:ال)?(?:اي[ةه]|ايات)\\s*(?:رقم\\s*)?)?[\\s،,:(\\[]*(?=[${DIGITS}])`,
    'u'
);

/**
 * The Arabic sentences that are not a part of a quote, and the ones of them that a reader must know about.
 * Without marks and without "Allah said:" nothing is left out: all the Arabic text is a quote.
 * A real verse, and text right before its own surah:ayah, are never left out.
 */
function findProse(text: string, isReal: (part: string) => boolean): { hidden: Range[]; unchecked: string[] } {
    const nothing = { hidden: [], unchecked: [] };
    const refs = findReferences(text);
    // The text without vowel marks and with one alif, the kind of each character, and its place in the text.
    // Kinds: A Arabic letter, L other letter, R reference, n new line, . end of a sentence, 0 number
    let bare = '';
    let kinds = '';
    const at: number[] = [];
    for (let i = 0, r = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '\u0640' || /[\p{M}\p{Cf}]/u.test(ch)) continue;
        while (r < refs.length && refs[r].end <= i) r++;
        bare += /[\u0622\u0623\u0625\u0671]/.test(ch) ? '\u0627' : ch;
        at.push(i);
        if (r < refs.length && refs[r].index <= i) kinds += 'R';
        else if (ARABIC_LETTER.test(ch)) kinds += 'A';
        else if (!ARABIC_BLOCK.test(ch) && OTHER_LETTER.test(ch)) kinds += 'L';
        else if (ch === '\n') kinds += 'n';
        else if (/[!?\u061F]/.test(ch) || (ch === '.' && !/[.\p{N}]/u.test(text[i - 1] ?? '') && text[i + 1] !== '.')) kinds += '.';
        else kinds += /\p{N}/u.test(ch) ? '0' : ' ';
    }
    const count = (kind: string) => kinds.split(kind).length - 1;
    const words = (a: Range) => bare.slice(a.start, a.end).split(/\s+/).filter((w) => ARABIC_LETTER.test(w)).length;
    const trim = (start: number, end: number): Range => {
        while (start < end && kinds[start] !== 'A') start++;
        while (end > start && kinds[end - 1] !== 'A') end--;
        return { start, end };
    };
    const source = (a: Range) => {
        let end = at[a.end - 1] + 1;
        while (end < text.length && /\p{M}/u.test(text[end])) end++;
        return text.slice(at[a.start], end);
    };

    // Quotes: text in marks, and text after "Allah said:"
    let quotes: Range[] = [];
    const leadIns: Range[] = [];
    const ledMarks = new Set<number>();
    for (const m of bare.matchAll(LEAD_IN)) {
        const after = m.index! + m[0].length;
        const start = kinds.indexOf('A', after);
        if (start === -1 || kinds.slice(after, start).includes('L')) continue;
        leadIns.push({ start: m.index!, end: after });
        if (new RegExp(`[${MARK}\uFD3E\uFD3F]`).test(bare.slice(after, start))) {
            ledMarks.add(start);
            continue;
        }
        const closing = AFTER_COLON[bare.slice(after, start).trim().slice(-1)];
        const inside = closing ? bare.slice(start).match(closing)![0].length : bare.length;
        const closed = start + inside < bare.length;
        const length = kinds.slice(start).search(closed ? /[LR]/ : /[LR.]|n\s*n/);
        const mark = bare.slice(start).search(new RegExp(`[${MARK}]`));
        quotes.push(trim(start, Math.min(bare.length, start + inside, ...[length, mark].filter((n) => n !== -1).map((n) => start + n))));
    }
    const ornate: Range[] = [];
    const first = bare.match(/[\uFD3E\uFD3F]/)?.[0];
    for (const pattern of [...MARKED, first === '\uFD3E' ? ORNATE_TURNED : ORNATE]) {
        for (const m of bare.matchAll(pattern)) {
            const q = trim(m.index! + 1, m.index! + m[0].length - 1);
            if (q.start === q.end || kinds.slice(q.start, q.end).includes('L')) continue;
            // One word in marks is a term, and not a verse, when nothing says that it is a verse.
            if (words(q) < 2 && !ledMarks.has(q.start) && !/^[^ALR]*R/.test(kinds.slice(q.end))) continue;
            quotes.push(q);
            if (/[\uFD3E\uFD3F]/.test(m[0][0])) ornate.push(q);
        }
    }
    // Marks inside marks: the outer ones count. But marks around a whole reply, with a clear quote in it, are not marks around a verse.
    const inside = (b: Range, a: Range) => b.start >= a.start && b.end <= a.end && b.end - b.start < a.end - a.start;
    const clear = (a: Range) => ornate.includes(a) || (ledMarks.has(a.start) && !quotes.some((b) => b.start === a.start && b.end > a.end));
    const wraps = (a: Range) => quotes.some((b) => inside(b, a) && (clear(b) || leadIns.some((l) => l.start === a.start)));
    const wrappers = quotes.filter(wraps);
    quotes = quotes.filter((a) => !wrappers.includes(a) && !quotes.some((b) => inside(a, b) && !wrappers.includes(b)));
    if (quotes.length === 0) return nothing;
    quotes.sort((a, b) => a.start - b.start);

    // What each character belongs to: a quote, "Allah said:", the name of a surah, or nothing yet
    const taken = new Array<string>(bare.length).fill('');
    const take = (a: Range, by: string) => taken.fill(by, a.start, a.end);
    for (const a of leadIns) take(a, 'lead-in');
    for (const q of quotes) {
        const name = bare.slice(q.end).match(SURAH_NAME);
        if (name && !/[LR]/.test(kinds.slice(q.end, q.end + name[0].length))) take({ start: q.end, end: q.end + name[0].length }, 'name');
    }
    for (const q of quotes) take(q, 'quote');
    // Text that is real from start to end stays one quote, also when it has marks or "Allah said:" in it.
    for (const m of kinds.matchAll(/[^LR]+/g)) {
        const a = trim(m.index!, m.index! + m[0].length);
        if (words(a) > 1 && isReal(source(a))) take(a, 'quote');
    }
    const pieces: Range[] = [];
    for (let i = 0, start = -1; i <= bare.length; i++) {
        const open = i < bare.length && !taken[i] && !/[LRn]/.test(kinds[i]);
        if (open && start === -1) start = i;
        if (open || start === -1) continue;
        const a = trim(start, i);
        if (a.end > a.start) pieces.push(a);
        start = -1;
    }

    // In a reply in another language, only the sentence on the line of the quote is left out.
    const line = (a: Range, stop: RegExp): Range => {
        let { start, end } = a;
        while (start > 0 && !stop.test(kinds[start - 1])) start--;
        while (end < kinds.length && !stop.test(kinds[end])) end++;
        return { start, end };
    };
    const nextTo = (a: Range, stop: RegExp) => {
        const l = line(a, stop);
        return quotes.some((q) => q.start >= l.start && q.end <= l.end);
    };
    const inArabic =
        count('L') * 10 < count('A') && (leadIns.length > 0 || ornate.length > 0 || pieces.some((a) => words(a) > 2 && nextTo(a, /[Ln]/)));
    const hasOwnReference = (q: Range) => {
        let i = q.end;
        while (i < kinds.length && (taken[i] === 'name' || !/[ALR]/.test(kinds[i]))) i++;
        return kinds[i] === 'R';
    };
    // "- " or "1. " and then only this text
    const inList = (a: Range) => {
        const { start } = line(a, /n/);
        return !/[AL]/.test(kinds.slice(start, a.start)) && new RegExp(`^\\s*(?:[-*\u2022\u2013]|[${DIGITS}]{1,3}\\s*[.)-])`).test(bare.slice(start, a.start));
    };
    const isQuote = (a: Range) => {
        if (!inArabic && !nextTo(a, /[Ln]/)) return true;
        if (inList(a) && quotes.some(inList)) return true;
        if (words(a) > 1 && isReal(source(a))) return true;
        const gap = kinds.slice(a.end).match(/^[^ALR]*(R+)/);
        if (!gap) return false;
        // The reference belongs to this text, or to the quote in the same sentence after it: "In 94:6 Allah says: ...". The name of a hadith book is not a quote.
        const end = a.end + gap[0].length;
        if (refs.some((r) => r.hadith && r.index === at[end - gap[1].length])) return false;
        const next = quotes.find((q) => q.start >= end);
        return !next || hasOwnReference(next) || /[Rn.]/.test(kinds.slice(end, next.start).replace(/[ n]+$/, ''));
    };
    const prose = pieces.filter((a) => !isQuote(a));
    const place = (a: Range) => ({ start: at[a.start], end: at[a.end - 1] + 1 });
    const names = [...kinds.matchAll(/A+/g)].map((m) => ({ start: m.index!, end: m.index! + m[0].length })).filter((a) => taken[a.start] === 'name');
    return {
        hidden: [...leadIns.filter((a) => taken[a.start] === 'lead-in'), ...names, ...prose].map(place),
        unchecked: prose.filter((a) => words(a) > 2).map(source),
    };
}

/**
 * Spans of Arabic text that read as separate quotes. A span ends where a
 * letter from another script, a surah:ayah reference or a hidden part appears. Spans of a
 * single word are dropped when the answer has longer quotes, since a lone
 * Arabic word in English prose is a term, not a quotation.
 */
function findQuoteSpans(text: string, hidden: Range[]): Array<{ start: number; end: number }> {
    const breaks = new Array<boolean>(text.length).fill(false);
    for (const h of hidden) breaks.fill(true, h.start, h.end);
    for (const r of findReferences(text)) for (let i = r.index; i < r.end; i++) breaks[i] = true;
    const spans: Array<{ start: number; end: number }> = [];
    let start = -1;
    let end = -1;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const isBreak = breaks[i] || (!ARABIC_BLOCK.test(ch) && OTHER_LETTER.test(ch));
        if (isBreak) {
            if (start !== -1) spans.push({ start, end });
            start = -1;
            continue;
        }
        if (ARABIC_LETTER.test(ch) || (start !== -1 && ARABIC_BLOCK.test(ch) && /\p{M}/u.test(ch))) {
            if (start === -1) start = i;
            end = i + 1;
        }
    }
    if (start !== -1) spans.push({ start, end });
    // Include combining marks (harakat) right after the last letter.
    for (const s of spans) while (s.end < text.length && /\p{M}/u.test(text[s.end])) s.end++;
    const clean = (s: { start: number; end: number }) => cleanQuranInput(text.slice(s.start, s.end));
    // "The Prophet ﷺ: " before a quote is not a part of the quote.
    for (const s of spans) {
        const chunk = text.slice(s.start, s.end);
        const cut = /^[\uFDFA\uFDFB]/.test(chunk) ? 1 : chunk.search(AFTER_BLESSING);
        if (cut < 1 || !isBlessing(text, s.start, s.start + cut)) continue;
        const next = chunk.slice(cut).search(ARABIC_LETTER);
        if (next !== -1) s.start += cut + next;
    }
    // "The Prophet ﷺ said" has no quote. A blessing that is the whole text is still checked.
    const rest = spans.filter((s) => !isBlessing(text, s.start, s.end));
    const quotes = rest.length > 0 || [...text].some((ch) => !ARABIC_BLOCK.test(ch) && OTHER_LETTER.test(ch)) ? rest : spans;
    const multi = quotes.filter((s) => clean(s).split(' ').filter(Boolean).length >= 2);
    return multi.length > 0 ? multi : quotes;
}

/** The lines of a span, each trimmed to its Arabic text. */
function lineSpans(text: string, span: { start: number; end: number }): Array<{ start: number; end: number }> {
    const out: Array<{ start: number; end: number }> = [];
    let lineStart = span.start;
    for (let i = span.start; i <= span.end; i++) {
        if (i < span.end && text[i] !== '\n') continue;
        let a = lineStart;
        let b = i;
        while (a < b && !ARABIC_LETTER.test(text[a])) a++;
        while (b > a && !ARABIC_LETTER.test(text[b - 1]) && !/\p{M}/u.test(text[b - 1])) b--;
        if (b > a) out.push({ start: a, end: b });
        lineStart = i + 1;
    }
    return out;
}

// Import bundled data
import versesData from '../data/quran-verses.min.json';
import surahsData from '../data/quran-surahs.min.json';

/**
 * Default validator options
 */
const DEFAULT_OPTIONS: Required<ValidatorOptions> = {
    maxSuggestions: 3,
    minDetectionLength: 10,
};

// ponytail: hardcoded muqatta'at, 14 known combinations across 29 surahs
const MUQATTAAT: Record<string, number[]> = {
    "\u0635": [38],
    "\u0642": [50],
    "\u0646": [68],
    "\u0637\u0647": [20],
    "\u0637\u0633": [27],
    "\u064A\u0633": [36],
    "\u062D\u0645": [40, 41, 42, 43, 44, 45, 46],
    "\u0627\u0644\u0645": [2, 3, 29, 30, 31, 32],
    "\u0627\u0644\u0631": [10, 11, 12, 14, 15],
    "\u0637\u0633\u0645": [26, 28],
    "\u0627\u0644\u0645\u0635": [7],
    "\u0627\u0644\u0645\u0631": [13],
    "\u0643\u0647\u064A\u0639\u0635": [19],
    "\u062D\u0645 \u0639\u0633\u0642": [42],
};

interface QuranVerseWithDisplay extends QuranVerse {
    displayText?: string;
}

/**
 * QuranValidator - Validate and verify Quranic verses in text
 *
 * @example
 * ```ts
 * import { QuranValidator } from 'quran-validator';
 *
 * const validator = new QuranValidator();
 *
 * // Validate a specific quote
 * const result = validator.validate("بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ");
 * console.log(result.isValid); // true
 * console.log(result.reference); // "1:1"
 *
 * // Detect and validate all Quran quotes in text
 * const detection = validator.detectAndValidate(llmOutput);
 * for (const segment of detection.segments) {
 *   console.log(segment.text, segment.validation?.isValid);
 * }
 * ```
 */
export class QuranValidator {
    private verses: QuranVerseWithDisplay[];
    private surahs: QuranSurah[];
    private options: Required<ValidatorOptions>;

    // Pre-computed normalized data for faster lookups
    private normalizedVerseMap: Map<string, QuranVerseWithDisplay[]>;
    private verseById: Map<number, QuranVerseWithDisplay>;

    // Pre-computed (verse, normalized_text) pairs for partial + multi-verse matching
    private verseKeys: Array<[QuranVerseWithDisplay, string]>;
    /** The same keys without spaces */
    private verseLetters: Array<[QuranVerseWithDisplay, string]>;

    // Concatenated normalized corpus for fabrication detection
    private normalizedCorpus: string;

    constructor(options: ValidatorOptions = {}) {
        this.options = { ...DEFAULT_OPTIONS, ...options };

        // Load verses and surahs from bundled data
        this.verses = versesData as QuranVerseWithDisplay[];
        this.surahs = surahsData as QuranSurah[];

        // Build lookup maps
        this.verseById = new Map();
        this.normalizedVerseMap = new Map();

        const corpusTexts: string[] = [];

        const addKey = (k: string, verse: QuranVerseWithDisplay) => {
            const existing = this.normalizedVerseMap.get(k) || [];
            if (!existing.includes(verse)) existing.push(verse);
            this.normalizedVerseMap.set(k, existing);
        };

        for (const verse of this.verses) {
            this.verseById.set(verse.id, verse);
            addKey(verseLookupKey(verse.text), verse);
            if (verse.textImlaei) addKey(verseLookupKey(verse.textImlaei), verse);
            corpusTexts.push(normalizeFabrication(verse.text));
        }
        // Modern spelling corpus, so fabrication analysis does not flag real
        // words written the way AI and keyboards write them.
        const imlaeiCorpus = this.verses
            .filter((v) => v.textImlaei)
            .map((v) => normalizeFabrication(v.textImlaei!));

        // Pre-strip Basmala from verse 1 of each surah (except Al-Fatiha and At-Tawbah).
        // AlQuran.cloud data prepends Basmala to every surah's first verse, so we
        // add a secondary lookup key to the map for the stripped text.
        const basmalaVerse = this.verses.find(v => v.surah === 1 && v.ayah === 1);
        const imlaeiBody = new Map<QuranVerseWithDisplay, string>();
        if (basmalaVerse) {
            const basmala = basmalaVerse.text;
            const basmalaImlaei = basmalaVerse.textImlaei;
            for (const verse of this.verses) {
                if (verse.ayah !== 1 || verse.surah === 1) continue;
                // 95:1 and 97:1 write the first letter of the Basmala with one more mark (a shadda).
                const opening = [basmala, basmala.replace('\u0628\u0650', '\u0628\u0651\u0650')].find((b) => verse.text.startsWith(b));
                if (opening) {
                    const stripped = verse.text.slice(opening.length).trim();
                    if (stripped) {
                        verse.displayText = stripped;
                        addKey(verseLookupKey(stripped), verse);
                    }
                }
                if (basmalaImlaei && verse.textImlaei?.startsWith(basmalaImlaei + ' ')) {
                    const stripped = verse.textImlaei.slice(basmalaImlaei.length).trim();
                    if (stripped) {
                        imlaeiBody.set(verse, stripped);
                        addKey(verseLookupKey(stripped), verse);
                    }
                }
            }
        }

        // Pre-compute verse-level normalized texts (using displayText if
        // available). Uthmani keys come first; modern spelling keys follow, so
        // each verse can be found in either spelling.
        this.verseKeys = this.verses.map(v => [
            v,
            verseLookupKey(v.displayText || v.text),
        ] as [QuranVerseWithDisplay, string]);
        for (const v of this.verses) {
            if (!v.textImlaei) continue;
            const k = verseLookupKey(imlaeiBody.get(v) ?? v.textImlaei);
            if (k !== verseLookupKey(v.displayText || v.text)) this.verseKeys.push([v, k]);
        }
        this.verseLetters = this.verseKeys.map(([v, k]) => [v, k.replace(/\s+/g, '')] as [QuranVerseWithDisplay, string]).filter(([, k]) => k);

        // Build concatenated corpus for fabrication detection
        this.normalizedCorpus = corpusTexts.join(' ') + ' ' + imlaeiCorpus.join(' ');
    }

    /**
     * Validate a potential Quran quote
     *
     * @param text - The Arabic text to validate
     * @returns Validation result with match details
     *
     * @example
     * ```ts
     * const result = validator.validate("بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ");
     * if (result.isValid) {
     *   console.log(`Found: ${result.reference}`); // "1:1"
     *   console.log(`Match type: ${result.matchType}`); // "exact"
     * }
     * ```
     */
    validate(text: string): ValidationResult {
        const trimmedText = cleanQuranInput(text);
        const normalizedInput = normalizeArabic(trimmedText);
        // Use verse-safe normalization for lookup (preserves alef wasla)
        const lookupKey = verseLookupKey(trimmedText);

        // Early exit if not Arabic
        if (!containsArabic(trimmedText)) {
            return this.noMatch(normalizedInput);
        }

        // Step 1: Try exact match (with diacritics)
        const exactMatch = this.findExactMatch(trimmedText);
        if (exactMatch) {
            return this.createResult(exactMatch, 'exact', normalizedInput);
        }

        // Step 1b: ponytail: muqatta'at detection, finite known set of 14 combinations
        const muqSurahs = MUQATTAAT[lookupKey];
        if (muqSurahs) {
            const firstV = this.verses.find((v) => v.surah === muqSurahs[0] && v.ayah === 1);
            return {
                isValid: true,
                matchType: 'muqattaat',
                normalizedInput,
                reference: `${muqSurahs[0]}:1`,
                matchedVerse: firstV,
                translation: firstV?.translation,
                muqattaatSurahs: muqSurahs,
            };
        }

        // Step 2: Try normalized match (handles script variations)
        const normalizedMatches = this.normalizedVerseMap.get(lookupKey);

        if (normalizedMatches && normalizedMatches.length > 0) {
            const primary = normalizedMatches[0];
            const displayText = primary.displayText || primary.text;
            const isExact = exactKey(trimmedText) === exactKey(displayText);
            const result = this.createResult(
                primary,
                isExact ? 'exact' : 'normalized',
                normalizedInput
            );

            if (normalizedMatches.length > 1) {
                result.suggestions = normalizedMatches
                    .slice(0, this.options.maxSuggestions)
                    .map((v) => ({
                        verse: v,
                        reference: `${v.surah}:${v.ayah}`,
                    }));
            }

            return result;
        }

        // Step 3: Try partial-verse match (input is a substring of some verse)
        const partial = this.findPartialMatches(lookupKey);
        if (partial.refs.length > 0) {
            return {
                isValid: true,
                matchType: 'partial',
                normalizedInput,
                reference: partial.refs[0],
                partialMatches: partial.refs,
                partialCount: partial.total,
            };
        }

        // Step 4: Try multi-verse passthrough (input covers consecutive verses)
        const mv = this.findMultiVerseMatch(lookupKey);
        if (mv.segments.length >= 2) {
            const totalInputWords = lookupKey.split(/\s+/).filter(Boolean).length;
            const matchedInputWords = totalInputWords - mv.unmatched.length;
            if (matchedInputWords >= Math.max(3, totalInputWords * 0.5)) {
                const ordered = this.orderSegments(mv.segments);
                const segmentsOut = ordered ?? mv.segments;
                const consecutive = ordered !== null;
                return {
                    isValid: mv.unmatched.length === 0 && consecutive,
                    consecutive,
                    matchType: 'multi_verse',
                    normalizedInput,
                    reference: verseRange(segmentsOut),
                    multiVerse: segmentsOut,
                    unmatchedWords: mv.unmatched.length > 0 ? mv.unmatched : undefined,
                };
            }
        }

        // No match found
        return this.noMatch(normalizedInput);
    }

    private findPartialMatches(
        trimmedKey: string,
        limit: number = 3
    ): { refs: string[]; total: number } {
        if (!trimmedKey || trimmedKey.length < 2) return { refs: [], total: 0 };
        const noSpace = trimmedKey.replace(/ /g, '');
        const refs: string[] = [];
        const seen = new Set<QuranVerseWithDisplay>();
        for (const [v, verseKey] of this.verseKeys) {
            if (seen.has(v)) continue;
            if (wholeWordMatch(verseKey, trimmedKey, noSpace)) {
                seen.add(v);
                if (refs.length < limit) refs.push(`${v.surah}:${v.ayah}`);
            }
        }
        return { refs, total: seen.size };
    }

    /**
     * True when the segments follow mushaf order: next ayah in the same surah,
     * or the last ayah of a surah followed by the first ayah of the next one.
     * A Basmala segment (1:1) directly before the first ayah of a surah is
     * allowed, since it is recited and written at the start of surahs.
     */
    /**
     * Return the segments in mushaf order, or null if they are not a real
     * consecutive passage. Verses with identical text (55:13 and its repeats,
     * surahs that open with the same letters) are interchangeable, so each
     * segment may be swapped for another verse with exactly the same text to
     * find an in-order chain. Swapping never changes what text matched.
     */
    private orderSegments(segments: VerseSegment[]): VerseSegment[] | null {
        const seq = withoutLeadingBasmalas(segments);
        if (seq.length === 0) return null;
        const options = seq.map((seg) => this.sameTextVerses(seg.surah, seg.ayah));
        for (const start of options[0]) {
            const chain = [start];
            for (let i = 1; i < seq.length; i++) {
                const nextV = options[i].find((v) => this.follows(chain[chain.length - 1], v));
                if (!nextV) break;
                chain.push(nextV);
            }
            if (chain.length !== seq.length) continue;
            const swap = new Map(seq.map((seg, i) => [seg, chain[i]]));
            return segments.map((seg) => {
                const v = swap.get(seg);
                if (!v || (v.surah === seg.surah && v.ayah === seg.ayah)) return seg;
                return {
                    ...seg,
                    reference: `${v.surah}:${v.ayah}`,
                    surah: v.surah,
                    ayah: v.ayah,
                    translation: v.translation,
                };
            });
        }
        return null;
    }

    private sameTextIndex?: Map<string, QuranVerseWithDisplay[]>;
    private keyByRef?: Map<string, string>;

    /** All verses whose normalized text is identical to this verse's (itself first). */
    private sameTextVerses(surah: number, ayah: number): QuranVerseWithDisplay[] {
        if (!this.sameTextIndex || !this.keyByRef) {
            this.sameTextIndex = new Map();
            this.keyByRef = new Map();
            for (const [v, vk] of this.verseKeys) {
                const k = vk.replace(/ /g, '');
                const ref = `${v.surah}:${v.ayah}`;
                if (this.keyByRef.has(ref)) continue;
                this.keyByRef.set(ref, k);
                const list = this.sameTextIndex.get(k) ?? [];
                list.push(v);
                this.sameTextIndex.set(k, list);
            }
        }
        const k = this.keyByRef.get(`${surah}:${ayah}`);
        const list = (k && this.sameTextIndex.get(k)) || [];
        const self = list.find((v) => v.surah === surah && v.ayah === ayah);
        return self ? [self, ...list.filter((v) => v !== self)] : list;
    }

    /** Does `cur` come straight after `prev` in the mushaf (or is a Basmala before the next surah)? */
    private follows(
        prev: { surah: number; ayah: number },
        cur: { surah: number; ayah: number }
    ): boolean {
        if (cur.surah === prev.surah && cur.ayah === prev.ayah + 1) return true;
        const prevCount = this.surahs.find((s) => s.number === prev.surah)?.versesCount;
        const atSurahEnd = prev.ayah === prevCount;
        if (atSurahEnd && cur.surah === prev.surah + 1 && cur.ayah === 1) return true;
        // Basmala (1:1) between the end of one surah and the start of the next
        if (atSurahEnd && cur.surah === 1 && cur.ayah === 1) return true;
        return false;
    }

    private findMultiVerseMatch(
        trimmedKey: string
    ): { segments: VerseSegment[]; unmatched: string[] } {
        const words = trimmedKey.split(/\s+/).filter(Boolean);
        if (words.length === 0) return { segments: [], unmatched: [] };
        const wordCharLens = words.map(w => w.length);
        const cumulative: number[] = [0];
        for (const cl of wordCharLens) cumulative.push(cumulative[cumulative.length - 1] + cl);
        const totalChars = cumulative[cumulative.length - 1];
        const noSpace = trimmedKey.replace(/ /g, '');
        const segments: VerseSegment[] = [];
        const unmatched: string[] = [];
        let pos = 0;
        while (pos < totalChars) {
            const wordIdx = cumulative.findIndex((c, i) => i > 0 && c > pos);
            let bestV: QuranVerseWithDisplay | null = null;
            let bestMatchChars = 0;
            // Some verses share identical text (e.g. 55:13 repeats through
            // surah 55, and several surahs open with the same letters). Among
            // equally long matches, prefer the verse that follows the previous
            // segment, so a real passage is never reported out of order.
            const prevSeg = segments[segments.length - 1];
            for (const [v, vNoSpace] of this.verseLetters) {
                if (pos + vNoSpace.length > totalChars) continue;
                if (noSpace.startsWith(vNoSpace, pos)) {
                    const better = vNoSpace.length > bestMatchChars;
                    const tieButFollows =
                        vNoSpace.length === bestMatchChars && prevSeg !== undefined &&
                        bestV !== null && !this.follows(prevSeg, bestV) && this.follows(prevSeg, v);
                    if (better || tieButFollows) {
                        bestMatchChars = vNoSpace.length;
                        bestV = v;
                    }
                }
            }
            if (bestV && bestMatchChars > 0) {
                const display = (bestV as QuranVerseWithDisplay).displayText || (bestV as QuranVerseWithDisplay).text;
                segments.push({
                    reference: `${(bestV as QuranVerseWithDisplay).surah}:${(bestV as QuranVerseWithDisplay).ayah}`,
                    surah: (bestV as QuranVerseWithDisplay).surah,
                    ayah: (bestV as QuranVerseWithDisplay).ayah,
                    matchedText: display,
                });
                pos += bestMatchChars;
            } else {
                unmatched.push(words[wordIdx]);
                pos += wordCharLens[wordIdx];
            }
        }
        return { segments, unmatched };
    }

    /**
     * Validate text against a specific verse reference
     *
     * @param text - The Arabic text to validate
     * @param reference - The expected verse reference (e.g., "1:1" or "2:255-257")
     * @returns Validation result with diff information
     *
     * @example
     * ```ts
     * const result = validator.validateAgainst("بسم الله", "1:1");
     * if (!result.isValid) {
     *   console.log(`Expected: ${result.expectedNormalized}`);
     *   console.log(`Got: ${result.normalizedInput}`);
     *   console.log(`Mismatch at index: ${result.mismatchIndex}`);
     * }
     * ```
     */
    validateAgainst(text: string, reference: string): ValidationResult {
        const trimmedText = cleanQuranInput(text);
        const normalizedInput = normalizeArabic(trimmedText);

        // Parse the reference
        const rangeMatch = reference.match(/^(\d+):(\d+)(?:-(\d+))?$/);
        if (!rangeMatch) {
            return this.noMatch(normalizedInput);
        }

        const surah = parseInt(rangeMatch[1], 10);
        const startAyah = parseInt(rangeMatch[2], 10);
        const endAyah = rangeMatch[3] ? parseInt(rangeMatch[3], 10) : startAyah;

        // Get the expected verse(s)
        let expectedText: string;
        let expectedImlaei = '';
        let matchedVerse: QuranVerse | undefined;

        if (startAyah === endAyah) {
            // Single verse
            matchedVerse = this.getVerse(surah, startAyah);
            if (!matchedVerse) {
                return this.noMatch(normalizedInput);
            }
            expectedText = matchedVerse.text;
            expectedImlaei = matchedVerse.textImlaei ?? '';
        } else {
            // Verse range
            const range = this.getVerseRange(surah, startAyah, endAyah);
            if (!range) {
                return this.noMatch(normalizedInput);
            }
            expectedText = range.text;
            expectedImlaei = range.verses.every((v) => v.textImlaei)
                ? range.verses.map((v) => v.textImlaei).join(' ')
                : '';
            matchedVerse = range.verses[0];
        }

        const expectedNormalized = normalizeArabic(expectedText);

        // Check for exact match
        if (trimmedText === expectedText) {
            return {
                isValid: true,
                matchType: 'exact',
                matchedVerse,
                reference,
                normalizedInput,
                expectedNormalized,
            };
        }

        // Check for normalized match (use aggressive normalization for ى/ي and hamza variations)
        const inputLookup = normalizeFabrication(trimmedText);
        const expectedLookup = normalizeFabrication(expectedText);
        if (
            inputLookup === expectedLookup ||
            (expectedImlaei && verseLookupKey(trimmedText) === verseLookupKey(expectedImlaei))
        ) {
            return {
                isValid: true,
                matchType: 'normalized',
                matchedVerse,
                reference,
                normalizedInput,
                expectedNormalized,
            };
        }

        // No match - find where the mismatch starts
        const mismatchIndex = this.findMismatchIndex(inputLookup, expectedLookup);

        return {
            isValid: false,
            matchType: 'none',
            reference,
            normalizedInput,
            expectedNormalized,
            mismatchIndex,
        };
    }

    /**
     * Check a whole AI answer: find each Quran quote, validate it, and compare
     * it with the surah:ayah reference the answer gives for it.
     *
     * Quotes are split wherever non-Arabic words (English, Malay, ...) or a
     * surah:ayah reference sit between Arabic text, so an answer with several
     * quotes gets one verdict per quote. Ayah numbers and brackets inside a
     * quoted passage do not split it.
     *
     * In an answer that is written in Arabic, a quote is the text in quotation
     * marks or after words like "Allah said:". The other sentences are in
     * `unchecked`. When there are no such signs, all the Arabic is one quote.
     *
     * @example
     * ```ts
     * const r = validator.validateAnswer('Allah says: "إن مع العسر يسرا" (94:6)');
     * r.quotes[0].validation.isValid; // true
     * r.quotes[0].referenceCheck;     // 'matches'
     * ```
     */
    validateAnswer(text: string): AnswerCheck {
        // A quote over several lines that is not one real passage is usually
        // separate verses pasted one per line, so check each line on its own.
        const { hidden, unchecked } = findProse(text, (part) => this.validate(part).isValid);
        const spans = findQuoteSpans(text, hidden).flatMap((sp) => {
            const chunk = text.slice(sp.start, sp.end);
            if (!chunk.includes('\n') || this.validate(chunk).isValid) return [sp];
            const lines = lineSpans(text, sp);
            return lines.length > 1 ? lines : [sp];
        });
        const refs = findReferences(text);

        // Answers either put the reference after each quote ("...", 2:255) or
        // before it ("In 2:255, Allah says ..."). Decide from the first one.
        const cited = new Map<number, FoundReference>();
        if (spans.length > 0 && refs.length > 0) {
            const before = refs[0].index < spans[0].start;
            for (let i = 0; i < spans.length; i++) {
                const lo = before ? (i === 0 ? 0 : spans[i - 1].end) : spans[i].end;
                const hi = before ? spans[i].start : (i + 1 < spans.length ? spans[i + 1].start : text.length);
                const inGap = refs.filter((r) => r.index >= lo && r.index < hi);
                const r = before ? inGap[inGap.length - 1] : inGap[0];
                if (r) cited.set(i, r);
            }
        }

        const quotes: AnswerQuote[] = spans.map((span, i) => {
            const quoteText = text.slice(span.start, span.end);
            const validation = this.validate(quoteText);
            const ref = cited.get(i);
            const quote: AnswerQuote = {
                text: quoteText,
                startIndex: span.start,
                endIndex: span.end,
                validation,
                referenceCheck: 'none',
            };
            if (!ref) return quote;
            if (ref.hadith) {
                quote.hadithReference = ref.raw;
                return quote;
            }
            quote.citedReference = ref.raw;
            const range = this.citedRange(ref.raw);
            if (!range) {
                quote.referenceCheck = 'not_found';
                return quote;
            }
            quote.citedText = range.map((v) => (v as QuranVerseWithDisplay).displayText || v.text).join(' ');
            quote.citedTranslation = range.map((v) => v.translation).filter(Boolean).join(' ') || undefined;
            quote.citedTranslationNotes = range.map((v) => v.translationNotes).filter(Boolean).join('\n') || undefined;
            quote.referenceCheck = this.citationFits(quoteText, range) ? 'matches' : 'mismatch';
            return quote;
        });

        return {
            quotes,
            unchecked,
            allValid:
                quotes.length > 0 &&
                quotes.every(
                    (q) => q.validation.isValid && !q.hadithReference && (q.referenceCheck === 'matches' || q.referenceCheck === 'none')
                ),
        };
    }

    /** Verses for a reference like "2:255" or "112:1-4", or null if it does not exist. */
    private citedRange(ref: string): QuranVerse[] | null {
        const m = ref.match(/^(\d+):(\d+)(?:-(\d+))?$/);
        if (!m) return null;
        const surah = Number(m[1]);
        const start = Number(m[2]);
        const end = m[3] ? Number(m[3]) : start;
        if (end < start) return null;
        const range = this.getVerseRange(surah, start, end);
        return range ? range.verses : null;
    }

    /**
     * Is the citation right for this quote? Yes when the quote is inside the
     * cited verse(s), or when it runs on into neighbouring verses but still
     * includes the cited ones (an answer citing 78:9 for text that spans
     * 78:9-10). A quote that sits wholly in other verses is a mismatch.
     */
    private citationFits(quote: string, range: QuranVerse[]): boolean {
        if (this.quoteIsIn(quote, range)) return true;
        const first = range[0];
        const last = range[range.length - 1];
        const count = this.getSurah(first.surah)?.versesCount ?? last.ayah;
        const span = (a: number, b: number) => (a <= b ? this.getVerseRange(first.surah, a, b)?.verses ?? null : null);
        const around = span(Math.max(1, first.ayah - 5), Math.min(count, last.ayah + 5));
        if (!around || !this.quoteIsIn(quote, around)) return false;
        const before = span(Math.max(1, first.ayah - 5), first.ayah - 1);
        const after = span(last.ayah + 1, Math.min(count, last.ayah + 5));
        return !(before && this.quoteIsIn(quote, before)) && !(after && this.quoteIsIn(quote, after));
    }

    /** Does the quote appear, as whole words, in these verses (either spelling)? */
    private quoteIsIn(quote: string, range: QuranVerse[]): boolean {
        const k = verseLookupKey(cleanQuranInput(quote));
        if (!k) return false;
        const noSpace = k.replace(/ /g, '');
        const spellings = [
            range.map((v) => verseLookupKey(v.text)).join(' '),
            range.every((v) => v.textImlaei) ? range.map((v) => verseLookupKey(v.textImlaei!)).join(' ') : '',
        ];
        return spellings.some((s) => s && wholeWordMatch(s, k, noSpace));
    }

    /**
     * Detect and validate all potential Quran quotes in text
     *
     * This is useful for post-processing LLM output to find and verify
     * any Quranic content.
     *
     * @param text - Text that may contain Quran quotes
     * @returns Detection result with validated segments
     *
     * @example
     * ```ts
     * const llmOutput = "The verse بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ means...";
     * const result = validator.detectAndValidate(llmOutput);
     *
     * for (const segment of result.segments) {
     *   if (segment.validation?.isValid) {
     *     console.log(`Valid quote: ${segment.text}`);
     *   } else {
     *     console.log(`Possible misquote: ${segment.text}`);
     *   }
     * }
     * ```
     */
    detectAndValidate(text: string): DetectionResult {
        // Extract Arabic segments
        const arabicSegments = extractArabicSegments(text);

        if (arabicSegments.length === 0) {
            return { detected: false, segments: [] };
        }

        // Filter by minimum length and validate each
        const validatedSegments = arabicSegments
            .filter((seg) => seg.text.length >= this.options.minDetectionLength)
            .map((seg) => ({
                text: seg.text,
                startIndex: seg.startIndex,
                endIndex: seg.endIndex,
                validation: this.validate(seg.text),
            }));

        // A detection is positive if we found any valid Quran content
        const detected = validatedSegments.some(
            (seg) => seg.validation.isValid
        );

        return {
            detected,
            segments: validatedSegments,
        };
    }

    /**
     * Get a verse by reference (surah:ayah)
     *
     * @param surah - Surah number (1-114)
     * @param ayah - Ayah number
     * @returns The verse or undefined if not found
     */
    getVerse(surah: number, ayah: number): QuranVerse | undefined {
        return this.verses.find((v) => v.surah === surah && v.ayah === ayah);
    }

    /**
     * Get a range of verses and concatenate their text
     *
     * @param surah - Surah number (1-114)
     * @param startAyah - Starting ayah number
     * @param endAyah - Ending ayah number
     * @returns Object with concatenated text and verses array, or undefined if invalid range
     */
    getVerseRange(
        surah: number,
        startAyah: number,
        endAyah: number
    ): { text: string; textSimple: string; verses: QuranVerse[] } | undefined {
        if (startAyah > endAyah) return undefined;

        const verses: QuranVerse[] = [];
        for (let ayah = startAyah; ayah <= endAyah; ayah++) {
            const verse = this.getVerse(surah, ayah);
            if (!verse) return undefined; // Invalid range
            verses.push(verse);
        }

        return {
            text: verses.map((v) => v.text).join(' '),
            textSimple: verses.map((v) => v.textSimple).join(' '),
            verses,
        };
    }

    /**
     * Get all verses in a surah
     *
     * @param surahNumber - Surah number (1-114)
     * @returns Array of verses in the surah
     */
    getSurahVerses(surahNumber: number): QuranVerse[] {
        return this.verses.filter((v) => v.surah === surahNumber);
    }

    /**
     * Get surah information
     *
     * @param surahNumber - Surah number (1-114)
     * @returns Surah info or undefined
     */
    getSurah(surahNumber: number): QuranSurah | undefined {
        return this.surahs.find((s) => s.number === surahNumber);
    }

    /**
     * Get all surahs
     */
    getAllSurahs(): QuranSurah[] {
        return [...this.surahs];
    }

    /**
     * Search verses by text (containment-based matching)
     *
     * @param query - Search query (Arabic text)
     * @param limit - Maximum results to return
     * @returns Matching verses sorted by relevance
     */
    search(
        query: string,
        limit: number = 10
    ): { verse: QuranVerse; similarity: number }[] {
        const normalizedQuery = normalizeArabic(query);
        const results: { verse: QuranVerse; similarity: number }[] = [];

        for (const verse of this.verses) {
            const normalizedVerse = normalizeArabic(verse.text);

            // Query contained in verse
            if (normalizedVerse.includes(normalizedQuery)) {
                const ratio = normalizedQuery.length / normalizedVerse.length;
                results.push({ verse, similarity: 0.7 + ratio * 0.3 });
            }
            // Verse contained in query
            else if (normalizedQuery.includes(normalizedVerse)) {
                const ratio = normalizedVerse.length / normalizedQuery.length;
                results.push({ verse, similarity: 0.5 + ratio * 0.3 });
            }
        }

        return results
            .sort((a, b) => b.similarity - a.similarity)
            .slice(0, limit);
    }

    /**
     * Analyze text for fabricated words that don't exist in the Quran
     *
     * Uses greedy longest contiguous match algorithm:
     * - Words that exist as part of any contiguous sequence in the Quran are valid
     * - Words that cannot be found anywhere in the Quran corpus are marked as fabricated
     *
     * @param text - The Arabic text to analyze
     * @returns Analysis with word-by-word breakdown
     *
     * @example
     * ```ts
     * const analysis = validator.analyzeFabrication('بسم الله الفلان');
     * // 'بسم' and 'الله' are valid (exist in Quran)
     * // 'الفلان' is fabricated (doesn't exist anywhere)
     * console.log(analysis.stats.fabricatedWords); // 1
     * ```
     */
    analyzeFabrication(rawText: string): FabricationAnalysis {
        const text = cleanQuranInput(rawText);
        const normalizedInput = normalizeArabic(text);
        // Use aggressive normalization for matching against corpus
        const fabricationNormalized = normalizeFabrication(text);
        const words = normalizedInput.split(/\s+/).filter(Boolean);
        const fabricationWords = fabricationNormalized.split(/\s+/).filter(Boolean);
        const results: WordAnalysis[] = [];

        if (words.length === 0) {
            return {
                normalizedInput,
                words: [],
                stats: {
                    totalWords: 0,
                    fabricatedWords: 0,
                    fabricatedRatio: 0,
                },
            };
        }

        let i = 0;
        while (i < fabricationWords.length) {
            // Binary search for longest contiguous match starting at position i
            let lo = 1;
            let hi = fabricationWords.length - i;
            let best = 0;

            while (lo <= hi) {
                const mid = Math.floor((lo + hi) / 2);
                // Use aggressively normalized words for matching
                const candidate = fabricationWords.slice(i, i + mid).join(' ');

                if (this.normalizedCorpus.includes(candidate)) {
                    best = mid;
                    lo = mid + 1; // Try longer
                } else {
                    hi = mid - 1; // Try shorter
                }
            }

            if (best > 0) {
                // Found contiguous match, mark words [i, i+best) as valid
                // Use original normalized words for display
                for (let j = i; j < i + best; j++) {
                    results.push({ word: words[j], isFabricated: false });
                }
                i += best;
            } else {
                // No match at all, word doesn't exist even alone
                results.push({ word: words[i], isFabricated: true });
                i++;
            }
        }

        const fabricatedWords = results.filter((w) => w.isFabricated).length;

        return {
            normalizedInput,
            words: results,
            stats: {
                totalWords: results.length,
                fabricatedWords,
                fabricatedRatio: results.length > 0 ? fabricatedWords / results.length : 0,
            },
        };
    }

    // Private helper methods

    private findExactMatch(text: string): QuranVerseWithDisplay | undefined {
        return this.verses.find(
            (v) => v.text === text || (v.displayText && v.displayText === text)
        );
    }

    private createResult(
        verse: QuranVerse,
        matchType: MatchType,
        normalizedInput: string
    ): ValidationResult {
        return {
            isValid: true,
            matchType,
            matchedVerse: verse,
            reference: `${verse.surah}:${verse.ayah}`,
            translation: verse.translation,
            normalizedInput,
        };
    }

    private noMatch(normalizedInput?: string): ValidationResult {
        return {
            isValid: false,
            matchType: 'none',
            normalizedInput,
        };
    }

    /**
     * Find the character index where two strings first differ
     */
    private findMismatchIndex(str1: string, str2: string): number {
        const minLen = Math.min(str1.length, str2.length);
        for (let i = 0; i < minLen; i++) {
            if (str1[i] !== str2[i]) {
                return i;
            }
        }
        // If we get here, one string is a prefix of the other
        if (str1.length !== str2.length) {
            return minLen;
        }
        return -1; // Strings are identical (shouldn't happen if called correctly)
    }
}

/**
 * Create a new QuranValidator instance
 *
 * @param options - Validator options
 * @returns QuranValidator instance
 *
 * @example
 * ```ts
 * import { createValidator } from 'quran-validator';
 *
 * const validator = createValidator();
 * ```
 */
export function createValidator(options?: ValidatorOptions): QuranValidator {
    return new QuranValidator(options);
}
