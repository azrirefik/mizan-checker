import { SURAH_NAMES } from '../validator';
import { words, type Word } from './words';

// People put words around a hadith: "Abu Hurayra said that the Prophet said",
// and "reported by al-Bukhari". These are not the hadith. This file finds them.
// It only accepts words it knows. Any other word stops it, so changed words of
// the hadith itself are never set aside as an introduction.

const set = (s: string) => new Set(s.trim().split(/\s+/));
const phrases = (list: string[]) => list.map((s) => s.split(' '));

const SAID = set('قال قالت قالا قالوا يقول تقول يقولون');
const LINK = set(`حدثنا حدثني حدثه حدثهم اخبرنا اخبرني اخبره انبانا انباني سمعت سمع سمعنا سمعه عن ان انه انها انهما
    روي يروي رويت يحدث تحدث يرويه مرفوعا`);
/** Who said it. The longest is tried first. Only read as the speaker after "said", "that" or "from". */
const SPEAKER = phrases([
    'سيدنا محمد رسول الله', 'نبينا محمد رسول الله', 'رسول الله محمد', 'سيدنا رسول الله', 'نبينا محمد', 'سيدنا محمد', 'النبي محمد',
    'النبي الكريم', 'الرسول الكريم', 'رسول الله', 'نبي الله', 'النبي', 'الرسول', 'المصطفي', 'عليه الصلاه والسلام', 'عليه السلام',
]);
const PEACE = phrases(['عليه الصلاه والسلام', 'عليه السلام', 'عليها السلام', 'عليهم السلام', 'عليه افضل الصلاه والسلام', 'عليه افضل الصلاه واتم التسليم']);
/** Is this only "peace be upon him"? In brackets, it is no quote. */
export const isPeace = (list: Word[]): boolean => list.length > 0 && phrase(list, 0, PEACE) === list.length;
/** "to him", only after "said" */
const TO = set('له لها لهم لهما لهن لي لنا');
/** Only after "said" */
const GOD = phrases(
    ['الله', 'ربنا', 'ربكم', 'المولي', 'الحق', 'رب العزه', 'رب العالمين']
        .flatMap((w) => [`${w} سبحانه وتعالي`, `${w} تبارك وتعالي`, `${w} جل وعلا`, `${w} جل جلاله`, `${w} تعالي`, `${w} سبحانه`, w])
        .concat(['سبحانه وتعالي', 'تبارك وتعالي', 'تعالي', 'سبحانه', 'جل وعلا'])
);
const THAT = set('ان لان');
/** "in His noble Book", "in the Quran", after the words above */
const BOOK = set('كتابه كتاب الكتاب محكم القران التنزيل تنزيله اياته سوره الكريم العزيز المجيد العظيم الحكيم المبين');
/** Words of an answer that leads up to a hadith */
const PROSE = set(`في الحديث الشريف حديث النبوي القدسي الصحيح صحيح ورد جاء ثبت قد وقد كما لقد هذا هو نص رضي الله عنه
    البخاري مسلم الصحيحين الترمذي النسائي داود ماجه احمد الامام اخرج`);
const NAMES = set(`ابي ابو ابا ابن بن بنت ام امير المومنين عبد الله هريره عائشه عايشه انس مالك عمر الخطاب عباس عثمان عفان علي طالب بكر الصديق
    جابر سعيد الخدري مسعود عمرو العاص موسي الاشعري ذر الغفاري الدرداء الدردا معاذ جبل سلمه سلمان الفارسي حذيفه اليمان البراء البرا عازب
    النعمان بشير ثوبان عقبه عامر زيد ثابت ارقم سهل سعد وقاص الساعدي المغيره شعبه بريده بلال ابيه جده اسامه عمران حصين تميم الداري
    العرباض ساريه ايوب الانصاري امامه الباهلي قتاده حفصه ميمونه عنه عنها عنهما`);

/** Words that stand before a name: "the noble companion", "the mother of the believers" */
const TITLES = set('الصحابي الصحابيه الجليل الجليله السيده السيد سيدنا سيدتنا الامام الخليفه امير ام المومنين راوي رواه عن');

/** In the set, with or without a leading "and" or "so" */
const base = (w: string, s: Set<string>) => s.has(w) || (/^[وف]/.test(w) && s.has(w.slice(1)));
const phrase = (list: Word[], i: number, all: string[][]) => all.find((p) => p.every((w, k) => list[i + k]?.w === w))?.length ?? 0;

