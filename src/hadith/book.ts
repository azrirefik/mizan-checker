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
const LA = (s: string) => `(?<![a-z])${s}(?![a-z]|\\.[a-z])`;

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
/** Ends with something that shows that a book name comes next */
const SHOWS_BOOK = new RegExp(
    `${AR(`[وف]?(?:${REPORTED_IT}|${REPORTS}|${TITLE}|الامام|المحدث)`)}\\s*:?\\s*(?:الامام\\s+)?$` +
        `|(?<![a-z])(?:(?:(?:reported|narrated|recorded|related|collected|transmitted)\\s+by|(?:di)?riwayat(?:kan)?(?:\\s+oleh)?|h\\.?\\s?r\\.?|source|sumber|reference|rujukan|hadith|hadis)\\s*:?\\s*(?:both\\s+)?(?:imams?\\s+)?|(?:sahihu?|shahih|saheeh|imam)\\s+|musnad\\s+(?:imam\\s+)?)$`
);
/** Only joining words, numbers and book words stand between two names */
const JOINS = new RegExp(
    '^(?:[\\s\\d،,و&/()\\[\\]:.#;؛+\\u0660-\\u0669-]|(?<![a-z])(?:and|dan|serta|juga|also|both|in|his|no|nos|num|number|hadith|hadis|book|vol|imams?|sahihu?|shahih|sunan|jami|musnad|al|at|an|by|from|dalam|nya)(?![a-z])' +
        '|(?:الامام|صحيحه|سننه|جامعه|مسنده|برقم|رقم|حديث|صحيح|سنن|جامع|مسند|ايضا|كذلك|كلاهما|في|كل|من))*$'
);
const LIST_START = /(?:^|[([\n|:\u2013\u2014-])\s*(?:al-\s*)?$/;
const LIST_END = /^\s*(?:$|[)\]:;،,.\n\d(#|&/\u0660-\u0669\u2013\u2014-]|و|(?:and|dan|no|hadith|in|dalam)(?![a-z]))/;

/** The name is the one who graded it, or whose conditions it meets, or it is part of the name of another book */
const NOT_A_SOURCE = new RegExp(
    `${AR('[وف]?(?:صححه|حسنه|ضعفه|جوده|صحح|حسن|ضعف|قال|كقول|يقول|اعله|تركه|وثقه|انكره|استنكره|علقه|سالت|سيل)')}\\s+(?:عنه\\s+)?(?:الامام\\s+|الحافظ\\s+)?$` +
        `|${AR('(?:شرط|شروط|رجال|رجاله)')}\\s+(?:الامام\\s+|صحيح\\s+)?$` +
        `|${AR('(?:شرح|مختصر|علي|الجمع\\s+بين|الشمايل|الشمايل\\s+المحمديه|شمايل|مراسيل|التاريخ\\s+الكبير|زوايد)')}\\s+(?:صحيح\\s+|سنن\\s+|جامع\\s+)?(?:للامام\\s+|الامام\\s+)?$` +
        `|${AR('(?:ينسب|نسبه|نسبته|منسوب|عزاه|شاهد|يشهد|الا|عدا|ماعدا|سوي)')}[^.\\n]{0,40}$` +
        '|(?:conditions?|criteri(?:a|on)|standards?|syarat|men|narrators)\\s+(?:of|set by|for|used by)?\\s*(?:imam\\s+|both\\s+)?(?:al-)?$'
);
const NEGATION =
    /(?<![\u0621-\u064A])[وف]?(?:ليس|ليست|لم|لا|غير|دون|هل)\s[^.\n()؛;:]{0,80}$/;
/** "al-Bukhari did not report it" */
const DENIED = /^[\s،,:()]*(?:رحمه الله\s+)?(?:في\s+صحيحه\s+)?(?:لم|لا|ليس|لن|خطا)(?![\u0621-\u064A])/;
/** Al-Albani's selections, "Sahih at-Tirmidhi", are other books. */
const SELECTION = /(?:(?<![\u0621-\u064A])(?:صحيح|ضعيف)\s+(?:سنن\s+|جامع\s+)?|(?<![a-z])(?:sahih|shahih|saheeh|daif)\s+(?:sunan\s+)?(?:a[a-z]-)?)$/;
const MEANING = /(?<![\u0621-\u064A])[وفب]*(?:نحوه|نحو هذا|معناه|المعني|اصله|اصل الحديث|قريب منه|لفظ (?:اخر|قريب|مختلف|مقارب))(?![\u0621-\u064A])|(?<![a-z])(?:similar|meaning|in other words|serupa|semakna|maknanya)(?![a-z])/;

/** Another book by the same author, or another person with the same name. Null: read nothing. */
function otherBook(m: Name, before: string, after: string): string | null | undefined {
    // The title may stand a few words on, but not behind another name.
    const next = (title: string) => {
        const x = new RegExp(`^[^.;\\n:]{0,45}?${AR(`[بو]?(?:${title})`)}`).exec(after);
        return !!x && x[0].search(ANY) < 0;
    };
    const book = m.books?.length === 1 ? m.books[0] : undefined;
    const person = /^\s+(?:بن|ibn|bin|b\.)(?![\u0621-\u064Aa-z])/.test(after);
    if (book === 'bukhari') {
        if (next('الادب\\s+المفرد') || /الادب\s+المفرد[\s،,"»)-]*(?:للامام\s+)?$/.test(before)) return 'al-Adab al-Mufrad';
        // Without a chain, or in another book: not what our copy of the Sahih holds.
        if (next('التاريخ|تاريخه|خلق\\s+افعال|معلقا|تعليقا|الضعفا')) return null;
    }
    if (book === 'muslim' && ((person && !/^\s+بن\s+الحجاج/.test(after)) || next('مقدمه|المقدمه|التمييز'))) return null;
    if (book === 'abudawud' && next('الطيالسي|المراسيل|مراسيله|الزهد')) return null;
    if (book === 'tirmidhi' && (next('الشمايل|شمايله|نوادر|العلل') || /الحكيم\s+$/.test(before))) return null;
    if (book === 'nasai' && (next('(?:السنن\\s+)?الكبري|(?:السنن\\s+)?الكبير|عمل\\s+اليوم') || /السنن\s+الكبري\s+(?:للامام\s+)?$/.test(before))) return "an-Nasa'i's as-Sunan al-Kubra";
    if (book === 'ibnmajah' && next('التفسير|تفسيره')) return null;
    if (person && ((m.other === 'Musnad Ahmad' && !/^\s+(?:بن|ibn|bin)\s+(?:حنبل|hanbal)/.test(after)) || (m.other === "Malik's Muwatta" && !/^\s+(?:بن|ibn|bin)\s+(?:انس|anas)/.test(after)) || m.other === 'al-Hakim')) return null;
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
        if ((joined && !last!.taken) || ASKED.test(after) || NOT_A_SOURCE.test(before) || DENIED.test(after)) {
            take(false);
            continue;
        }
        // "Not in al-Bukhari". After another name, only this one is denied.
        if (NEGATION.test(out.length ? before.slice(-(start - (out[out.length - 1].end - from))) : before)) {
            if (!out.length) return [];
            take(false);
            continue;
        }
        if (name.weak) {
            // "Muslim scholars", "every Muslim"
            const word = /[a-z]/.test(m[0]) && !LIST_END.test(after) && !/^\s+(?:narrated|reported|recorded|related|meriwayatkan)(?![a-z])/.test(after);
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
    const names = /[a-z]/.test(n[n.search(ANY)] ?? '') ? latinNames(n, 0, n.length) : mentions(n, 0, n.length);
    return named(n, names, 0, n.length) ?? { books: [], others: [], meaning: false };
}

/** Is this book in the text in any way, also as "the meaning is in" or "in his other book"? */
export function mentionsBook(text: string, book: Book): boolean {
    for (const m of plain(text).n.matchAll(ANY)) if (NAMES[m.slice(1).findIndex((x) => x !== undefined)].books?.includes(book)) return true;
    return false;
}

// ---------- English and Malay ----------

// "Muslim" is an ordinary word, and an answer talks about al-Bukhari in many ways. So
// a name counts only when every word around it is one that source notes are made of.

const list = (s: string) => new Set(s.split(/\s+/));
const NOTE_WORDS = list(
    `source sources reference references ref sumber rujukan hadith hadis hadits hadeeth ahadith narration nos num number nombor nomor book books vol volume chapter
    kitab bab page pg hlm halaman imam imams al an at as ad ar ash the and dan serta both also juga in from by oleh dalam daripada dari di h r hr sahih sahihu shahih
    saheeh sunan jami jaami musnad his riwayat diriwayatkan reported narrated recorded collected transmitted agreed upon authentic hasan sound good muttafaq alaih
    grade status darussalam arabic english usc msa web collection muttafaqun alayh similar meaning semakna`
);
const LEAD_WORDS = list(
    `according to a that he she who which where prophet messenger of allah god muhammad said says saying states stated is was it we find has been have famous wellknown well known
    beautiful following this text mentioned mentions found narrates reports records peace be upon him pbuh saw ra nabi rasulullah rasul bersabda bahawa bahwa bahawasanya
    meriwayatkan beliau sabda berikut tersebut yang one compiled seperti sebagaimana disebut disebutkan menyebut terdapat ada dengan ini menurut as reads tells us our my`
);
const BIN = '(?:ibnu?|bin|b\\.)';
const COMPANION =
    `(?:abu\\s+(?:hura[iy]rah?|bakr|dharr|musa(?:\\s+al-ashari)?|said(?:\\s+al-khudri)?|darda|umamah|ayyub|qatadah)|(?:abdullah\\s+)?${BIN}\\s+(?:umar|abbas|masud|mas'ud|amr)|umar(?:\\s+${BIN}\\s+al-khatt?ab)?` +
    `|a[iy]?shah?|anas(?:\\s+${BIN}\\s+malik)?|jabir(?:\\s+${BIN}\\s+abdull?ah)?|ali(?:\\s+${BIN}\\s+abi\\s+talib)?|uthman(?:\\s+${BIN}\\s+affan)?|muadh(?:\\s+${BIN}\\s+jabal)?|umm\\s+salamah|an-numan\\s+${BIN}\\s+bashir)`;
/** Parts that say nothing about the book. They are blanked, so that their words and names do not count. */
const ASIDES = [
    // ", graded hasan by al-Albani", up to the next ";"
    /(?:[,;(\-\u2013\u2014]\s*(?:and\s+|who\s+|dan\s+)?|\s+and\s+)(?:it was\s+)?(?:graded|classed|classified|declared|authenticated|verified|dinilai|disahihkan|dihasankan|didaifkan|dilemahkan|dishahihkan)(?![a-z])[^;]*/g,
    /(?:graded?|darjat|status)\s*:\s*(?:sahih|shahih|hasan|daif|sound|good|weak)(?:\s+(?:sahih|hasan))?/g,
    new RegExp(`(?:narrated|reported|from|by|dari|daripada|oleh)?\\s*:?\\s*(?<![a-z])${COMPANION}(?![a-z])(?:\\s*\\((?:ra|r\\.a\\.?)\\))?`, 'g'),
    // "Book of Faith", "Kitab al-Iman"
    /(?<![a-z])(?:book|kitab|chapter|bab)\s+(?:of\s+|on\s+|the\s+|al-|as-|ash-|at-|an-|ad-|ar-)(?:[a-z-]+\s*){1,6}(?=[,;:()[\]\d.]|$)/g,
    /(?<![a-z])no\.?\s*(?=\d)/g,
    /(?<=\d)[a-e](?![a-z])/g,
];
const OTHER_WORK =
    /adab|shama|syama|kubra|mustadrak|marasil|tarikh|shar[ah]|syar[ah]|commentary|explan|fath|mukhta[sz]ar|summar|ringkasan|muqadd|intro|mua?llaq|ilal|musannaf|hisnul?|bulugh|riyadh?|mishkat/;

/** The names in one bracket, line or cell. Nothing when a word in it is not known. */
function latinNames(n: string, from: number, to: number, lead = false): Mention[] {
    let part = n.slice(from, to);
    if (/[?\u061F]/.test(part)) return [];
    const found = () => mentions(n.slice(0, from) + part, from, from + part.length);
    const work = OTHER_WORK.exec(part);
    if (work) {
        // Only when it is clear whose book it is.
        const all = found();
        const books = new Set(all.flatMap((m) => m.books));
        const only = (b: Book, other: string, title: RegExp): Mention[] =>
            books.size === 1 && books.has(b) && title.test(part) && known(part.replace(title, ' '), lead) ? [{ start: all[0].start, end: all[all.length - 1].end, books: [], other }] : [];
        return [
            ...only('bukhari', 'al-Adab al-Mufrad', /(?:al-)?adab\s*(?:al-|u?l-?\s*)?mufrad/),
            ...only('nasai', "an-Nasa'i's as-Sunan al-Kubra", /(?:as-)?(?:sunan\s+)?(?:al-)?kubra/),
        ];
    }
    for (const a of ASIDES) part = part.replace(a, (m) => ' '.repeat(m.length));
    return known(part, lead) ? found() : [];
}
function known(part: string, lead: boolean): boolean {
    const rest = part.replace(ANY, ' ').replace(/related\s+by/g, ' ');
    return (rest.match(/[a-z]+/g) ?? []).every((w) => NOTE_WORDS.has(w) || (lead && LEAD_WORDS.has(w)));
}

// ---------- which quote it belongs to ----------

/** How far after a quote its source may stand. A translation is often between them. */
const FAR_AFTER = 900;
const FAR_BEFORE = 400;
/** Words that may stand between a quote and its source */
const LIGHT = list(
    `الحديث حديث والحديث صحيح حسن وهو هو هذا وهذا الذي والذي وقد قد كما في وفي ورد جاء رواه رواها رواهما اخرجه اخرجها خرجه ورواه واخرجه و الامام المصدر مصدر سنن جامع مسند شريف نبوي
    التخريج تخريج الراوي متفق عليه رقم ثابت مشهور عند من كتاب الكتاب الدرجه صحه موجود مروي مذكور`
);
const ARABIC_WORD = /[\u0621-\u064A]+/g;
const OPENS_QUOTE = /[«"\u201C\u201E]/;
/** Ends of a note: the next item of a list, a heading, a line across, or a list item that is a quote */
const NEXT_ITEM = /\n\s*(?:[\d\u0660-\u0669]{1,3}\s*[.)-]\s|#|-{3,}|[-\u2022]\s*["\u201C])/;
/** "Muslim reported", "he said": from here on it is about the next quote */
const TURNS = new RegExp(`${AR(`[وف]?(?:${REPORTS}|قال|قالت)`)}`);
const BACK = new RegExp(`(?:${AR(`[وف]?${REPORTED_IT}`)}\\s+(?:الامام\\s+)?|[(\\[]\\s*|${AR('(?:المصدر|مصدر|التخريج|تخريج)')}\\s*:?\\s*(?:صحيح\\s+|سنن\\s+|جامع\\s+)?)$`);
/** "and in Sahih Muslim ..", "Muslim has ..": a new clause, which often leads into the next quote */
const CLAUSE = new RegExp(`${AR('(?:وفي|وعند|وجا|ومن|ولفظ|بلفظ|واخرجه|واخرج|ورواه|في\\s+حديث|حديث\\s+اخر|الحديث\\s+الاخر)')}`);
/** After a name on its own line: a number, a chapter, or the end. "Sahih al-Bukhari is .." is not a source. */
const AR_TAIL = /^\s*(?:$|[^\sء-ي]|(?:و|في\s+)?(?:كتاب|باب|رقم|برقم|حديث|صحيحه|سننه|جامعه|الحديث|ج|ص)(?![ء-ي])|في\s+(?:صحيحه|سننه|جامعه|كتاب))/;
/** Between two names of one list, these start something else. */
const LIST_STOPS = new RegExp(AR('[وف]?(?:له|شاهد|يشهد|الباب|ولفظ|لفظ|نقل|فيه)'));
/** An answer that goes on to another hadith, or that tells people where to look */
const MOVED_ON = /(?<![a-z])(?:also|another|other|second|similar|related|instead|better|topic|verify|verified|check|books|weak|fabricated|find|lain|serupa|palsu|lemah|semak|allah says)(?![a-z])/;

const lineEnd = (n: string, i: number) => {
    const k = n.indexOf('\n', i);
    return k < 0 ? n.length : k;
};

/** The bracket, cell, or line that holds the name at `at`, as [start, end) */
function piece(n: string, from: number, at: number, to: number): { start: number; end: number; bracket: boolean } | undefined {
    const before = n.slice(from, at);
    let depth = 0;
    for (let i = before.length - 1; i >= 0 && before[i] !== '\n'; i--) {
        if (/[)\]]/.test(before[i])) depth++;
        else if (/[(\[]/.test(before[i]) && --depth < 0) {
            let d = 1;
            for (let k = at; k < to && n[k] !== '\n'; k++) {
                if (/[(\[]/.test(n[k])) d++;
                else if (/[)\]]/.test(n[k]) && --d === 0) return { start: from + i + 1, end: k, bracket: true };
            }
            return undefined;
        }
    }
    let start = from;
    for (const m of before.matchAll(/[\n|"\u201D»\t]|[.!]\s+(?!\d)/g)) if (!/(?:no|h\.?r|nos)$/.test(before.slice(0, m.index))) start = from + m.index! + m[0].length;
    const stop = /[\n|\t]|\.(?:\s+(?!\d)|$)/.exec(n.slice(at, to));
    return { start, end: stop ? at + stop.index : to, bracket: false };
}

type Found = { list: Mention[]; end: number };

/** Only marks, spaces and list signs */
const BARE = /^[^a-z\u0621-\u064A]*$/;

/**
 * A name on a line of its own stands between two quotes. It belongs to the nearer one.
 * When both are as near, only the layout of the first quote can tell.
 */
function ofNext(n: string, e: number, start: number, end: number, stop: number, strong: boolean, headings: boolean): 'this' | 'next' | 'unclear' {
    const rest = n.slice(end, stop);
    if (!BARE.test(rest)) return 'this';
    if (/^[^\n]{0,4}:\s*[^\d\s]?/.test(rest) && /:/.test(rest)) return 'next';
    if (strong) return 'this';
    const above = n.slice(e, start).split('\n').length - 1;
    const below = rest.split('\n').length - 1;
    if (!above) return 'this';
    if (!below || headings) return 'next';
    if (/\n\s*[\d\u0660-\u0669]{1,3}\s*[.)-]/.test(rest)) return 'this';
    return above > below ? 'next' : above < below ? 'this' : 'unclear';
}

/** The source after a quote: from e, not further than `stop`, where the next quote starts. */
function sourceAfter(n: string, e: number, stop: number, more: boolean, headings: boolean): Found | undefined {
    let to = Math.min(stop, e + FAR_AFTER);
    const item = NEXT_ITEM.exec(n.slice(e, to));
    if (item) to = e + item.index;
    // A quote in a table has its source in the same row.
    const row = n.slice(n.lastIndexOf('\n', e - 1) + 1, e);
    if (/^\s*\|/.test(row)) to = Math.min(to, lineEnd(n, e));
    // "Narrator: .. | Scholar: .. | Source: .." is how dorar.net writes it.
    const dorar = /^[^\u0621-\u064A]*الراوي\s*:[^\n]*?المصدر\s*:([^|\n]*)/.exec(n.slice(e, to));
    if (dorar) {
        const b = e + dorar[0].length;
        const list = mentions(n, b - dorar[1].length, b);
        return list.length ? { list, end: b } : undefined;
    }
    const part = n.slice(e, to);
    const at = part.search(ANY);
    if (at < 0) return undefined;
    const isLatin = /[a-z]/.test(part[at]);
    const between = n.slice(e, e + at);
    if (isLatin) return latinAfter(n, e, e + at, to, stop, more, headings);

    const all = mentions(n, e, to);
    if (!all.length) return undefined;
    const [first] = all;
    const lead = n.slice(e, first.start);
    if ((lead.match(ARABIC_WORD) ?? []).some((w) => !LIGHT.has(w)) || /[a-z]/.test(between) || TURNS.test(lead)) return undefined;
    const newLine = lead.includes('\n');
    const both = /متفق/.test(n.slice(first.start, first.end));
    const back = BACK.test(lead) && !(newLine && new RegExp(`${REPORTED_IT}\\s+(?:الامام\\s+)?$`).test(lead));
    /** Do the words from i lead into the next quote, in one sentence? */
    const leads = (i: number) => more && stop - i < FAR_BEFORE && !/[\n]|\.\s/.test(n.slice(i, stop));
    if (leads(first.end) && (CLAUSE.test(lead) || /^ول/.test(n.slice(first.start, first.end)))) return undefined;
    if (newLine && !back && CLAUSE.test(lead)) return undefined;
    // A line with only "مسلم" can be a list of words.
    const line = n.slice(n.lastIndexOf('\n', first.start) + 1, lineEnd(n, first.end));
    if (newLine && !back && all.length === 1 && /^مسلم$/.test(n.slice(first.start, first.end)) && !/\d|صحيح/.test(line) && onlyNames(line)) return undefined;
    if (!back && !(both && !newLine)) {
        // "- Muslim: ..", "and in Sahih Muslim: ..": a label of the next quote
        const rest = n.slice(first.end, Math.min(lineEnd(n, first.end), first.end + 220));
        const colon = /:(?!\s*\d)/.exec(rest);
        if (colon) {
            const behind = n.slice(first.end + colon.index + 1);
            if (OPENS_QUOTE.test(behind.slice(0, 120)) || (more && stop - first.end < FAR_BEFORE)) return undefined;
        }
    }
    const out = [first];
    for (const m of all.slice(1)) {
        const gap = n.slice(out[out.length - 1].end, m.start);
        if (gap.length > 160 || (OPENS_QUOTE.test(gap) && !JOINS.test(gap.replace(/["«»\u201C\u201D]/g, ' '))) || TURNS.test(gap) || LIST_STOPS.test(gap) || /[^\d]\.\s+[^\d(]/.test(gap) || /\n/.test(gap)) break;
        if (leads(m.end) && (CLAUSE.test(gap) || /^\s*(?:بلفظ|ولفظه)/.test(n.slice(m.end)) || /^ول/.test(n.slice(m.start, m.end)))) break;
        // "(رواه البخاري)، وفي مسلم: «next»"
        const rest = n.slice(m.end, stop);
        if (more && BARE.test(rest) && rest.includes(':') && /[)\]]|(?<![\u0621-\u064A])(?:في|عند)(?![\u0621-\u064A])/.test(gap)) break;
        out.push(m);
    }
    const end = out[out.length - 1].end;
    if (!back && !both && !AR_TAIL.test(n.slice(end, lineEnd(n, end)))) return undefined;
    if (more) {
        const eol = lineEnd(n, end);
        const whose = ofNext(n, e, first.start, Math.min(stop, BARE.test(n.slice(end, stop)) ? end : eol), stop, back || both, headings);
        if (whose !== 'this') return whose === 'unclear' ? { list: [], end: eol } : undefined;
    }
    return { list: out, end };
}

/** The same for a name in English or Malay letters. */
function latinAfter(n: string, e: number, at: number, to: number, stop: number, more: boolean, headings: boolean): Found | undefined {
    const p = piece(n, e, at, to);
    if (!p) return undefined;
    // Between them there may be one translation, but not a second hadith or advice.
    const between = n.slice(e, p.start);
    const marks = between.replace(/^\s*["\u201D»]/, '');
    if ((marks.match(/"/g) ?? []).length > 2 || (marks.match(/\u201C/g) ?? []).length > 1) return undefined;
    if (MOVED_ON.test(marks.replace(/["\u201C][^"\u201D]*["\u201D]/g, ' '))) return undefined;
    if ((between.match(ARABIC_WORD) ?? []).some((w) => !LIGHT.has(w))) return undefined;
    // "The version in brackets (Sahih Muslim 5) says .."
    if (p.bracket && !/^[)\]]\s*(?:$|[^\sa-z])/.test(n.slice(p.end)) && !/^[)\]][^\S\n]*(?:\n|$)/.test(n.slice(p.end))) return undefined;
    const names = latinNames(n, p.start, p.end);
    if (!names.length) return undefined;
    const text = n.slice(p.start, p.end);
    const strong = p.bracket || /(?<![a-z])(?:source|sumber|reference|rujukan|reported|narrated|recorded|riwayat|diriwayatkan|h\.?r\.?)(?![a-z])/.test(text) || /^\s*[\u2014]/.test(text);
    // "Muslim" or "Ahmad" alone on a line can be a word, a heading or a signature.
    if (!strong && names.every((m) => WEAK.test(n.slice(m.start, m.end))) && !/\d|sahih|shahih|saheeh|musnad/.test(text) && !/\|/.test(n.slice(p.start - 1, p.start))) return undefined;
    // "Muslim: a person who .."
    if (!strong && /:\s*[^\d\s]/.test(text.slice(names[names.length - 1].end - p.start))) return undefined;
    if (more) {
        const whose = ofNext(n, e, p.start, p.end + (p.bracket ? 1 : 0), stop, strong, headings);
        if (whose !== 'this') return whose === 'unclear' ? { list: [], end: p.end } : undefined;
    }
    return { list: names, end: p.end };
}
const WEAK = /^(?:muslim|ahm[ae]d|mali[kc]|hakim)$/;

/** The source in the words that lead into a quote: from `prev`, the end of what belongs to the quote before. */
function sourceBefore(n: string, prev: number, s: number): { list: Mention[]; heading: boolean } | undefined {
    const from = Math.max(prev, s - FAR_BEFORE);
    const lead = n.slice(from, s).replace(/[\s>"«\u201C\u201E(\[{|\u2013\u2014-]+$/, '');
    if (!lead.trim()) return undefined;
    const lines = lead.split('\n');
    // The line of the quote, and up to two above it that end with a colon
    let first = lines.length - 1;
    const open = n.slice(from + lead.length, s).includes('\n');
    const own = lines[first];
    const label = /[:،,]\s*$/.test(own) || /الراوي\s*:.*المصدر\s*:/.test(own);
    if (open && !label && !onlyNames(own)) return undefined;
    const table = /^\s*\|/.test(own) && first > 0;
    for (let up = first - 1, seen = 0; !table && up >= 0 && seen < 2; up--) {
        if (!lines[up].trim()) continue;
        if (!/:\s*$/.test(lines[up])) break;
        first = up;
        seen++;
    }
    let start = from + lines.slice(0, first).join('\n').length + (first ? 1 : 0);
    const end = from + lead.length;
    // Only the last sentence leads into the quote. In a table, only the cell beside it.
    let lastBreak = table ? n.lastIndexOf('|', end - 1) + 1 : 0;
    for (const m of n.slice(start, end).matchAll(/(?:[!?\u061F»\u201D]|(?<!(?:^|[^a-z])(?:hr|h\.r|no|nos|b))(?<!\d)\.)\s+/g)) {
        const next = start + m.index! + m[0].length;
        if (next < end) lastBreak = Math.max(lastBreak, next);
    }
    start = Math.max(start, lastBreak);
    const cell = n.slice(start, end);
    if (table && !onlyNames(cell)) return undefined;
    const heading = table || (open && !label);

    const at = cell.search(ANY);
    if (at < 0) return undefined;
    if (/[a-z]/.test(cell[at])) {
        // "Hadith on intention (Sahih al-Bukhari 1):"
        const bracket = /[(\[]([^()\[\]]*)[)\]]\s*:?$/.exec(cell);
        const inside = bracket && start + bracket.index + 1;
        let names = latinNames(n, start, end, true);
        if (!names.length && inside) names = latinNames(n, inside, inside + bracket[1].length).filter((m) => !WEAK.test(n.slice(m.start, m.end)) || /\d|sahih|shahih/.test(bracket[1]));
        if (heading && !table && names.every((m) => WEAK.test(n.slice(m.start, m.end))) && !/\d|sahih|shahih|saheeh|musnad/.test(cell)) return undefined;
        // "Bukhari" in running words needs "in", "by" or a verb. A label has only names.
        const says = /(?<![a-z])(?:in|from|by|narrat\w*|report\w*|record\w*|relat\w*|according|hadith|hadis|h\.?r\.?|dalam|riwayat|meriwayatkan|diriwayatkan|oleh|daripada|menurut|says|states|mentions)(?![a-z])/;
        if (!names.length || (!inside && !onlyNames(cell) && !says.test(cell))) return undefined;
        return { list: names, heading };
    }
    const all = mentions(n, start, end);
    const out = all.filter((m, i) => {
        const before = n.slice(start, m.start);
        return (
            /^[\s\d.)#-]*(?:[وف]?(?:صحيح|سنن|جامع|الامام)\s+)*$/.test(before) ||
            (SHOWS_BOOK.test(before) && !/(?<![\u0621-\u064A])الامام\s+$/.test(before.replace(new RegExp(`${AR(`[وف]?(?:${REPORTED_IT}|${REPORTS}|${TITLE})`)}\\s+الامام\\s+$`), ''))) ||
            /متفق/.test(n.slice(m.start, m.end)) ||
            // "and Muslim has: .."
            (/^ول/.test(n.slice(m.start, m.end)) && !before.trim()) ||
            /[([]\s*(?:(?:صحيح|سنن|جامع|الامام)\s+)*$/.test(before) ||
            (i > 0 && JOINS.test(n.slice(all[i - 1].end, m.start)))
        );
    });
    return out.length ? { list: out, heading } : undefined;
}

/** A line such as "Sahih al-Bukhari 1", with nothing else in it */
function onlyNames(line: string): boolean {
    return line.search(ANY) >= 0 && !DENIED.test(line.slice(line.search(ANY))) && JOINS.test(line.replace(ANY, ' ').replace(/[|\u2013\u2014-]/g, ' '));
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
    let headings = false;
    return places.map(({ s, e }, k) => {
        const lead = sourceBefore(n, Math.max(used, k ? places[k - 1].e : 0), s);
        const before = lead?.list ?? [];
        // The first quote shows if this answer puts the source above each quote.
        if (!k) headings = !!lead?.heading;
        const stop = places[k + 1]?.s ?? n.length;
        const after = sourceAfter(n, e, stop, k + 1 < places.length, headings);
        used = after?.end ?? e;
        const names = [...before, ...(after?.list ?? [])];
        if (!names.length) return undefined;
        const from = before[0]?.start ?? e;
        const tail = after ? Math.min(stop, after.end + 60) : s;
        const note = before.length ? `${n.slice(Math.max(0, from - 30), s)}\n` : '';
        const line = after ? n.slice(e, tail).split('\n').slice(0, n.slice(e, after.end).split('\n').length).join('\n') : '';
        return { ...named(n, names, 0, 0)!, meaning: MEANING.test(note + line) };
    });
}
