import type { Collection } from './types';

// Reads which hadith book a text names for a quote: "reported by Muslim",
// "رواه البخاري ومسلم", "HR. Muslim". It says nothing about whether that is
// right. When the text is not clear, nothing is read, because a wrong reading
// leads to a wrong statement about a hadith.

export type Book = Exclude<Collection, 'hadeethenc'>;

export interface Named {
    books: Book[];
    /** Books we do not have, by their English names */
    others: string[];
    /** The text only says that the book has the meaning, or something similar */
    meaning: boolean;
}

// ---------- plain text ----------

const DROP = /[\u0610-\u061A\u0621\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u061C*_`'\u2018\u2019\u02BB-\u02BF\u0300-\u036F]/;
const FOLD: Record<string, string> = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ی': 'ي', 'ئ': 'ي', 'ؤ': 'و', 'ة': 'ه', 'ک': 'ك', '\r': ' ', '\u00A0': ' ' };

interface Plain {
    /** The text without vowel marks and bold marks, in small letters and one spelling */
    n: string;
    /** Place in the original of each character of n */
    at: number[];
}
function plain(text: string): Plain {
    let n = '';
    const at: number[] = [];
    for (let i = 0; i < text.length; i++)
        for (const c of text[i].normalize('NFKD')) {
            // NFKD takes the hamza off its letter, so the letter is folded first.
            if (DROP.test(text[i]) || DROP.test(c)) continue;
            n += (FOLD[text[i]] ?? FOLD[c] ?? c).toLowerCase()[0];
            at.push(i);
        }
    return { n, at };
}

// ---------- names ----------

const AR = (s: string) => `(?<![\\u0621-\\u064A])${s}(?![\\u0621-\\u064A])`;
const LA = (s: string) => `(?<![a-z])${s}(?![a-z])`;

interface Name {
    re: string;
    books?: Book[];
    other?: string;
    /** Also an ordinary word or a common personal name. It needs something around it that shows a book. */
    weak?: true;
}
const NAMES: Name[] = [
    { re: AR('[وف]?متفق\\s+عليه(?:ما|ا)?'), books: ['bukhari', 'muslim'] },
    { re: AR('[وف]?(?:ال|لل)شيخ(?:ان|ين)'), books: ['bukhari', 'muslim'] },
    { re: AR('[وفب]?(?:ال|لل)صحيح(?:ين|ان)'), books: ['bukhari', 'muslim'] },
    { re: LA('agreed[ -]upon'), books: ['bukhari', 'muslim'] },
    { re: LA('mutt?afaq(?:un?)?[ -]*ala[iy]hi?'), books: ['bukhari', 'muslim'] },
    { re: LA('(?:(?:two|both)\\s+sahihs|s[ah]+iha[iy]n)'), books: ['bukhari', 'muslim'] },
    { re: AR('[وف]?(?:ال|لل)بخاري'), books: ['bukhari'] },
    { re: LA('bukh?[ao]ri'), books: ['bukhari'] },
    { re: AR('[وف]?ل?مسلم'), books: ['muslim'], weak: true },
    { re: LA('muslim'), books: ['muslim'], weak: true },
    { re: AR('[وف]?ل?اب[ويا]\\s+داوو?د'), books: ['abudawud'] },
    { re: LA('ab[ui]\\s+da+(?:wu|woo|wo|u|oo)d'), books: ['abudawud'] },
    { re: AR('[وف]?(?:ال|لل)ترم[ذز]ي'), books: ['tirmidhi'] },
    { re: LA('tirm[iu](?:dh|dz|d|z)i'), books: ['tirmidhi'] },
    { re: AR('[وف]?(?:ال|لل)نساي{1,2}'), books: ['nasai'] },
    { re: LA('nasa[ae-]?i'), books: ['nasai'] },
    { re: AR('[وف]?ل?ابن\\s+ماجه?'), books: ['ibnmajah'] },
    { re: LA('ibnu?\\s+maja?e?h'), books: ['ibnmajah'] },
    { re: AR('[وف]?(?:ل?احمد|المسند)'), other: 'Musnad Ahmad', weak: true },
    { re: LA('ahm[ae]d'), other: 'Musnad Ahmad', weak: true },
    { re: AR('[وف]?ل?مالك'), other: "Malik's Muwatta", weak: true },
    { re: LA('mali[kc]'), other: "Malik's Muwatta", weak: true },
    { re: AR('[وف]?(?:ال)?موطا'), other: "Malik's Muwatta" },
    { re: LA('muwatt?a'), other: "Malik's Muwatta" },
    { re: AR('[وف]?(?:ال|لل)حاكم'), other: 'al-Hakim', weak: true },
    { re: LA('hakim'), other: 'al-Hakim', weak: true },
    { re: `${AR('[وف]?(?:ال|لل)طبراني')}|${LA('t[ah]*barani')}`, other: 'at-Tabarani' },
    { re: `${AR('[وف]?(?:ال|لل)بيهقي')}|${LA('ba[iy]haqi')}`, other: 'al-Bayhaqi' },
    { re: `${AR('[وف]?(?:ال|لل)دارمي')}|${LA('darimi')}`, other: 'ad-Darimi' },
    { re: `${AR('[وف]?(?:ال|لل)دارقطني')}|${LA('dar[ae]qu[th]+ni')}`, other: 'ad-Daraqutni' },
    { re: `${AR('[وف]?(?:ال|لل)بزار')}|${LA('bazzar')}`, other: 'al-Bazzar' },
    { re: `${AR('[وف]?ل?ابن\\s+حبان')}|${LA('ibnu?\\s+hibban')}`, other: 'Ibn Hibban' },
    { re: `${AR('[وف]?ل?ابن\\s+خزيمه')}|${LA('ibnu?\\s+khuza[iy]ma[h]?')}`, other: 'Ibn Khuzaymah' },
    { re: `${AR('[وف]?ل?اب[ويا]\\s+يعلي')}|${LA('ab[ui]\\s+yala')}`, other: "Abu Ya'la" },
    { re: `${AR('[وف]?ل?اب[ويا]\\s+نعيم')}|${LA('ab[ui]\\s+nua[iy]m')}`, other: "Abu Nu'aym" },
];
const ANY = new RegExp(NAMES.map((x) => `(${x.re})`).join('|'), 'g');

/** Words that say "reported by", with "it": the hadith came before. */
const REPORTED_IT = '(?:رواه|رواها|رواهما|اخرجه|اخرجها|اخرجهما|خرجه)';
/** "Muslim reported": the hadith comes after. */
const REPORTS = '(?:روي|اخرج|ذكر|حدث|يروي)';
const TITLE = '(?:صحيح|سنن|جامع|مسند|موطا|المصدر|مصدر|عند|حديث|احاديث|روايه|لفظ|في|الي|كتاب)';
const LATIN_TITLE = '(?:sahihu?|shahih|saheeh|sunan|jami|jaami|musnad|hadith|hadis|hadits|kitab|imam|the|collection of)';
const LATIN_FROM = '(?:by|in|from|source|reference|ref|sumber|rujukan|riwayat|oleh|dalam|daripada|h\\.?\\s?r\\.?|see|cf\\.?)';

/** Ends with something that shows that a book name comes next */
const SHOWS_BOOK = new RegExp(
    `${AR(`[وف]?(?:${REPORTED_IT}|${REPORTS}|${TITLE}|الامام|المحدث)`)}\\s*:?\\s*(?:الامام\\s+)?$` +
        `|(?<![a-z])(?:${LATIN_FROM}\\s*:?\\s*(?:both\\s+)?(?:the\\s+)?(?:imams?\\s+)?|sahihu?\\s+|shahih\\s+|saheeh\\s+|imam\\s+|musnad\\s+(?:imam\\s+)?)$`
);
/** Only joining words, numbers and book words stand between two names */
const JOINS = new RegExp(
    '^(?:[\\s\\d،,و&/()\\[\\]:.#;؛+\\u0660-\\u0669-]|(?<![a-z])(?:and|dan|serta|juga|also|both|in|his|no|nos|num|number|hadith|hadis|book|vol|imams?|sahihu?|shahih|sunan|jami|musnad|al|at|an|by|from|dalam|nya)(?![a-z])' +
        '|(?:الامام|صحيحه|سننه|جامعه|مسنده|برقم|رقم|حديث|صحيح|سنن|جامع|مسند|ايضا|كذلك|كلاهما|في|كل|من))*$'
);
const LIST_START = /(?:^|[([\n|:\u2013\u2014-])\s*(?:al-\s*)?$/;
const LIST_END = /^\s*(?:$|[)\]:;،,.\n\d(#|&/\u0660-\u0669\u2013\u2014-]|و|(?:and|dan|no|hadith|in|dalam)(?![a-z]))/;

/** The name is the one who graded it, or whose conditions it meets. That does not say that it is in the book. */
const GRADED_BY = /(?<![\u0621-\u064A])[وف]?(?:صححه|حسنه|ضعفه|جوده|صحح|حسن|ضعف|قال|كقول|يقول)\s+(?:الامام\s+|الحافظ\s+)?$|(?:graded|classed|classified|authenticated|declared|verified|dinilai|disahihkan|dihasankan)[^.,;()\n]{0,30}$/;
const CONDITION = /(?<![\u0621-\u064A])(?:شرط|شروط|رجال|رجاله)\s+(?:الامام\s+|صحيح\s+)?$|(?:conditions?|criteri(?:a|on)|standards?|syarat|men|narrators)\s+(?:of|set by|for|used by)?\s*(?:imam\s+|both\s+)?(?:al-)?$/;
const NEGATION =
    /(?<![\u0621-\u064A])[وف]?(?:ليس|ليست|لم|لا|غير|دون)\s[^.\n()؛;:]{0,40}$|(?<![a-z])(?:not|never|neither|nor|isnt|no(?!s?\.?\s*\d)|without|tidak|bukan|tiada|bukannya)(?![a-z])[^.;:()\n]{0,40}$/;
/** Al-Albani's selections, "Sahih at-Tirmidhi", are other books. */
const SELECTION = /(?:(?<![\u0621-\u064A])(?:صحيح|ضعيف)\s+(?:سنن\s+|جامع\s+)?|(?<![a-z])(?:sahih|shahih|saheeh|daif)\s+(?:sunan\s+)?(?:a[a-z]-)?)$/;
const MEANING = /(?<![\u0621-\u064A])[وفب]*(?:نحوه|نحو هذا|معناه|المعني|اصله|اصل الحديث|قريب منه|لفظ (?:اخر|قريب|مختلف|مقارب))(?![\u0621-\u064A])|(?<![a-z])(?:similar|meaning|in other words|serupa|semakna|maknanya)(?![a-z])/;

/** Another book by the same author, or another person with the same name */
function otherBook(m: Name, before: string, after: string): string | null | undefined {
    const next = (ar: string, la: string) => new RegExp(`^[\\s،,"«(\\[]*(?:في\\s+|in\\s+(?:his\\s+)?|dalam\\s+)?[\\s"«(\\[]*(?:كتابه?\\s+)?["«(\\[]*(?:${ar}|${la})`).test(after);
    const book = m.books?.length === 1 ? m.books[0] : undefined;
    if (book === 'bukhari') {
        if (next('الادب\\s+المفرد', '(?:al-)?adab\\s+(?:al-|ul-)?mufrad')) return 'al-Adab al-Mufrad';
        if (/(?:الادب\s+المفرد|adab (?:al-|ul-)?mufrad)[\s،,"»)-]*(?:للامام\s+|by\s+|of\s+)?(?:al-)?$/.test(before)) return 'al-Adab al-Mufrad';
        // Without a chain, or in another book: not what our copy of the Sahih holds.
        if (next('التاريخ|تاريخه|خلق\\s+افعال|معلقا|تعليقا', '(?:al-)?tarikh|muallaq')) return null;
    }
    if (book === 'muslim' && /^\s+(?:بن|ibn|bin)(?![\u0621-\u064Aa-z])(?!\s+(?:الحجاج|al-hajjaj|hajjaj))/.test(after)) return null;
    if (book === 'abudawud' && next('الطيالسي', '(?:al-|at-)?tayalisi')) return null;
    if (book === 'tirmidhi' && (next('الشمايل|نوادر|العلل', '(?:ash?-)?shama') || /(?:الحكيم|hakim)\s+(?:al-|at-)?$/.test(before))) return null;
    if (book === 'nasai' && next('(?:السنن\\s+)?الكبري|(?:السنن\\s+)?الكبير|عمل\\s+اليوم', '(?:as-)?(?:sunan\\s+)?(?:al-)?kubra')) return "an-Nasa'i's as-Sunan al-Kubra";
    if (book && book !== 'bukhari' && book !== 'muslim' && SELECTION.test(before)) return null;
    return undefined;
}

/** "Is this in Sahih Muslim?" */
const ASKED = /^[^.\n:«"\u201C()]{0,30}[?\u061F]/;

/** A lone "Muslim" at the start of a line or in brackets, with nothing but books and numbers beside it */
function listed(part: string, start: number, end: number): boolean {
    const before = part.slice(Math.max(0, start - LOOK), start);
    const after = part.slice(end, end + LOOK);
    if (!LIST_START.test(before) || !LIST_END.test(after)) return false;
    // "Muslim and Christian", "مسلم وكافر"
    if (/^\s*(?:و|(?:and|dan)(?![a-z]))/.test(after)) {
        const next = after.search(ANY);
        if (next < 0 || !JOINS.test(after.slice(0, next))) return false;
    }
    if (!/[a-z]/.test(part.slice(start, end)) || /[([|]\s*(?:al-\s*)?$/.test(before)) return true;
    // "Hakim and Malik went to .."
    return JOINS.test(after.split('\n')[0].replace(ANY, ' '));
}

interface Mention {
    start: number;
    end: number;
    books: Book[];
    other?: string;
}
/** Most names read in one place */
const MAX_NAMES = 40;
const LOOK = 90;

/** Every book name in n.slice(from, to) that says "it is in this book" */
function mentions(n: string, from: number, to: number): Mention[] {
    const out: Mention[] = [];
    const part = n.slice(from, to);
    /** The name before this one, taken or not */
    let last: { end: number; taken: boolean } | undefined;
    for (const m of part.matchAll(ANY)) {
        if (out.length >= MAX_NAMES) break;
        const name = NAMES[m.slice(1).findIndex((x) => x !== undefined)];
        const start = m.index!;
        const end = start + m[0].length;
        const before = part.slice(Math.max(0, start - LOOK), start);
        const after = part.slice(end, end + LOOK);
        const gap = last && start - last.end <= LOOK ? part.slice(last.end, start) : undefined;
        const joined = gap !== undefined && JOINS.test(gap);
        const take = (taken: boolean) => void (last = { end, taken });
        // "On the conditions of al-Bukhari and Muslim" is about both.
        if ((joined && !last!.taken) || ASKED.test(after) || CONDITION.test(before) || GRADED_BY.test(before)) {
            take(false);
            continue;
        }
        if (!out.length && NEGATION.test(before)) return [];
        if (name.weak) {
            // "Muslim scholars", "every Muslim"
            const word = /[a-z]/.test(m[0]) && !LIST_END.test(after) && !/^\s+(?:narrated|reported|recorded|related|said|has|from|meriwayatkan)(?![a-z])/.test(after);
            const and = gap !== undefined && last!.taken && m[0][0] === 'و' && !/[.\n]/.test(gap);
            if (word || !(listed(part, start, end) || SHOWS_BOOK.test(before) || (joined && last!.taken) || and)) continue;
        }
        const other = otherBook(name, before, after);
        if (other === null) {
            take(false);
            continue;
        }
        take(true);
        out.push({ start: from + start, end: from + end, books: other ? [] : (name.books ?? []), ...((other ?? name.other) && { other: other ?? name.other }) });
    }
    return out;
}

function named(n: string, list: Mention[], from: number, to: number): Named | undefined {
    if (!list.length) return undefined;
    return {
        books: [...new Set(list.flatMap((m) => m.books))],
        others: [...new Set(list.flatMap((m) => m.other ?? []))],
        meaning: MEANING.test(n.slice(from, to)),
    };
}

/** The books in a short note, such as "رواه البخاري ومسلم". */
export function readBooks(note: string): Named {
    const { n } = plain(note.slice(0, 2000));
    return named(n, mentions(n, 0, n.length), 0, n.length) ?? { books: [], others: [], meaning: false };
}

// ---------- which quote it belongs to ----------

/** How far after a quote its source may stand. A translation is often between them. */
const FAR_AFTER = 900;
const FAR_BEFORE = 400;
/** Words that may stand between a quote and its source */
const LIGHT = new Set(
    `الحديث حديث والحديث صحيح حسن وهو هو هذا وهذا الذي والذي وقد قد كما في وفي ورد جاء رواه رواها اخرجه اخرجها خرجه ورواه واخرجه و الامام المصدر مصدر سنن جامع مسند شريف نبوي
    التخريج تخريج الراوي متفق عليه رقم ثابت مشهور عند من كتاب الكتاب الدرجه صحه موجود مروي مذكور`.split(/\s+/)
);
const ARABIC_WORD = /[\u0621-\u064A]+/g;
const OPENS_QUOTE = /[«"\u201C\u201E]/;
/** Ends of a note: the next item of a list, or a heading */
const NEXT_ITEM = /\n\s*(?:[\d\u0660-\u0669]{1,3}\s*[.)-]\s|#)/;
/** "Muslim reported", "he said": from here on it is about the next quote */
const TURNS = new RegExp(`${AR(`[وف]?(?:${REPORTS}|قال|قالت)`)}`);
const BACK = new RegExp(`(?:${AR(`[وف]?${REPORTED_IT}`)}\\s+(?:الامام\\s+)?|[(\\[]\\s*(?:[a-z.]+\\s+){0,4}(?:a[a-z]-)?|${AR('(?:المصدر|مصدر|التخريج|تخريج)')}\\s*:?\\s*(?:صحيح\\s+|سنن\\s+|جامع\\s+)?|(?:source|sumber|reference|rujukan)\\s*:?\\s*(?:sahih\\s+|sunan\\s+|jami\\s+)?(?:a[a-z]-)?)$`);
/** What may stand right before a book name after a translation: a bracket, a dash, "by", "in", or a new line */
const LATIN_NOTE = new RegExp(`(?:[(\\[\\n|\\u2013\\u2014:-]|^|(?<![a-z])${LATIN_FROM}\\s*:?|["\\u201D])\\s*(?:${LATIN_TITLE}\\s+)*(?:a[a-z]-)?$`);

/** The source after a quote: from e, not further than `stop`, where the next quote starts. */
function sourceAfter(n: string, e: number, stop: number, more: boolean): { list: Mention[]; end: number } | undefined {
    let to = Math.min(stop, e + FAR_AFTER);
    const item = NEXT_ITEM.exec(n.slice(e, to));
    if (item) to = e + item.index;
    // "Narrator: .. | Scholar: .. | Source: .." is how dorar.net writes it.
    const dorar = /^[^\u0621-\u064A]*الراوي\s*:[^\n]*?المصدر\s*:([^|\n]*)/.exec(n.slice(e, to));
    if (dorar) {
        const b = e + dorar[0].length;
        const list = mentions(n, b - dorar[1].length, b);
        return list.length ? { list, end: b } : undefined;
    }
    const all = mentions(n, e, to);
    if (!all.length) return undefined;
    const [first] = all;
    const between = n.slice(e, first.start);
    if ((between.match(ARABIC_WORD) ?? []).some((w) => !LIGHT.has(w))) return undefined;
    const latin = /[a-z]/.test(n.slice(first.start, first.end));
    if (latin && !LATIN_NOTE.test(between)) return undefined;
    if (TURNS.test(between)) return undefined;
    // "Muslim: a person who .." explains a word.
    if (latin && /\n[^\n([]*$/.test(between) && /^\s*:\s*[a-z]/.test(n.slice(first.end)) && !/(?:source|sumber|reference|rujukan)/.test(between)) return undefined;
    const lineEnd = (i: number) => {
        const k = n.indexOf('\n', i);
        return k < 0 ? n.length : k;
    };
    const newLine = between.includes('\n');
    // On the same line, "reported it" and a name in brackets look back.
    const back = BACK.test(between) && !(newLine && new RegExp(`${REPORTED_IT}\\s+(?:الامام\\s+)?$`).test(between));
    if (!back && !(/متفق|agreed|mutt?afaq/.test(n.slice(first.start, first.end)) && !newLine)) {
        // "- Muslim: ..", "and in Sahih Muslim: ..": a label of the next quote
        const rest = n.slice(first.end, Math.min(lineEnd(first.end), first.end + 220));
        const colon = /:(?!\s*\d)/.exec(rest);
        if (colon) {
            const behind = n.slice(first.end + colon.index + 1);
            if (OPENS_QUOTE.test(behind.slice(0, 120)) || (more && stop - first.end < FAR_BEFORE)) return undefined;
        }
    }
    const list = [first];
    for (const m of all.slice(1)) {
        const gap = n.slice(list[list.length - 1].end, m.start);
        if (gap.length > 160 || (OPENS_QUOTE.test(gap) && !JOINS.test(gap.replace(/["«»\u201C\u201D]/g, ' '))) || TURNS.test(gap) || /[^\d]\.\s+[^\d(]/.test(gap) || /\n/.test(gap)) break;
        list.push(m);
    }
    return { list, end: list[list.length - 1].end };
}

/** The source in the words that lead into a quote: from `prev`, the end of what belongs to the quote before. */
function sourceBefore(n: string, prev: number, s: number): Mention[] {
    const from = Math.max(prev, s - FAR_BEFORE);
    const lead = n.slice(from, s).replace(/[\s>"«\u201C\u201E(\[{-]+$/, '');
    if (!lead.trim()) return [];
    const lines = lead.split('\n');
    // The line of the quote, and the ones above it that end with a colon
    let first = lines.length - 1;
    const open = /\n[\s>"«\u201C\u201E(\[{-]*$/.test(n.slice(from, s));
    const label = (line: string) => /[:،,]\s*$/.test(line) || /الراوي\s*:.*المصدر\s*:/.test(line) || onlyNames(line);
    if (open && !label(lines[first])) return [];
    for (let up = first - 1, seen = 0; up >= 0 && seen < 2; up--) {
        if (!lines[up].trim()) continue;
        if (!/:\s*$/.test(lines[up])) break;
        first = up;
        seen++;
    }
    let start = from + lines.slice(0, first).join('\n').length + (first ? 1 : 0);
    const end = from + lead.length;
    // Only the last sentence leads into the quote.
    let lastBreak = 0;
    for (const m of n.slice(start, end).matchAll(/(?:[!?\u061F»\u201D]|(?<!(?:^|[^a-z])(?:hr|h\.r|no|nos))(?<!\d)\.)\s+/g)) {
        const next = start + m.index! + m[0].length;
        if (next < end) lastBreak = next;
    }
    start = Math.max(start, lastBreak);
    const all = mentions(n, start, end);
    return all.filter((m, i) => {
        const before = n.slice(start, m.start);
        const after = n.slice(m.end, end);
        return (
            /^[\s\d.)#-]*(?:[وف]?(?:صحيح|سنن|جامع|الامام)\s+|(?:sahih|shahih|sunan|jami|imam)\s+)*(?:a[a-z]-)?$/.test(before) ||
            (SHOWS_BOOK.test(before.replace(/(?:(?:sunan|jami|sahih|shahih|imam)\s+)*(?:a[a-z]-)?$/, '')) && !/(?<![\u0621-\u064A])الامام\s+$/.test(before.replace(new RegExp(`${AR(`[وف]?(?:${REPORTED_IT}|${REPORTS}|${TITLE})`)}\\s+الامام\\s+$`), ''))) ||
            /^\s+(?:narrated|reported|recorded|related|meriwayatkan)(?![a-z])/.test(after) ||
            // "Hadith (Sahih Muslim 1907):"
            (/[([]\s*(?:(?:صحيح|سنن|جامع|الامام|sahih|shahih|sunan|jami|imam)\s+)*(?:a[a-z]-)?$/.test(before) && /^[^()[\]]*[)\]]\s*:$/.test(after)) ||
            /متفق|agreed|mutt?afaq/.test(n.slice(m.start, m.end)) ||
            (i > 0 && JOINS.test(n.slice(all[i - 1].end, m.start)))
        );
    });
}

/** A line such as "Sahih al-Bukhari 1", with nothing else in it */
function onlyNames(line: string): boolean {
    const list = mentions(line, 0, line.length);
    if (!list.length) return false;
    let rest = '';
    let at = 0;
    for (const m of list) {
        rest += `${line.slice(at, m.start)} `;
        at = m.end;
    }
    return JOINS.test(rest + line.slice(at));
}

/**
 * For each quote, in the order of the text: the books that the text names for it.
 * `quotes` are places in the text, in order, that do not overlap.
 */
export function namedBooks(text: string, quotes: { start: number; end: number }[]): (Named | undefined)[] {
    const { n, at } = plain(text);
    let i = 0;
    const place = (p: number) => {
        while (i < at.length && at[i] < p) i++;
        return i;
    };
    const places = quotes.map((q) => ({ s: place(q.start), e: place(q.end) }));
    let used = 0;
    return places.map(({ s, e }, k) => {
        const before = sourceBefore(n, Math.max(used, k ? places[k - 1].e : 0), s);
        const stop = places[k + 1]?.s ?? n.length;
        const after = sourceAfter(n, e, stop, k + 1 < places.length);
        used = after?.end ?? e;
        const list = [...before, ...(after?.list ?? [])];
        if (!list.length) return undefined;
        const from = before[0]?.start ?? e;
        const tail = after ? Math.min(stop, after.end + 60) : s;
        const note = before.length ? `${n.slice(Math.max(0, from - 30), s)}\n` : '';
        const line = after ? n.slice(e, tail).split('\n').slice(0, n.slice(e, after.end).split('\n').length).join('\n') : '';
        return { ...named(n, list, 0, 0)!, meaning: MEANING.test(note + line) };
    });
}