type IsName = (w: string) => boolean;

/** Read an introduction from the first word on. `to` is the first word that is not part of it. */
function read(list: Word[], isName: IsName): { heads: number[]; to: number; god: boolean } {
    const out = new Set<number>();
    let god = false;
    let i = 0;
    let after: '' | 'said' | 'link' = '';
    while (i < list.length) {
        const w = list[i].w;
        if (base(w, SAID)) {
            after = 'said';
            out.add(++i);
            if (i < list.length && TO.has(list[i].w)) out.add(++i);
            continue;
        }
        // "Allah says", and "His word"
        const first = after ? 0 : phrase(list, i, GOD);
        // Not "O Messenger of Allah. He said": the word Allah alone needs "that" before it.
        if (first && i + first < list.length && base(list[i + first].w, SAID) && (first > 1 || w !== 'الله' || (i > 0 && base(list[i - 1].w, THAT)))) {
            god = true;
            i += first;
            continue;
        }
        if (/^[ولفب]?قوله$/.test(w) && i + 1 < list.length && phrase(list, i + 1, GOD)) {
            after = 'said';
            i++;
            continue;
        }
        const speaker = after && phrase(list, i, SPEAKER);
        const who = speaker || (after === 'said' && phrase(list, i, GOD)) || 0;
        if (who) {
            god = !speaker;
            i += who;
            if (god && list[i]?.w === 'في' && BOOK.has(list[i + 1]?.w)) {
                i++;
                while (i < list.length && BOOK.has(list[i].w)) i++;
                // The name of the sura: "al-Baqara", "Al Imran"
                if (list[i - 1].w === 'سوره') i += list[i]?.w === 'ال' ? 2 : 1;
                i = Math.min(i, list.length);
            }
            out.add(i);
        } else if (base(w, LINK)) {
            after = 'link';
            i++;
        } else if (NAMES.has(w) || base(w, PROSE) || isName(w)) i++;
        else break;
    }
    return { heads: [...out], to: i, god };
}

/**
 * Places where the hadith may start, after an introduction or a chain of
 * narrators, in order. A place is the index of the first word after it.
 */
export function starts(list: Word[], isName: IsName): number[] {
    return read(list, isName).heads;
}

/** Longest introduction looked for before a quote, in words */
const MAX_INTRO = 40;

/** The introduction that ends where a quote starts. `list` holds the words before the quote. */
export function introduction(list: Word[], isName: IsName): { words: string[]; god: boolean } {
    const near = list.slice(-MAX_INTRO);
    for (let i = 0; i < near.length; i++) {
        const part = near.slice(i);
        const { to, god } = read(part, isName);
        if (to === part.length) return { words: part.map((x) => x.w), god };
    }
    return { words: [], god: false };
}

const SPEAKER_WORDS = new Set([...SPEAKER, ...GOD].flat());
/** A longer list of names can be a saying: "the noble, son of the noble, ... Yusuf, son of Yaqub" (Bukhari 4688). */
const MAX_ONLY_NAME = 8;
/** Is this only the name of a narrator, such as "Umar ibn al-Khattab"? Thousands of hadiths have it, and it is not a saying. */
export const onlyName = (list: Word[], isName: IsName): boolean =>
    list.length <= MAX_ONLY_NAME &&
    list.some((x) => x.w !== 'الله' && x.w !== 'عبد' && (NAMES.has(x.w) || isName(x.w))) && list.every((x, i) => base(x.w, NAMES) || isName(x.w) || TITLES.has(x.w) || (i > 0 && NISBA.test(x.w)));

/** Does the text end with the Prophet or Allah as the speaker: "... from the words of the Prophet"? Then a saying comes next. */
export function endsWithSpeaker(list: Word[]): boolean {
    let n = list.length;
    while (n > 0 && (base(list[n - 1].w, SAID) || THAT.has(list[n - 1].w) || list[n - 1].w === 'انه')) n--;
    const said = n < list.length && base(list[list.length - 1].w, SAID);
    return [...SPEAKER, ...GOD].some((p) => {
        const before = list[n - p.length - 1]?.w ?? '';
        return p.every((w, k) => list[n - p.length + k]?.w === w) && (said || base(before, SAID) || /^[وفبكل]?(قول|حديث)$/.test(before));
    });
}

/** "The hadith:", "Text of the hadith:", "The first hadith:". Not "Meaning of the hadith:" */
export const isHadithLabel = (list: Word[]): boolean => list.length > 0 && list.length < 4 && !phrase(list, 0, COMMENT) && list.some((x) => /^(ال)?(حديث|متن)$/.test(x.w)) && !list.some((x) => base(x.w, SAID) || base(x.w, REPORTED));

const LABEL = phrases(['حديث نبوي شريف', 'الحديث النبوي الشريف', 'حديث شريف', 'الحديث الشريف', 'حديث نبوي', 'الحديث النبوي', 'حديث قدسي', 'الحديث القدسي', 'حديث اليوم', 'حديث صحيح']);
const OF_THE_PROPHET = phrases(['من هدي', 'من اقوال', 'من احاديث', 'من كلام', 'من وصايا', 'من جوامع كلم', 'من مشكاه']);
/** Words of a label at the start of a line, with no colon after them: "Noble hadith 🌹 ...", "From the sayings of the Prophet" */
export const leadingLabel = (list: Word[]): number => {
    const of = phrase(list, 0, OF_THE_PROPHET);
    const who = of && phrase(list, of, SPEAKER);
    return who ? of + who : phrase(list, 0, LABEL);
};
/** "... which is in Sahih al-Bukhari" is one sentence. */
const BEFORE_BOOK = set('في وفي من ومن كتاب هو انه هذا وهذا وهو');
const ENDS = phrases(['حديث صحيح', 'حديث حسن', 'حديث حسن صحيح', 'صحيح البخاري', 'صحيح مسلم', 'صدق رسول الله', 'صدق الرسول الكريم', 'صدق الرسول', 'صدق الله العظيم', 'صدق الله العلي العظيم']);
/** Do words from i to the end only name the source or the grade, or close the hadith: "The Messenger of Allah has spoken the truth"? */
export const isEnd = (list: Word[], i: number): boolean => !BEFORE_BOOK.has(list[i - 1]?.w) && ENDS.some((p) => i + p.length === list.length && p.every((w, k) => list[i + k].w === w));

/** Greetings and closing words of an answer */
const GREETING = phrases([
    'بسم الله الرحمن الرحيم', 'السلام عليكم', 'السلام عليكم ورحمه الله', 'السلام عليكم ورحمه الله وبركاته', 'وعليكم السلام', 'وعليكم السلام ورحمه الله', 'وعليكم السلام ورحمه الله وبركاته',
    'صلي الله علي نبينا محمد', 'وصلي الله علي نبينا محمد', 'صلي الله علي نبينا محمد وعلي اله وصحبه وسلم', 'وصلي الله علي نبينا محمد وعلي اله وصحبه وسلم', 'وصلي الله وسلم علي نبينا محمد وعلي اله وصحبه اجمعين',
    'صدق رسول الله', 'صدق الله العظيم', 'صدق الله العلي العظيم', 'صباح الخير', 'صباح النور', 'مساء الخير', 'مساء النور', 'جمعه مباركه', 'جمعه طيبه', 'رمضان كريم', 'رمضان مبارك',
    'عيد مبارك', 'عيدكم مبارك', 'عيد سعيد', 'امين', 'اللهم امين', 'امين يا رب', 'امين يا رب العالمين', 'جزاك الله خيرا', 'جزاكم الله خيرا', 'وجزاك الله خيرا', 'بارك الله فيك', 'بارك الله فيكم', 'وبارك الله فيك',
]);
const HEADING = phrases(['حديث عن', 'حديث في', 'احاديث عن', 'احاديث في', 'اليك', 'اليكم', 'فيما يلي']);
/** "A hadith about character", "Here are some hadiths" */
export const isHeading = (list: Word[]): boolean => phrase(list, 0, HEADING) > 0 && list.length < 10;
export const isGreeting = (list: Word[]): boolean => GREETING.some((p) => p.length === list.length && p.every((w, k) => list[k].w === w));

/** Could this word belong to an introduction? Then it says little about which hadith a text is. */
export const isFrameWord = (w: string): boolean => base(w, SAID) || base(w, LINK) || base(w, PROSE) || NAMES.has(w) || SPEAKER_WORDS.has(w) || TO.has(w);

/** Words that start the comment of an answer, not a hadith. */
const COMMENT = phrases([
    'هذا الحديث', 'وهذا الحديث', 'هذا حديث', 'وهذا حديث', 'وهو حديث', 'فهذا الحديث', 'وهو يدل', 'وهذا يدل', 'يدل', 'ويدل', 'وهذا', 'وهذه', 'وهذان', 'معني', 'ومعني', 'المعني', 'والمعني',
    'معناه', 'ومعناه', 'وفي هذا', 'في هذا الحديث', 'وفي الحديث', 'شرح', 'الشرح', 'المصدر', 'الراوي', 'الدرجه', 'درجه', 'حكم', 'الحكم', 'التخريج', 'تخريج', 'الفوايد', 'الفايده',
    'من فوايد', 'ملاحظه', 'ملحوظه', 'والله اعلم', 'اي ان', 'يعني', 'يبين', 'ويبين', 'يستفاد', 'ويستفاد', 'وفي روايه', 'وفي لفظ', 'روايه', 'ولفظه', 'او كما قال',
]);
const FROM = set('عن روي');
/** The few that can also follow a hadith with no full stop between them */
const COMMENT_INSIDE = phrases(['وهذا الحديث', 'وهذا حديث', 'وهو حديث', 'وهو يدل', 'وهذا يدل', 'وهذا', 'وهذه', 'والله اعلم', 'وفي هذا الحديث', 'وفي روايه', 'وفي لفظ', 'او كما قال']);
/** Is word i the start of a comment, or of a source note? */
export const startsComment = (list: Word[], i: number): boolean =>
    phrase(list, i, i ? COMMENT_INSIDE : COMMENT) > 0 || (base(list[i].w, REPORTED) && (i + 1 >= list.length || BOOKS.has(list[i + 1].w))) || (list[i].w === 'متفق' && list[i + 1]?.w === 'عليه');
/** Book names and gradings stand alone after a hadith: "Sahih al-Bukhari". */
export const isBookName = (list: Word[], i: number): boolean => phrase(list, i, BOOK_NAME) > 0;
/** Does an introduction start here: "and he said", "and from Anas"? */
export const startsIntro = (list: Word[], i: number): boolean => base(list[i].w, SAID) || base(list[i].w, FROM);

/** Does a chain of narrators stand in these words, or start them? */
export const hasChain = (list: Word[]): boolean => list.some((x) => base(x.w, TOLD)) || (list.length > 0 && base(list[0].w, FROM_WHOM));

/** Longest chain looked for before a saying, in words */
const MAX_CHAIN = 80;

/** Where a chain of narrators at the start of the text ends, at a pause. 0 when there is none. */
export function chainEnd(text: string, list: Word[], isName: IsName): number {
    if (!list.slice(0, MAX_CHAIN).some((x) => base(x.w, TOLD))) return 0;
    for (let k = Math.min(list.length - 1, MAX_CHAIN); k >= 3; k--)
        if (/[^\s\u064B-\u0652\u0640*_]|\n/.test(text.slice(list[k - 1].end, list[k].start)) && onlyNarrators(list.slice(0, k), isName) === 'chain') return k;
    return 0;
}

const REPORTED = set('رواه اخرجه خرجه رواهما اخرجهما رواها اخرجها');
const BOOKS = set(`البخاري مسلم الشيخان الشيخين الامام احمد ابو ابي ابن الترمذي النسائي النسايي مالك الطبراني البيهقي الحاكم الدارقطني الدارمي
    الجماعه الخمسه السته اهل اصحاب الاربعه البزار في`);
const BOOK_NAME = phrases([
    'صحيح البخاري', 'صحيح مسلم', 'سنن ابي', 'سنن ابن', 'سنن الترمذي', 'سنن النسائي', 'سنن النسايي', 'جامع الترمذي', 'مسند احمد', 'مسند الامام',
    'البخاري', 'مسلم', 'الترمذي', 'النسائي', 'النسايي', 'متفق عليه', 'حديث صحيح', 'حديث حسن', 'حديث ضعيف', 'حديث متفق',
]);
const SURAH = SURAH_NAMES.map((n) => words(n).map((x) => x.w)).sort((a, b) => b.length - a.length);
const VERSE = /^(ال)?اي(ه|ات)$/;
/** Where the name of a surah ends that starts at word i: "surah al-Baqara", "al-Baqara, verse". 0 when there is none. */
function surahEnd(list: Word[], i: number): number {
    if (list[i]?.w === 'من') i++;
    if (list[i]?.w === 'سوره') i++;
    const n = phrase(list, i, SURAH);
    return n && i + n + (VERSE.test(list[i + n]?.w ?? '') ? 1 : 0);
}
/** Is this only "surah al-Baqara"? */
export const isSurah = (list: Word[]): boolean => list.length > 1 && surahEnd(list, 0) === list.length && list.some((x) => x.w === 'سوره');
/**
 * Where the source of a verse ends that starts at word i: "surah al-Baqara", "[al-Baqara: 153]", "(al-Baqara)" at the end.
 * 0 when there is none. "(ص)" after the name of the Prophet is a blessing, and "(محمد)" a name, so these need a number.
 */
export function surahNote(text: string, list: Word[], i: number): number {
    const to = surahEnd(list, i);
    if (!to || !/[([{]\s*$/.test(text.slice(0, list[i].start))) return 0;
    const after = /^[^)\]}\n]*/.exec(text.slice(list[to - 1].end))![0];
    const only = !words(after).length;
    return only && (/[\d٠-٩]/.test(after) || list.slice(i, to).some((x) => x.w === 'سوره') || (to === list.length && list[i].w.startsWith('ال'))) ? to : 0;
}
/** Is there nothing more from word i on than "God the Almighty has spoken the truth", or one or two words? */
const closes = (list: Word[], i: number): boolean => list.length - i < (list[i]?.w === 'صدق' && isEnd(list, i) ? 6 : 3);
// Bracket, dash (hyphen, en dash, em dash), full stop or new line
const BREAK = /[([{\-\u2013\u2014.\n]/;

/** Index of the first word of a closing source note, such as "reported by al-Bukhari". list.length if none. */
export function sourceNote(text: string, list: Word[]): number {
    for (let i = 1; i < list.length; i++) {
        const next = list[i + 1]?.w ?? '';
        if (base(list[i].w, REPORTED) && BOOKS.has(next)) return i;
        if (list[i].w === 'متفق' && next === 'عليه') return i;
        // The source of a verse, at the end of the text: "... [al-Baqara: 153]". With more text after it, it ends only its own verse.
        if (list[i].w === 'صدق' && closes(list, i)) return i;
        const note = surahNote(text, list, i);
        if (note && closes(list, note)) return i;
        // A bare book name counts only behind a bracket, dash, full stop or new line.
        if (phrase(list, i, BOOK_NAME) && BREAK.test(text.slice(list[i - 1].end, list[i].start))) return i;
    }
    return list.length;
}

// ---------- only a chain of narrators ----------

const TOLD = set('حدثنا حدثني حدثتنا حدثتني حدثه حدثهم حدثها حدثناه حدث اخبرنا اخبرني اخبرتنا اخبرتني اخبره اخبرهم اخبرها اخبرناه اخبرنيه حدثنيه اخبرته حدثته انبانا انباني انباه ثنا');
const FROM_WHOM = set('عن');
/** The next word can only be a name */
const OPENS_NAME = set('عن بن ابن بنت ابنه ابي ابو ابا ام عبد مولي اخي اخو سمعت سمع يعني');
/** Other words between the names of a chain */
const IN_CHAIN = set(`هو وهو يعني جميعا كلاهما كلهم قالا ذكر ذكره يذكر يخبر يخبره يحدثه يحدثنا قراءه عليه وانا اسمع اللفظ له لفظ لفظه بهذا الاسناد باسناده
    مثله نحوه بمثله بنحوه معناه بمعناه قرات علي اجازه املاء ح غير واحد رجل زوج النبي صاحب مره اخري ايضا قري بلغني زعم كتب اليه الي او في اصل امه اباه اباها بمكه بالكوفه بالبصره بالمدينه`);
const NISBA = /^ال.{2,}[يه]$/;
/** Words before "from" or "about" that are never part of a name */
const NOT_NAME = set('نهي ينهي نهانا نهاني نهينا سال سالت سالنا سالته سيل يسال كان كانت كنا كنت');
/** Longest name between two links, in words */
const MAX_NAME = 9;
/** Largest share of words that are not known, in a chain that stops before the saying */
const MAX_OTHER = 0.2;

/**
 * Does this text hold nothing but an introduction or a chain of narrators?
 * Thousands of hadiths share those words, so they say nothing about the saying
 * that should come next. 'chain' when narrators are named, else 'intro'.
 * A word that is not known here is enough to say no. Only when the text stops at
 * "he said" or "the Prophet", so that nothing was said yet, may there be a few.
 */
export function onlyNarrators(list: Word[], isName: IsName): 'chain' | 'intro' | undefined {
    if (!list.length) return undefined;
    // فأخبرني is mostly "so tell me", which is part of a hadith.
    const told = (w: string) => w[0] !== 'ف' && base(w, TOLD);
    if (onlyName(list, isName)) return 'chain';
    if (starts(list, isName).includes(list.length)) return list.some((x) => told(x.w) || base(x.w, FROM_WHOM)) ? 'chain' : 'intro';
    if (!list.some((x) => told(x.w))) {
        // "From Nafi, from Ibn Umar". But "from the road" is part of a hadith, so here every word must be a known name.
        const sure = (w: string) => base(w, NAMES) || base(w, LINK) || base(w, SAID) || base(w, PROSE) || isName(w);
        const from = list.findIndex((x) => base(x.w, FROM_WHOM));
        return from >= 0 && list.slice(0, from).every((x) => x.w !== 'ان' && (base(x.w, LINK) || base(x.w, PROSE))) && list.every((x) => sure(x.w)) ? 'chain' : undefined;
    }
    // "O Muhammad, tell me about" is not a chain.
    const first = list.findIndex((x) => told(x.w));
    if (list.slice(0, first).some((x) => x.w === 'يا')) return undefined;
    const link = (i: number) => i < list.length && (told(list[i].w) || base(list[i].w, FROM_WHOM));
    const isKnown = (w: string) => base(w, NAMES) || base(w, PROSE) || base(w, OPENS_NAME) || base(w, IN_CHAIN) || isName(w) || (w[0] === 'و' && isName(w.slice(1))) || NISBA.test(w);
    let speakerNext = false;
    /** "The Prophet said" was just read. What follows is the saying. */
    let saying = false;
    /** The word before this one was a name */
    let name = false;
    let other = 0;
    for (let i = 0; i < list.length; ) {
        const w = list[i].w;
        const speaker = phrase(list, i, SPEAKER);
        if (speaker && (speakerNext || i + speaker === list.length)) {
            saying = i > 0 && base(list[i - 1].w, SAID);
            i += speaker;
            if (i < list.length && base(list[i].w, SAID)) {
                saying = true;
                i++;
            }
            speakerNext = name = false;
            continue;
        }
        speakerNext = base(w, SAID) || base(w, LINK) || told(w);
        // Even a word that looks like a name: "The Prophet said: the cow is for seven".
        if (saying && !speakerNext && !link(i) && !base(w, IN_CHAIN)) return undefined;
        if (link(i)) {
            // The words between two links are a name, even one that is not known.
            let j = i + 1;
            while (j < list.length && !link(j) && !base(list[j].w, SAID) && !base(list[j].w, LINK) && !base(list[j].w, NOT_NAME) && j - i <= MAX_NAME) j++;
            if ((link(j) || (j < list.length && base(list[j].w, SAID) && link(j + 1))) && !phrase(list, i + 1, SPEAKER)) {
                i = j;
                name = false;
                continue;
            }
        }
        const known = speakerNext || (i > 0 && (base(list[i - 1].w, OPENS_NAME) || told(list[i - 1].w))) || isKnown(w) || (i + 1 < list.length && told(list[i + 1].w));
        // A trade or a nickname after a name: "Khalid al-Qattan"
        const title = !known && name && w.startsWith('ال');
        name = known && !speakerNext;
        if (!known && !title) other++;
        saying = false;
        i++;
    }
    const n = list.length;
    if (!other) return 'chain';
    const before = (k: number) => k >= 0 && (base(list[k].w, SAID) || base(list[k].w, LINK) || base(list[k].w, NOT_NAME));
    const ends = base(list[n - 1].w, SAID) || SPEAKER.some((p) => p.every((w, k) => list[n - p.length + k]?.w === w) && before(n - p.length - 1));
    return ends && other <= Math.max(2, n * MAX_OTHER) ? 'chain' : undefined;
}
