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
    extractArabicSegments, cleanQuranInput,
    otherLanguages,
} from './normalizer';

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
export function verseLookupKey(text: string): string {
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

// One word, more than one spelling: the mushaf, modern books, keyboards and AI models do not write all words the same way.
// Each rule joins spellings of the same word only. docs/index.html and api/main.py have the same rules,
// and test-data/real-verses.json has the cases.
const SPELLINGS: Array<[RegExp, string]> = (
    [
        ['[ؤئ](?=و)', 'ء'], // جاؤوا, رؤوف, مسؤول, يشاؤون
        ['سموات', 'سماوات'],
        ['الرحمان', 'الرحمن'],
        ['(?<=[إا])سحق>', 'سحاق'],
        ['(?<=[إا])سمعيل', 'سماعيل'],
        ['(?<=[إا])بره(?:ي)?م>', 'براهيم'],
        ['دا(?:وو|ءو|ؤ)د>', 'داود'],
        ['<([وفلب]*)هرون>', '$1هارون'],
        ['<([وفلب]*)سليمن>', '$1سليمان'],
        ['<[أء][إئء](?=[ء-ي])', 'أئ'], // أإذا, ءإذا
        ['<ءأ', 'أأ'],
        ['ئ>', 'يء'], // شئ, يضئ
        ['ييء>', 'يء'], // السيئ
        ['مئ(?=ة>|تين>)', 'مائ'],
        ['<ابن(?= مريم>)', 'بن'],
        ['<([وفبكل]*(?:ال)?(?:رحم|نعم|امر[أا]|سن|لعن|شجر|بقي|قر|فطر|جن|معصي|ابن))ت(?= (?:الله|ربك?|نوح|لوط|فرعون|العزيز|عمران|الزقوم|ال[أا]ولين|عين|نعيم|الرسول)>)', '$1ة'],
        ['<([وفبكل]*)الزنى>', '$1الزنا'],
        ['(يا ?(?:ويلت|حسرت|[أا]سف))ى>', '$1ا'],
        ['سوأ(?=[ةت])', 'سوء'],
        ['<([ولف]*[ينأ]ح)ي>', '$1يي'],
        ['<([وفبكل]*)اليل>', '$1الليل'],
        ['(صل|زك|حي)وة>', '$1اة'],
        ['<([وفبكل]*)الربوا>', '$1الربا'],
    ] as Array<[string, string]>
).map(([from, to]) => [new RegExp(from.replace(/^</, '(?<![ء-ي])').replace(/>/g, '(?![ء-ي])'), 'g'), to]);

/** The lookup key after the spellings of one word are joined */
export function spellingKey(text: string): string {
    let s = text.normalize('NFKC').replace(/[\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u200c-\u200f\u061c]/g, '').replace(/ٱ/g, 'ا');
    for (const [from, to] of SPELLINGS) s = s.replace(from, to);
    return verseLookupKey(s);
}

/** How many letters are different between two words. Stops at 2. */
function lettersApart(a: string, b: string): number {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > 1) return 2;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    const [x, y] = [a.slice(i), b.slice(i)];
    return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) ? 1 : 2;
}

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

/**
 * Drop the Basmala (1:1) at the start of a text, and before the first ayah of another surah.
 * Surah 9 has no Basmala.
 */
function withoutLeadingBasmalas(segments: VerseSegment[]): VerseSegment[] {
    return segments.filter((seg, i) => {
        const next = segments[i + 1];
        if (seg.surah !== 1 || seg.ayah !== 1 || !next || next.surah === 1 || (next.surah === 9 && next.ayah === 1)) return true;
        return i > 0 && next.ayah !== 1;
    });
}

/** "112:1-4" for consecutive verses in one surah, else "first-last" like "1:7-2:1". */
function verseRange(allSegments: VerseSegment[]): string {
    const segments = withoutLeadingBasmalas(allSegments);
    const first = segments[0];
    const last = segments[segments.length - 1];
    if (first.surah === last.surah) {
        return first.ayah === last.ayah ? first.reference : `${first.surah}:${first.ayah}-${last.ayah}`;
    }
    return `${first.reference}-${last.reference}`;
}

/**
 * Structural normalization for isExact comparison. Handles Unicode encoding
 * variants (alef wasla U+0671 vs U+0627+U+0670) but keeps diacritics.
 */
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
    /** The name of a surah is a part of it, or stands next to it */
    named?: boolean;
}

// References with the name of the surah: "[البقرة: 153]", "(Surah Al-Baqarah, verse 153)", "QS. Al-Baqarah [2]: 153".
// docs/index.html and api/main.py have the same names and rules. test-data/surah-names.json has the cases.
const NAMES_ARABIC =
    'الفاتحة,البقرة,آل عمران,النساء,المائدة,الأنعام,الأعراف,الأنفال,التوبة|براءة,يونس,هود,يوسف,الرعد,إبراهيم,الحجر,النحل,الإسراء|بني إسرائيل,الكهف,مريم,طه,' +
    'الأنبياء,الحج,المؤمنون|المؤمنين,النور,الفرقان,الشعراء,النمل,القصص,العنكبوت,الروم,لقمان,السجدة,الأحزاب,سبأ,فاطر,يس,الصافات,ص,الزمر,غافر|المؤمن,فصلت,الشورى,' +
    'الزخرف,الدخان,الجاثية,الأحقاف,محمد,الفتح,الحجرات,ق,الذاريات,الطور,النجم,القمر,الرحمن,الواقعة,الحديد,المجادلة,الحشر,الممتحنة,الصف,الجمعة,المنافقون|المنافقين,' +
    'التغابن,الطلاق,التحريم,الملك,القلم,الحاقة,المعارج,نوح,الجن,المزمل,المدثر,القيامة,الإنسان|الدهر,المرسلات,النبأ,النازعات,عبس,التكوير,الانفطار,المطففين,الانشقاق,' +
    'البروج,الطارق,الأعلى,الغاشية,الفجر,البلد,الشمس,الليل,الضحى,الشرح|الانشراح,التين,العلق,القدر,البينة,الزلزلة|الزلزال,العاديات,القارعة,التكاثر,العصر,الهمزة,' +
    'الفيل,قريش,الماعون,الكوثر,الكافرون|الكافرين,النصر,المسد|اللهب,الإخلاص,الفلق,الناس';
const NAMES_LATIN =
    'fatiha,baqara,imran|eimran,nisa,maida,anam,araf,anfal,tawba|baraa,yunus,hud,yusuf|yusof,rad,ibrahim,hijr,nahl,isra|bani israil|bani israel,kahf|kahfi,maryam|mariam,taha|toha,' +
    'anbiya|anbya,hajj,muminun|mukminun,nur,furqan,shuara,naml,qasas,ankabut,rum,luqman|lukman,sajda,ahzab,saba,fatir,yasin,saffat,sad,zumar,ghafir|mumin,fussilat,shura,' +
    'zukhruf,dukhan,jathiya,ahqaf,muhammad,fath|fatah,hujurat,qaf,dhariyat|zariyat,tur,najm,qamar,rahman,waqia,hadid,mujadila|mujadala,hashr,mumtahana|mumtahina,saff,jumua|juma,munafiqun,' +
    'taghabun,talaq,tahrim,mulk,qalam,haqqa,maarij,nuh,jinn,muzzammil,muddaththir|muddassir,qiyama,insan|dahr,mursalat,naba,naziat,abasa,takwir,infitar,mutaffifin,inshiqaq,' +
    'buruj,tariq,ala,ghashiya,fajr,balad,shams,layl,duha,sharh|inshirah,tin,alaq,qadr|qadar,bayyina,zalzala|zilzal,adiyat,qaria,takathur|takasur,asr,humaza,' +
    'fil,quraysh,maun,kawthar|kawsar,kafirun,nasr,masad|lahab,ikhlas,falaq,nas';
const ARTICLE = /^(?:aali?|ali?|an|ar|ash?|asy|ath?|adh?|adz|az)[^a-z]+/;
/** One key for the ways to write a name in Latin letters: Al-Baqarah, Baqara; Asy-Syura, Ash-Shura */
function latinKey(name: string): string {
    return name
        .replace(ARTICLE, '')
        .replace(/[^a-z]/g, '')
        .replace(/t[sh]|sts/g, 't')
        .replace(/d[zhl]/g, 'd')
        .replace(/s[yh]/g, 's')
        .replace(/kh/g, 'k')
        .replace(/gh/g, 'g')
        .replace(/oo|ou/g, 'u')
        .replace(/ee/g, 'i')
        .replace(/au/g, 'aw')
        .replace(/ai/g, 'ay')
        .replace(/(.)\1+/g, '$1')
        .replace(/h$/, '');
}
// Letters of Urdu, Persian and the Uthmani script that stand for an Arabic letter
const OTHER_FORMS: Record<string, string> = { '\u0671': '\u0627', '\u06C3': '\u0629', '\u06CC': '\u064A', '\u06A9': '\u0643', '\u06C1': '\u0647' };
/** The first letter of each character without its marks, in small letters, and the place of each in the text */
function bareLetters(text: string): { bare: string; at: number[] } {
    let bare = '';
    const at: number[] = [];
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '\u0640' || /[\p{M}\p{Cf}]/u.test(text[i])) continue;
        const ch = text[i].normalize('NFKD')[0].toLowerCase();
        bare += OTHER_FORMS[text[i]] ?? (ch.length === 1 ? ch : text[i]);
        at.push(i);
    }
    return { bare, at };
}
const SURAH_ARABIC = new Map(NAMES_ARABIC.split(',').flatMap((names, i) => names.split('|').map((n) => [bareLetters(n).bare, i + 1] as [string, number])));
/** The Arabic names of the surahs, without marks. Some have more than one. */
export const SURAH_NAMES: string[] = [...SURAH_ARABIC.keys()];
const SURAH_LATIN = new Map(NAMES_LATIN.split(',').flatMap((names, i) => names.split('|').map((n) => [latinKey(n), i + 1] as [string, number])));
const SURAH_WORD = `(?:(?<![a-z])(?:surah|surat|sura|soorah|q\\.?\\s?s\\.?|chapter)|(?<![${ARABIC}])[وفبل]{0,2}سور[ةه])`;
const SURAH_FIRST = new RegExp(`^${SURAH_WORD}`);
const AYAH_WORD = `(?:(?<![a-z])(?:verses?|ayahs?|ayats?(?:\\s+ke)?|ayaat|aya|vv?\\.)|(?<![${ARABIC}])(?:ال)?(?:اي[ةه]|ايات|ايتان|ايتين)(?:\\s+رقم)?)`;
const NUMBER = new RegExp(`(?<![${DIGITS}])([${DIGITS}]{1,3})(?![${DIGITS}])(?:\\s*[-\u2013]\\s*([${DIGITS}]{1,3})(?![${DIGITS}]))?`, 'g');
// What stands between the name and the number: signs, the number of the surah, "verse"
const TO_NUMBER = new RegExp(
    `([\\s:,.(\\[*/\u060C\u2013-]*)(?:([${DIGITS}]{1,3})[\\s)\\],:.\u060C-]*)?(${AYAH_WORD})?[\\s:(\\[-]*$`
);
const NAME_ARABIC = new RegExp(`(?<![${ARABIC}])[وبف]?(${[...SURAH_ARABIC.keys()].sort((a, b) => b.length - a.length).join('|')})$`);
const NAME_BEFORE_PAIR = new RegExp(`(?:[[({\uFD3E\uFD3F]\\s*(?:سور[ةه] )?|(?<![${ARABIC}])[وفبل]{0,2}سور[ةه] )(?:${[...SURAH_ARABIC.keys()].join('|')})[ :\u060C,/([-]{1,4}$`);
const WORDS_OF_REFERENCE = /[[(]?\s*(?:the\s+)?(?:(?:holy|noble|glorious)\s+)?(?:al[-\s]?)?(?:qur['\u2018\u2019\u02BC]?[a\u0101]n|koran|q\.?\s?s?\.?)[\s:,]*$/i;
const SURAH_BEFORE_NAME = new RegExp(`[[(]?\\s*(?:${SURAH_WORD})?\\s*$`);
const NAME_LATIN = /(?<![a-z])[a-z]+(?:[-'\u2018\u2019\u02BB-\u02BF` ]{1,2}[a-z]+){0,3}(?=['\u2018\u2019\u02BB-\u02BF`]?$)/;
const AFTER_SURAH_WORD = new RegExp(`${SURAH_WORD}\\s*[("\u201C]?\\s*`, 'g');
const NAME_ARABIC_FIRST = new RegExp(`^(${[...SURAH_ARABIC.keys()].sort((a, b) => b.length - a.length).join('|')})(?![${ARABIC}])`);
const OF_SURAH = new RegExp(`^[\\s)\\],\u060C]*(?:(?:من|في|of|from|in|dari|dalam)\\s+)?(?=${SURAH_WORD})`);
/** The name of a surah at the start of this text: its number, and how long the name is */
function nameFirst(text: string): { surah: number; length: number } | undefined {
    const arabic = text.match(NAME_ARABIC_FIRST);
    if (arabic) return { surah: SURAH_ARABIC.get(arabic[1])!, length: arabic[0].length };
    const words = text.match(/^[a-z]+(?:[-'\u2018\u2019\u02BB-\u02BF` ]{1,2}[a-z]+){0,3}/)?.[0] ?? '';
    const ends = [...words.matchAll(/[a-z]+/g)].map((x) => x.index! + x[0].length).reverse();
    const length = ends.find((i) => SURAH_LATIN.has(latinKey(words.slice(0, i))));
    return length === undefined ? undefined : { surah: SURAH_LATIN.get(latinKey(words.slice(0, length)))!, length };
}
const HADITH_CHAPTER = new RegExp(`(?:(?<![a-z])(?:book(?: of)?|kitab|bab|chapter(?: on)?)|(?<![${ARABIC}])[وفب]?(?:كتاب|باب))\\s+$`);

/** References with the name of a surah. The names are only read next to a number, and next to a word or sign that makes it a reference. */
function findNamedReferences(text: string, known: FoundReference[]): FoundReference[] {
    const out: FoundReference[] = [];
    const { bare, at } = bareLetters(text);
    // "(سورة الشرح 94:6)": the name is a part of the reference.
    for (const r of known) {
        const i = at.findIndex((x) => x >= r.index);
        const before = bare.slice(Math.max(0, i - 50), i);
        const head = before.replace(/[\s:,\u060C/([-]+$/, '');
        const latin = head.match(NAME_LATIN)?.[0] ?? '';
        const word = [...latin.matchAll(/[a-z]+/g)].find((w) => !SURAH_FIRST.test(latin.slice(w.index!)) && SURAH_LATIN.has(latinKey(latin.slice(w.index!))));
        r.named = NAME_ARABIC.test(head) || !!word;
        const start = word ? head.slice(0, head.lastIndexOf(latin) + word.index!).match(SURAH_BEFORE_NAME)!.index! : before.match(NAME_BEFORE_PAIR)?.index;
        if (start !== undefined) r.index = at[i - before.length + start];
    }
    for (const m of bare.matchAll(NUMBER)) {
        const index = m.index!;
        const end = index + m[0].length;
        if (known.some((r) => r.index <= at[end - 1] && r.end > at[index])) continue;
        const lineBefore = bare.slice(bare.lastIndexOf('\n', index - 1) + 1, index);
        const before = lineBefore.slice(-70);
        const gap = before.match(TO_NUMBER)!;
        let head = before.slice(0, gap.index!);
        let surah: number | undefined;
        let sure = gap[3] !== undefined;
        let tail = 0;
        const arabic = head.match(NAME_ARABIC);
        if (arabic) {
            surah = SURAH_ARABIC.get(arabic[1]);
            sure ||= /[:/]/.test(gap[1]);
            head = head.slice(0, arabic.index!);
        } else {
            const words = head.match(NAME_LATIN)?.[0] ?? '';
            const starts = [0, ...[...words.matchAll(/[^a-z]+/g)].map((x) => x.index! + x[0].length)];
            const from = starts.find((i) => !SURAH_FIRST.test(words.slice(i)) && SURAH_LATIN.has(latinKey(words.slice(i))));
            if (from !== undefined) {
                surah = SURAH_LATIN.get(latinKey(words.slice(from)));
                sure ||= ARTICLE.test(words.slice(from));
                head = head.slice(0, head.lastIndexOf(words) + from).replace(/['\u2018\u2019\u02BB-\u02BF`]$/, '');
            } else if (gap[3] !== undefined && gap[2] !== undefined && new RegExp(`${SURAH_WORD}\\s*$`).test(head)) {
                surah = Number(toAscii(gap[2])); // "Surah 2, verse 153"
            } else if (gap[3] !== undefined && gap[2] === undefined) {
                // "verse 153 of Surah Al-Baqarah", or "(verse 153)" after "In Surah Al-Baqarah" on the same line
                const rest = bare.slice(end, end + 60);
                const of = rest.match(OF_SURAH)?.[0].length;
                const word = of === undefined ? undefined : rest.slice(of).match(new RegExp(`^${AFTER_SURAH_WORD.source}`))?.[0].length;
                const name = word === undefined ? undefined : nameFirst(rest.slice(of! + word));
                if (name) {
                    surah = name.surah;
                    tail = of! + word! + name.length;
                } else {
                    surah = [...lineBefore.matchAll(AFTER_SURAH_WORD)].map((x) => nameFirst(lineBefore.slice(x.index! + x[0].length))).filter(Boolean).pop()?.surah;
                }
            }
        }
        if (!surah || surah > 114 || HADITH_CHAPTER.test(head)) continue;
        if (gap[2] !== undefined && Number(toAscii(gap[2])) !== surah) continue;
        // "Al-Baqarah (2): 153" and "Al-Baqarah (2:153)": this is the number of the surah.
        if (new RegExp(`^[\\s)\\],.\u060C-]*(?::|${AYAH_WORD})[\\s:]*(?:${AYAH_WORD})?\\s*[${DIGITS}]`).test(bare.slice(end, end + 30)) && Number(toAscii(m[1])) === surah) continue;
        const word = head.match(new RegExp(`${SURAH_WORD}\\s*[("\u201C]?\\s*$`));
        const sign = head.match(/[[({\uFD3E\uFD3F]\s*$/);
        // Verses have these names too: "(والعصر (1)", "الرحمن ١". So an Arabic name needs more than a bracket in front of it.
        // "... 🤍 الرعد ٢٨" at the end of the line, or "الرعد ٢٨" on its own line. Not with the number 1: "الرحمن ١" is a verse.
        const last = arabic && Number(toAscii(m[1])) > 1 && gap[2] === undefined && /^\s+$/.test(gap[1]) && !new RegExp(`^[^\\n]*[${ARABIC}]`).test(bare.slice(end));
        const front = lineBefore.slice(0, lineBefore.length - before.length) + head;
        const signed = last && (!/\p{L}/u.test(front) || new RegExp(`[${ARABIC}][^${ARABIC}]*[${A_SIGN}]\\s*$`).test(front));
        if (arabic && !word && !sure && !signed) {
            const closed = /^\s*[\])}\uFD3E\uFD3F\u060C,;\u061B-]/.test(bare.slice(end));
            if (!sign || !closed || gap[2] !== undefined || !/^(?:\s*[،,]\s*|\s+)$/.test(gap[1]) || /[\uFD3E\uFD3F]/.test(sign[0])) continue;
        }
        // "(ص: 45)" is the number of a page.
        if (!word && arabic?.[1] === 'ص' && !/\[\s*$/.test(head)) continue;
        if (!word && !sign && !sure && !signed && !/(?:^|[-\u2013\u2014])\s*$/.test(head)) continue;
        const start = index - before.length + (word ?? sign ?? { index: head.length }).index!;
        const [a, b] = [m[1], m[2]].map((x) => (x ? Number(toAscii(x)) : 0));
        const to = b || a;
        const raw = to === a ? `${surah}:${a}` : `${surah}:${Math.min(a, to)}-${Math.max(a, to)}`;
        out.push({ raw, index: at[start], end: at[end + tail - 1] + 1, hadith: followsHadithBook(text, at[start]), named: true });
    }
    return out;
}

// "10:30 pm", "10:30:45", "12/05/26, 10:30" and "John 3:16" are not verses of the Quran.
const A_DATE = `[${DIGITS}]{1,4}[/.-][${DIGITS}]{1,2}[/.-][${DIGITS}]{2,4}`;
const BEFORE_TIME = new RegExp(`(?:(?<![${DIGITS}])(?:${A_DATE}|(?:19|20)[0-9]{2})[ \\t,\u060C]+(?:at\\s+|pukul\\s+|jam\\s+)?|(?<![a-z])(?:pukul|jam)\\s+|الساعة\\s+)$`, 'i');
const AFTER_TIME = new RegExp(`^(?::[${DIGITS}]{2}(?![${DIGITS}])|[ \\t,\u060C-]+${A_DATE}|[ \\t]*(?:[ap]\\.?\\s?m(?![a-z])|(?:pagi|petang|malam)(?![a-z])|(?:صباحا|مساء|[صم])(?![${ARABIC}\u064B-\u0652\u0670])))`, 'i');
const BIBLE = /(?<![a-z])(?:john|matthew|mark|luke|genesis|exodus|deuteronomy|psalms?|isaiah)\s+$/i;
function isTime(text: string, start: number, end: number): boolean {
    const [before, after] = [text.slice(Math.max(0, start - 24), start), text.slice(end, end + 24)];
    const [hour, minute] = toAscii(text.slice(start, end)).split(/\s*[:\uFF1A]\s*/);
    return BIBLE.test(before) || (Number(hour) <= 24 && /^[0-5][0-9]$/.test(minute) && (BEFORE_TIME.test(before) || AFTER_TIME.test(after)));
}

/** surah:ayah references in the text, with their positions. */
function findReferences(text: string): FoundReference[] {
    const out: FoundReference[] = [];
    for (const m of text.matchAll(REFERENCE)) {
        const [s, a, b] = [m[1], m[2], m[3]].map((x) => (x ? String(Number(toAscii(x))) : x));
        const end = m.index! + m[0].length;
        out.push({ raw: isTime(text, m.index!, end) ? '' : b ? `${s}:${a}-${b}` : `${s}:${a}`, index: m.index!, end, hadith: followsHadithBook(text, m.index!) });
    }
    return [...out, ...findNamedReferences(text, out)].filter((r) => r.raw).sort((x, y) => x.index - y.index);
}

/**
 * Which reference belongs to which quote. An answer puts it after each quote ("...", 2:255) or before each quote
 * (2:255: "..."): the way that gives more quotes a reference counts, and then the one with the shorter distances.
 * A quote that is still without one can have a free reference on its other side.
 */
function pairReferences(text: string, spans: Array<{ start: number; end: number }>, refs: FoundReference[]): Map<number, FoundReference> {
    const cited = new Map<number, FoundReference>();
    if (spans.length === 0 || refs.length === 0) return cited;
    const used = new Set<FoundReference>();
    // The references between quote i - 1 and quote i
    const gap = (i: number) => {
        const lo = i === 0 ? 0 : spans[i - 1].end;
        const hi = i < spans.length ? spans[i].start : text.length;
        return refs.filter((r) => r.index >= lo && r.index < hi && !used.has(r));
    };
    // With the text between them. "(Quran 2:255": these words are a part of the reference.
    const after = (i: number) => gap(i + 1).slice(0, 1).map((r) => ({ i, r, between: text.slice(spans[i].end, r.index).replace(WORDS_OF_REFERENCE, '') }));
    const before = (i: number) => gap(i).slice(-1).map((r) => ({ i, r, between: text.slice(r.end, spans[i].start) }));
    const cite = ({ i, r }: { i: number; r: FoundReference }) => {
        cited.set(i, r);
        used.add(r);
    };
    const [a, b] = [spans.flatMap((_, i) => after(i)), spans.flatMap((_, i) => before(i))];
    // A new line, an empty line (more), and other words
    const distance = (list: typeof a) =>
        list.reduce((n, { between: t }) => n + t.split('\n').length - 1 + 3 * (t.match(/\n\s*\n/g) ?? []).length + (/\p{L}/u.test(t) ? 2 : 0), 0);
    const [x, y] = a.length !== b.length ? [b.length, a.length] : [distance(a), distance(b)];
    const isAfter = x !== y ? x < y : refs[0].index > spans[0].start;
    (isAfter ? a : b).forEach(cite);
    spans.forEach((_, i) => {
        if (cited.has(i)) return;
        const near = isAfter ? (i === 0 ? /^(?:[^\p{L}]*|(?:(?!\n\s*\n)[^])*)$/u : /^[^\n]*$/) : /^[^\p{L}\n]*$/u;
        (isAfter ? before(i) : after(i)).filter((c) => near.test(c.between)).forEach(cite);
    });
    return cited;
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
// one alphabet, so the quote is found by the signs around it, by "Allah said:" before it, or by its vowel marks.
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
const SPEAKER =
    '(?:الله|تعال[ىي]|سبحانه|ربنا|ايضا|رسول|النبي|الرسول|نبينا|تبارك|عز وجل|جل وعلا|جل جلاله|جل شانه|جل في علاه|عز من قائل|المول[ىي]|الحق|الباري|الخالق|رب العالمين|رب العز[ةه])';
const SAID = '[وف]?[بكل]?(?:قوله|قول|قال|يقول|انزل)';
const AFTER_SPEAKER =
    `(?:${SPEAKER}|وتعال[ىي]|في|كتابه|القران|الكريم|العزيز|محكم|تنزيله|التنزيل|سور[ةه]\\s+[${ARABIC}]+(?:\\s+عمران)?|(?:ال)?اي[ةه]` +
    '|الحديث|الشريف|القدسي|محمد|صل[ىي] الله عليه وسلم|عليه الصلا[ةه] والسلام|[\uFDFA\uFDFB])';
// "Allah said:". The colon is needed when there are no quotation marks, because verses have these words too (5:119).
const LEAD_IN = new RegExp(
    `(?<![${ARABIC}])${SAID}\\s+${SPEAKER}(?:[\\s،,()]+${AFTER_SPEAKER})*` +
        `[\\s()\\[\\]*_]*(?:(?:[${DIGITS}]{1,3}\\s*:\\s*)?[${DIGITS}]{1,3}(?:\\s*[-\u2013]\\s*[${DIGITS}]{1,3})?[\\s()\\[\\]*_]*)?(?:[:：]|(?=[${MARK}\uFD3E\uFD3F(]))`,
    'g'
);
// "Allah said about Ibrahim:". A quote comes after it, but these words are not hidden without a sign.
const LEAD_IN_LONG = new RegExp(`(?<![${ARABIC}])${SAID}\\s+(?:الله|تعال[ىي]|سبحانه|عز وجل|جل وعلا|ربنا)(?:[\\s،,-]+[${ARABIC}]+){1,8}\\s*[:：]`, 'g');
// Round brackets are marks when a reference comes after them.
const ROUND = new RegExp(`\\(((?:[^()]|\\([\\s${DIGITS}]*\\))*)\\)`, 'g');
const AYAH_NUMBER = new RegExp(`[(\\[{\uFD3E\uFD3F]\\s*[${DIGITS}]+\\s*[)\\]}\uFD3E\uFD3F]`, 'g');

// "- " or "1. " at the start of a line
const LIST_ITEM = new RegExp(`^\\s*(?:[-*\u2022\u2013]|[${DIGITS}]{1,3}\\s*[.)-])`);

// Words that people put before and after a verse and that are not a part of it: "I seek refuge in Allah ...", the name of
// the surah, "Ayat al-Kursi", "the verse:", "Allah the Exalted said" without a colon, a greeting, "amen", a hashtag of one or
// two words, and "Allah the Great has spoken the truth". Not "Allah said" alone, because a verse with one changed word can start with it.
const PRAISE = '(?:تعال[ىي]|سبحانه|تبارك|عز\\s+وجل|جل\\s+(?:وعلا|جلاله|شانه|في\\s+علاه))';
const A_NAME = `(?:${[...SURAH_ARABIC.keys()].sort((a, b) => b.length - a.length).join('|')})`;
const A_SURAH = `سور[ةه]\\s+${A_NAME}`;
const A_VERSE = '(?:ال)?اي(?:[ةه]|ات)';
// A bar, a dash, an emoji or a star between a verse and its source
const A_SIGN = '|~\u2022\u2013\u2014\u2600-\u27BF\u2B00-\u2BFF\uDC00-\uDFFF-';
const A_TAG = `#[${ARABIC}]+(?:_[${ARABIC}]+)?(?![_${ARABIC}])`;
const GREETING =
    '(?:صباح|مساء)\\s+(?:الخير|النور)|جمع[ةه]\\s+(?:مبارك|طيب)[ةه]|رمضان\\s+(?:كريم|مبارك)|عيد(?:كم)?\\s+(?:سعيد|مبارك)' +
    `|السلام\\s+عليكم(?:\\s+ورحم[ةه]\\s+الله(?:\\s+(?:تعال[ىي]\\s+)?وبركاته)?|(?=[^${ARABIC}]*$))|جزا(?:كم|ك)\\s+الله\\s+(?:كل\\s+)?خيرا?`;
const AMEN = 'امين(?:\\s+يا\\s*رب(?:\\s+العالمين)?)?';
const BEFORE_VERSE = new RegExp(
    `^[^${ARABIC}]*(?:اعوذ\\s+بالله\\s+(?:السميع\\s+العليم\\s+)?من\\s+الشيطان\\s+الرجيم|(?:من\\s+)?القران\\s+الكريم|اي[ةه]\\s+الكرسي|${A_SURAH}|${GREETING}|${A_TAG}|(?:نص\\s+)?${A_VERSE}(?:\\s+(?:الكريم|القراني)[ةه])*\\s*[:\uFF1A]` +
        `|${SAID}\\s+(?:(?:الله|ربنا|المول[ىي]|الحق)\\s+)?${PRAISE}(?:[\\s،,]+(?:و?${PRAISE}|في\\s+(?:محكم\\s+)?(?:كتابه|تنزيله|القران)(?:\\s+(?:الكريم|العزيز|الحكيم))?))*)(?![${ARABIC}])`
);
// "And God knows best", at the end of a reply. In 3:36 more words come after it.
const CLOSING = '(?:هذا\\s+)?والله\\s+(?:(?:تعال[ىي]\\s+)?(?:اعل[ىي]\\s+و)?اعلم|ول[ىي]\\s+التوفيق|الموفق)';
// After a verse also its source with no number of the surah: "(سورة الشرح)", "[الشرح]", "(الآية 6)", "(ص: 45)". A name without
// "surah" needs a bracket or a dash, because it can also be a word too many.
const AFTER_VERSE = new RegExp(
    `(?<![${ARABIC}_])(?:صدق\\s+الله(?:\\s+العلي)?(?:\\s+العظيم)?|(?<!(?:رسول|قوي|مكين|ناصح|مقام|ثم)\\s+)(?:اللهم\\s+)?${AMEN}|${CLOSING}|${GREETING}|${A_TAG}|${A_NAME}\\s+(?=[${DIGITS}])` +
        `|(?:(?:من\\s+)?${A_SURAH}|[([{${A_SIGN}]\\s*${A_NAME})(?:[\\s،,:]*${A_VERSE}(?:\\s+رقم)?)?` +
        `|[([]\\s*(?:${A_VERSE}(?:\\s+رقم)?|(?:ال)?صفح[ةه]|ص|ج|(?:ال)?جز\u0621(?:\\s+[${ARABIC}]+){0,2}|(?:ال)?قران(?:\\s+(?:ال)?كريم)?))[^${ARABIC}]*$`
);
// With a madda, "amen" is never the word "trustworthy" of 81:21: "... a secure place. Amen"
const AMEN_LAST = new RegExp(`(?<![${ARABIC}_])(?:اللهم\\s+)?${AMEN}[^${ARABIC}]*$`);
/** The place of the text between these words */
function betweenFormulas(text: string): Range {
    const { bare, at } = bareLetters(text);
    let start = 0;
    for (let m = bare.match(BEFORE_VERSE); m; m = bare.slice(start).match(BEFORE_VERSE)) start += m[0].length;
    let end = bare.length;
    for (;;) {
        const rest = bare.slice(start, end);
        const amen = rest.match(AMEN_LAST);
        const m = amen && text[at[start + amen.index! + amen[0].indexOf('امين')]] === '\u0622' ? amen : rest.match(AFTER_VERSE);
        if (!m) break;
        end -= m[0].length;
    }
    return trimSpan(text, start < bare.length ? at[start] : text.length, end < bare.length ? at[end] : text.length);
}
/** Is this nothing but such words? */
function isFormula(text: string): boolean {
    const { start, end } = betweenFormulas(text);
    return start >= end;
}

// The first word of a heading: prayer, dhikr, verse, merit, the last verses, explanation ...
const HEADING = new RegExp(`^(?:(?:ال)?دعاء|ادعي[ةه]|(?:ال)?اذكار|اي[ةه]|ايات|فضل|خواتيم|اواخر|تفسير|تدبر|رسال[ةه]|وقف[ةه]|فائد[ةه])(?![${ARABIC}])`);

// What an explanation says: "this verse", "it shows", "the meaning"
const THIS_VERSE = `(?<![${ARABIC}])[وفبل]{0,2}(?:هذه|هذا|هاتان|هاتين|هذان)\\s+(?:ال)?(?:اي[ةه]|ايات|ايتان|ايتين|سور[ةه])(?![${ARABIC}])`;
const ABOUT = new RegExp(
    `${THIS_VERSE}|^[وف]?(?:(?:ال)?معن[ىي]|معناها|تفسيرها|يعني|تعني|[تي]بين|[تي]وضح|[تي]دل|[تي]شير|[تي]حث|[تي][ؤو]كد|[تي]علمنا|[تي]ذكرنا|[تي]خبرنا|نتعلم|نستفيد|يستفاد)(?![${ARABIC}])`
);
// The words before and after a text that say that it is a verse: "I seek refuge in Allah ...", "the verse:", "(surah al-Tin)",
// "Allah the Great has spoken the truth"
const CLAIM_BEFORE = /الشيطان|[:\uFF1A]\s*$/;
const CLAIM_AFTER = new RegExp(`صدق|[([{\u2013\u2014|-]\\s*(?:من\\s+)?(?:سور[ةه]|(?:ال)?اي[ةه]|${A_NAME})`);

// Where a verse can start in a sentence
const PART_START = new RegExp(`[:：،؛,;]|(?<![${ARABIC}])${SAID}\\s+${SPEAKER}(?:[\\s،,()]+${AFTER_SPEAKER})*(?![${ARABIC}])`, 'g');

/**
 * The Arabic sentences that are not a part of a quote, and the ones of them that a reader must know about.
 * Without marks, "Allah said:" and vowel marks only titles and other languages are left out: all the other text is a quote.
 * A real verse, a verse with a small mistake, and text right before its own surah:ayah are never left out.
 */
function findProse(text: string, isReal: (part: string) => boolean, isClose: (part: string) => boolean): { hidden: Range[]; unchecked: string[] } {
    const refs = findReferences(text);
    const near = (part: string) => isReal(part) || isClose(part);
    const isCut = (part: string) => /\.{2}|\u2026/.test(part) && part.split(/\.{2,}|\u2026/).every((p) => /\S\s+\S/.test(p.trim()) && near(p));
    // Also a verse that is cut with dots, and a verse with "I seek refuge in Allah ..." before it or its source after it
    const isVerse = (part: string) => {
        if (near(part)) return true;
        const { start, end } = betweenFormulas(part);
        const core = part.slice(start, end);
        return isCut(core) || (core.length < part.length && /\S\s+\S/.test(core) && near(core)) || (/\S\s+\S/.test(core) && claims(part, start, end));
    };
    /** Do the words around it say that this is a verse? Then a reader must see it in red when it is not. */
    const claims = (part: string, start: number, end: number) =>
        (CLAIM_BEFORE.test(bareLetters(part.slice(0, start)).bare) || CLAIM_AFTER.test(bareLetters(part.slice(end)).bare)) && !new RegExp(THIS_VERSE).test(bareLetters(part).bare);
    const others = otherLanguages(text, near);
    // The text without vowel marks and with one alif, the kind of each character, and its place in the text.
    // Kinds: A Arabic letter, L other letter, R reference, n new line, . end of a sentence, 0 number
    let bare = '';
    let kinds = '';
    const at: number[] = [];
    const vowels: number[] = [];
    for (let i = 0, r = 0; i < text.length; i++) {
        const ch = text[i];
        if (at.length > 0 && /[\u064B-\u0652\u0670]/.test(ch)) vowels[at.length - 1]++;
        // U+06E5 and U+06E6 are the small waw and the small ya after a word in the Uthmani text.
        if (/[\u0640\u06E5\u06E6\p{M}\p{Cf}]/u.test(ch)) continue;
        while (r < refs.length && refs[r].end <= i) r++;
        bare += /[\u0622\u0623\u0625\u0671]/.test(ch) ? '\u0627' : ch;
        at.push(i);
        vowels.push(0);
        if (r < refs.length && refs[r].index <= i) kinds += 'R';
        else if (ARABIC_LETTER.test(ch)) kinds += others.some((o) => i >= o.start && i < o.end) ? 'L' : 'A';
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
    const place = (a: Range) => ({ start: at[a.start], end: at[a.end - 1] + 1 });
    /** What is left out, and the ones of 2 words or more in the order of the text */
    const leftOut = (hidden: Range[], sentences: Range[]) => ({
        hidden: [...others, ...hidden.map(place)],
        unchecked: [...others.map((o) => ({ ...o, text: text.slice(o.start, o.end) })), ...sentences.map((a) => ({ ...place(a), text: source(a) }))]
            .filter((a) => /\S\s+\S/.test(a.text) && !isFormula(text.slice(withSign(text, a).start, a.start) + a.text))
            .sort((a, b) => a.start - b.start)
            .map((a) => a.text),
    });
    const source = (a: Range) => {
        let end = at[a.end - 1] + 1;
        while (end < text.length && /[\u06E5\u06E6\p{M}]/u.test(text[end])) end++;
        return text.slice(at[a.start], end);
    };

    // A part of a sentence that is a verse, or almost a verse: after a colon, a comma, or "Allah said" without a colon
    const verseIn = (a: Range): Range | undefined =>
        [...bare.slice(a.start, a.end).matchAll(PART_START)]
            .map((m) => ({ ...trim(a.start + m.index! + m[0].length, a.end), least: /[،؛,;]/.test(m[0][0]) ? 3 : 2 }))
            .find((b) => words(b) >= b.least && isVerse(source(b)));

    // In an Arabic reply: a title that ends with a colon or starts with a word such as "prayer", the lines around a list of verses,
    // and a label of 4 words or less before a verse: "The merit of patience: ..."
    const rows = [...kinds.matchAll(/[^n]+/g)].map((m) => ({ start: m.index!, end: m.index! + m[0].length })).filter((a) => kinds.slice(a.start, a.end).includes('A'));
    const isTitle = (a?: Range) => !!a && /[:\uFF1A][\s*_]*$/.test(bare.slice(a.start, a.end));
    const isItem = (a: Range) => LIST_ITEM.test(bare.slice(a.start, a.end)) && !isTitle(a);
    const hasList = rows.filter(isItem).length > 1;
    const isHeading = (a: Range) => {
        const b = trim(a.start, a.end);
        return words(b) < 6 && HEADING.test(bare.slice(b.start, b.end));
    };
    const label = (a: Range): Range | undefined => {
        const colon = bare.slice(a.start, a.end).search(/[:\uFF1A]/);
        const [b, c] = [trim(a.start, a.start + Math.max(colon, 0)), trim(a.start + colon + 1, a.end)];
        if (colon < 1 || /[LR]/.test(kinds.slice(a.start, c.start)) || words(b) > 4 || words(c) < 2 || (words(b) > 1 && isReal(source(b)))) return undefined;
        return isVerse(source(c)) && !isFormula(source({ start: b.start, end: a.start + colon + 1 })) ? b : undefined;
    };
    const titles = rows
        .filter((a, i) => rows.length > 1 && !/[LR]/.test(kinds.slice(a.start, a.end)) && (isTitle(a) || isHeading(a) || (hasList && !isItem(a) && !isTitle(rows[i - 1]))))
        .map((a) => trim(a.start, a.end))
        .filter((a) => !isVerse(source(a)) && !verseIn(a))
        .concat(rows.flatMap((a) => label(a) ?? []))
        .filter(() => count('L') * 10 < count('A'));

    // Quotes: text in marks, text after "Allah said:", and text with vowel marks
    let quotes: Range[] = [];
    const leadIns: Range[] = [];
    const ledMarks = new Set<number>();
    // The text after "Allah said:", up to a closing sign, a full stop, an empty line or a reference
    const addLed = (after: number, start: number) => {
        const closing = AFTER_COLON[bare.slice(after, start).trim().slice(-1)];
        const inside = closing ? bare.slice(start).match(closing)![0].length : bare.length;
        const closed = start + inside < bare.length;
        const length = kinds.slice(start).search(closed ? /[LR]/ : /[LR.]|n\s*n/);
        const mark = bare.slice(start).search(new RegExp(`[${MARK}]`));
        quotes.push(trim(start, Math.min(bare.length, start + inside, ...[length, mark].filter((n) => n !== -1).map((n) => start + n))));
    };
    for (const pattern of [LEAD_IN, LEAD_IN_LONG]) {
        for (const m of bare.matchAll(pattern)) {
            const after = m.index! + m[0].length;
            const start = kinds.indexOf('A', after);
            if (start === -1 || kinds.slice(after, start).includes('L')) continue;
            if (pattern === LEAD_IN) leadIns.push({ start: m.index!, end: after });
            if (new RegExp(`[${MARK}\uFD3E\uFD3F]`).test(bare.slice(after, start))) ledMarks.add(start);
            else addLed(after, start);
        }
    }
    const ornate: Range[] = [];
    const first = bare.match(/[\uFD3E\uFD3F]/)?.[0];
    for (const pattern of [...MARKED, ROUND, first === '\uFD3E' ? ORNATE_TURNED : ORNATE]) {
        for (const m of bare.matchAll(pattern)) {
            const q = trim(m.index! + 1, m.index! + m[0].length - 1);
            if (q.start === q.end || kinds.slice(q.start, q.end).includes('L')) continue;
            // One word in marks is a term, and not a verse, when nothing says that it is a verse.
            if (words(q) < 2 && !ledMarks.has(q.start) && !/^[^ALR]*R/.test(kinds.slice(q.end))) continue;
            if (pattern === ROUND && !/^[^ALRn]{0,6}R/.test(kinds.slice(m.index! + m[0].length))) continue;
            quotes.push(q);
            if (pattern === ROUND || /[\uFD3E\uFD3F]/.test(m[0][0])) ornate.push(q);
        }
    }
    // A mark that never closes
    for (const start of ledMarks) if (!quotes.some((q) => q.start <= start && q.end > start)) addLed(start, start);
    // AI models write a verse with vowel marks, and their own sentences without. Four such words are a quote, up to the next sign.
    const signs = bare.replace(AYAH_NUMBER, (x) => ' '.repeat(x.length));
    const led = (i: number) => leadIns.some((a) => i >= a.start && i < a.end);
    const open = (i: number) => i >= 0 && i < bare.length && (kinds[i] === 'A' || /[^\S\n]/.test(signs[i])) && !led(i);
    let run: Range[] = [];
    const endRun = () => {
        if (run.length > 3) {
            let { start } = run[0];
            let { end } = run[run.length - 1];
            while (open(start - 1)) start--;
            while (open(end)) end++;
            quotes.push(trim(start, end));
        }
        run = [];
    };
    for (const m of kinds.matchAll(/A+/g)) {
        const w = { start: m.index!, end: m.index! + m[0].length };
        if (led(w.start) || vowels.slice(w.start, w.end).reduce((a, b) => a + b, 0) < (w.end - w.start) * 0.4) continue;
        if (run.length > 0) {
            const { end } = run[run.length - 1];
            const gap = kinds.slice(end, w.start);
            if (/[nLR.]/.test(gap) || (gap.match(/A+/g) ?? []).length > 2 || new RegExp(`[${MARK}\uFD3E\uFD3F()\\[\\]*]`).test(signs.slice(end, w.start))) endRun();
        }
        run.push(w);
    }
    endRun();
    // Marks inside marks: the outer ones count. But marks around a whole reply, with a clear quote in it, are not marks around a verse.
    const inside = (b: Range, a: Range) => b.start >= a.start && b.end <= a.end && b.end - b.start < a.end - a.start;
    const clear = (a: Range) => ornate.includes(a) || (ledMarks.has(a.start) && !quotes.some((b) => b.start === a.start && b.end > a.end));
    const wraps = (a: Range) => quotes.some((b) => inside(b, a) && (clear(b) || leadIns.some((l) => l.start === a.start)));
    const wrappers = quotes.filter(wraps);
    quotes = quotes.filter((a) => !wrappers.includes(a) && !quotes.some((b) => inside(a, b) && !wrappers.includes(b)));
    if (quotes.length === 0) return leftOut(titles, titles);
    quotes.sort((a, b) => a.start - b.start);

    // What each character belongs to: a quote, "Allah said:", or nothing yet
    const taken = new Array<string>(bare.length).fill('');
    const take = (a: Range, by: string) => taken.fill(by, a.start, a.end);
    for (const a of leadIns) take(a, 'lead-in');
    for (const q of quotes) take(q, 'quote');
    // Text that is real from start to end stays one quote, also when it has marks or "Allah said:" in it.
    for (const m of kinds.matchAll(/[^LR]+/g)) {
        const a = trim(m.index!, m.index! + m[0].length);
        if (words(a) > 1 && isReal(source(a))) take(a, 'whole');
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
    // Under a verse in quotation marks: "This verse shows that ...". Under a verse with vowel marks: a sentence with none.
    const hasVowels = (a: Range) => vowels.slice(a.start, a.end).reduce((x, y) => x + y, 0) > words(a);
    const voweled = quotes.some((q) => words(q) > 2 && hasVowels(q) && isReal(source(q)));
    const isProse = (a: Range) => words(a) > 2 && (nextTo(a, /[Ln]/) || ABOUT.test(bare.slice(a.start, a.end)) || (voweled && !hasVowels(a))) && !isVerse(source(a));
    const inArabic = count('L') * 10 < count('A') && (leadIns.length > 0 || ornate.length > 0 || pieces.some((a) => isProse(a)));
    const hasOwnReference = (q: Range) => {
        return /^[^ALR]*R/.test(kinds.slice(q.end));
    };
    // "- " or "1. " and then only this text
    const inList = (a: Range) => {
        const { start } = line(a, /n/);
        return !/[AL]/.test(kinds.slice(start, a.start)) && LIST_ITEM.test(bare.slice(start, a.start));
    };
    const isQuote = (a: Range) => {
        if (titles.some((t) => t.start === a.start && t.end === a.end)) return false;
        if (!inArabic && !nextTo(a, /[Ln]/)) return true;
        if (inList(a) && quotes.some(inList)) return true;
        // A real verse. And text that is almost a verse: that is a verse with a mistake, not the words of the answer.
        if (words(a) > 1 && isVerse(source(a))) return true;
        const gap = kinds.slice(a.end).match(/^[^ALR]*(R+)/);
        if (!gap) return false;
        // The reference belongs to this text, or to the quote in the same sentence after it: "In 94:6 Allah says: ...". The name of a hadith book is not a quote.
        const end = a.end + gap[0].length;
        if (refs.some((r) => r.hadith && r.index === at[end - gap[1].length])) return false;
        // '"..." every Muslim (2:255)': the reference belongs to the quote before it, and is compared with that one.
        const last = quotes.filter((q) => q.end <= a.start).pop();
        if (last && !/[LRn.]/.test(kinds.slice(last.end, a.start))) return false;
        const next = quotes.find((q) => q.start >= end);
        return !next || hasOwnReference(next) || /[Rn.]/.test(kinds.slice(end, next.start).replace(/[ n]+$/, ''));
    };
    const prose = pieces
        .filter((a) => !isQuote(a))
        .map((a) => ({ start: a.start, end: verseIn(a)?.start ?? a.end }))
        .map((a) => trim(a.start, a.end))
        .filter((a) => a.end > a.start);
    // The signs on both sides of a quote, so that it is not read together with the text next to it
    const edges: Range[] = [];
    for (const q of quotes) {
        if (taken[q.start] === 'whole') continue;
        for (let i = q.start; i > 0 && kinds[i - 1] !== 'A'; i--) edges.push({ start: i - 1, end: i });
        for (let i = q.end; i < bare.length && kinds[i] !== 'A'; i++) edges.push({ start: i, end: i + 1 });
    }
    return leftOut([...leadIns.filter((a) => taken[a.start] === 'lead-in'), ...prose, ...edges], prose);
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
        const line = trimSpan(text, lineStart, i);
        if (line.end > line.start) out.push(line);
        lineStart = i + 1;
    }
    return out;
}

/** From the first to the last Arabic letter */
function trimSpan(text: string, start: number, end: number): Range {
    while (start < end && !ARABIC_LETTER.test(text[start])) start++;
    while (end > start && !ARABIC_LETTER.test(text[end - 1]) && !/\p{M}/u.test(text[end - 1])) end--;
    return { start, end };
}

/** The text from the sign right before it on: "#" makes a word a hashtag, and "[" makes a name the source of a verse. */
const withSign = (text: string, a: Range): Range => (/[#[({]/.test(text[a.start - 1] ?? '') ? { start: a.start - 1, end: a.end } : a);
const NUMBER_NEXT = new RegExp(`^[^\\S\\n]+[${DIGITS}]+`);
/**
 * The quotes to check. A span that is not in the Quran as it stands can still be right: when it has other words before or
 * after the verse, when it is cut with "...", or when it is a list of verses with one on each line.
 */
function splitSpans(text: string, spans: Range[], isReal: (part: string) => boolean): Range[] {
    const real = (a: Range) => isReal(text.slice(a.start, a.end));
    const formula = (a: Range) => {
        const { start, end } = withSign(text, a);
        return isFormula(text.slice(start, end));
    };
    const inParts = (a: Range): Range[] | undefined => {
        // With the number after it: "... الرعد ٢٨" is a source, and "... الرعد" can be a word too many.
        const { start: from } = withSign(text, a);
        const between = betweenFormulas(text.slice(from, a.end) + (text.slice(a.end).match(NUMBER_NEXT)?.[0] ?? ''));
        const core = { start: from + between.start, end: Math.min(a.end, from + between.end) };
        if (core.start >= core.end) return [];
        // Inside the brackets of a verse, "amen" is a word that the verse does not have.
        if (/^\s*[\uFD3E\uFD3F]/.test(text.slice(a.end)) && /\u0622مين/.test(text.slice(core.end, a.end))) return undefined;
        if (core.end - core.start < a.end - a.start && real(core)) return [core];
        const parts: Range[] = [];
        let start = core.start;
        for (const m of text.slice(core.start, core.end).matchAll(/\.{2,}|\u2026/g)) {
            parts.push(trimSpan(text, start, core.start + m.index!));
            start = core.start + m.index! + m[0].length;
        }
        parts.push(trimSpan(text, start, core.end));
        return parts.length > 1 && parts.every((p) => /\S\s+\S/.test(text.slice(p.start, p.end)) && real(p)) ? parts : undefined;
    };
    const quotes = spans.flatMap((a) => {
        if (formula(a)) return [];
        if (real(a)) return [a];
        const parts = inParts(a);
        if (parts) return parts;
        const lines = lineSpans(text, a);
        return lines.length > 1 ? lines.flatMap((l) => (real(l) && !formula(l) ? [l] : (inParts(l) ?? [l]))) : [a];
    });
    return quotes.length > 0 ? quotes : spans;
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

interface SurahLetters {
    letters: string;
    verses: Array<{ verse: QuranVerseWithDisplay; start: number; key: string }>;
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
    /** The same keys without spaces, by their first two letters */
    private lettersByStart: Map<string, Array<[QuranVerseWithDisplay, string]>>;
    /** Each surah as one line of letters, in each spelling, to find a passage that starts or ends inside a verse */
    private surahLetters: SurahLetters[];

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

        const addKeys = (text: string, verse: QuranVerseWithDisplay) => {
            addKey(verseLookupKey(text), verse);
            addKey(spellingKey(text), verse);
        };

        for (const verse of this.verses) {
            this.verseById.set(verse.id, verse);
            addKeys(verse.text, verse);
            if (verse.textImlaei) addKeys(verse.textImlaei, verse);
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
                        addKeys(stripped, verse);
                    }
                }
                if (basmalaImlaei && verse.textImlaei?.startsWith(basmalaImlaei + ' ')) {
                    const stripped = verse.textImlaei.slice(basmalaImlaei.length).trim();
                    if (stripped) {
                        imlaeiBody.set(verse, stripped);
                        addKeys(stripped, verse);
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
        const modern = (v: QuranVerseWithDisplay) => imlaeiBody.get(v) ?? v.textImlaei ?? (v.displayText || v.text);
        const keysOf = new Map(this.verseKeys.map(([v, k]) => [v, [k]]));
        for (const key of [verseLookupKey, spellingKey]) {
            for (const v of this.verses) {
                const k = key(modern(v));
                const keys = keysOf.get(v)!;
                if (keys.includes(k)) continue;
                keys.push(k);
                this.verseKeys.push([v, k]);
            }
        }
        this.surahLetters = [
            (v: QuranVerseWithDisplay) => verseLookupKey(v.displayText || v.text),
            (v: QuranVerseWithDisplay) => verseLookupKey(modern(v)),
            (v: QuranVerseWithDisplay) => spellingKey(modern(v)),
        ].flatMap((key) => {
            const bySurah: SurahLetters[] = [];
            for (const v of this.verses) {
                const s = (bySurah[v.surah] ??= { letters: '', verses: [] });
                const k = key(v);
                s.verses.push({ verse: v, start: s.letters.length, key: k });
                s.letters += k.replace(/ /g, '');
            }
            return bySurah.filter(Boolean);
        });
        this.lettersByStart = new Map();
        for (const [v, k] of this.verseKeys) {
            const letters = k.replace(/\s+/g, '');
            // "ن", "ص" and "ق" have one letter and are found as the letters that open a surah.
            if (letters.length < 2) continue;
            const list = this.lettersByStart.get(letters.slice(0, 2)) ?? [];
            list.push([v, letters]);
            this.lettersByStart.set(letters.slice(0, 2), list);
        }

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

        // The same text with the spellings of each word joined, when that makes a difference
        const keys = [...new Set([lookupKey, spellingKey(trimmedText)])];

        // Step 2: Try normalized match (handles script variations)
        const normalizedMatches = keys.map((k) => this.normalizedVerseMap.get(k)).find((m) => m && m.length > 0);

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
        const partial = keys.map((k) => this.findPartialMatches(k)).find((p) => p.refs.length > 0);
        if (partial) {
            return {
                isValid: true,
                matchType: 'partial',
                normalizedInput,
                reference: partial.refs[0],
                partialMatches: partial.refs,
                partialCount: partial.total,
            };
        }

        // Step 4: Try a passage: words that follow each other in one surah, over the end of a verse
        const passage = keys.map((k) => this.findPassage(k)).find((p) => p !== null);
        if (passage) {
            return { isValid: true, consecutive: true, matchType: 'multi_verse', normalizedInput, reference: verseRange(passage), multiVerse: passage };
        }

        // Step 5: Try whole verses, also over the end of a surah. This also finds which words do not fit.
        const lastKey = keys[keys.length - 1];
        const mv = this.findMultiVerseMatch(lastKey);
        if (mv.segments.length >= 2) {
            const totalInputWords = lastKey.split(/\s+/).filter(Boolean).length;
            const matchedInputWords = totalInputWords - mv.unmatched.length;
            if (matchedInputWords >= Math.max(3, totalInputWords * 0.5)) {
                const ordered = this.orderSegments(mv.segments);
                const segmentsOut = ordered ?? mv.segments;
                const consecutive = ordered !== null;
                const words = mv.unmatched.length > 0 ? this.compareWithPassage(trimmedText, mv.segments, mv.unmatched.length) : undefined;
                return {
                    isValid: mv.unmatched.length === 0 && consecutive,
                    consecutive,
                    matchType: 'multi_verse',
                    normalizedInput,
                    reference: verseRange(segmentsOut),
                    multiVerse: segmentsOut,
                    unmatchedWords: mv.unmatched.length > 0 ? (words?.extra ?? mv.unmatched) : undefined,
                    missingWords: words?.missing,
                };
            }
        }

        // No match found
        return this.noMatch(normalizedInput);
    }

    /**
     * The verses of an unbroken run of words in one surah, or null. The run may start and end inside a verse.
     * The Basmala may stand before it, but not before the start of surah 9.
     */
    private findPassage(key: string): VerseSegment[] | null {
        const opening = this.verseKeys[0][1] + ' ';
        if (key.startsWith(opening)) {
            const rest = key.slice(opening.length);
            const whole = this.normalizedVerseMap.get(rest)?.[0];
            const ref = whole ? [whole] : this.findPartialMatches(rest, 1).refs.map((r) => this.getVerse(...(r.split(':').map(Number) as [number, number]))!);
            const found = ref.length > 0 ? ref.map((v) => this.segment(v, !whole)) : this.findPassage(rest);
            if (found && found[0].surah !== 1 && found[0].reference !== '9:1') return [this.segment(this.verses[0]), ...found];
        }
        if (key.split(' ').length < 3) return null;
        const letters = key.replace(/ /g, '');
        for (const s of this.surahLetters) {
            for (let i = s.letters.indexOf(letters); i !== -1; i = s.letters.indexOf(letters, i + 1)) {
                const end = i + letters.length;
                const inside = s.verses.filter((v, n) => v.start < end && (s.verses[n + 1]?.start ?? s.letters.length) > i);
                const first = inside[0];
                const last = inside[inside.length - 1];
                // Whole words only
                const ends = (v: { start: number; key: string }) => {
                    let at = v.start;
                    return [at, ...v.key.split(' ').map((w) => (at += w.length))];
                };
                if (!ends(first).includes(i) || !ends(last).includes(end)) continue;
                const lastEnd = last.start + last.key.replace(/ /g, '').length;
                return inside.map((v) => this.segment(v.verse, (v === first && i > v.start) || (v === last && end < lastEnd)));
            }
        }
        return null;
    }

    private wordIndex?: { words: string[]; places: Map<string, number[]> };

    /** All the words of the Quran in order, and the places of each word */
    private getWordIndex() {
        if (!this.wordIndex) {
            const words: string[] = [];
            const places = new Map<string, number[]>();
            for (const v of this.verses) {
                if (v.ayah === 1) words.push('', '', '');
                for (const w of spellingKey(v.textImlaei ?? v.text).split(' ')) {
                    const list = places.get(w) ?? [];
                    list.push(words.length);
                    places.set(w, list);
                    words.push(w);
                }
            }
            this.wordIndex = { words, places };
        }
        return this.wordIndex;
    }

    /**
     * Is this text almost a part of the Quran? Most of its words stand in the same order in one place,
     * or it has two words, and one of them is a letter or two off.
     */
    private isCloseToVerse(text: string): boolean {
        const { words, places } = this.getWordIndex();
        const input = spellingKey(cleanQuranInput(text)).split(' ').filter(Boolean);
        if (input.length < 2) return false;
        const votes = new Map<number, number>();
        input.forEach((w, i) => {
            for (const p of places.get(w) ?? []) votes.set(p - i, (votes.get(p - i) ?? 0) + 1);
        });
        let most = 0;
        let times = 0;
        for (const [at, n] of votes) {
            // One word may be left out or added.
            const score = n + Math.max(votes.get(at + 1) ?? 0, votes.get(at - 1) ?? 0);
            if (score > most) [most, times] = [score, 1];
            else if (score === most) times++;
        }
        // Words that are together in many verses ("in the name of Allah") are in ordinary sentences too.
        if (most >= 2 && most >= input.length * 0.6 && times <= 12) return true;
        if (input.length > 2) return false;
        return [...votes.keys()].some((at) => input.every((w, i) => lettersApart(w, words[at + i] ?? '') <= (w.length > 4 ? 1 : 0)));
    }

    /** One verse of a result, or a part of it */
    private segment(v: QuranVerseWithDisplay, partial = false): VerseSegment {
        return {
            reference: `${v.surah}:${v.ayah}`,
            surah: v.surah,
            ayah: v.ayah,
            matchedText: v.displayText || v.text,
            translation: v.translation,
            ...(partial && { partial }),
        };
    }

    private findPartialMatches(
        trimmedKey: string,
        limit: number = 3
    ): { refs: string[]; total: number } {
        if (!trimmedKey || trimmedKey.length < 2) return { refs: [], total: 0 };
        const noSpace = trimmedKey.replace(/ /g, '');
        if (!this.surahLetters.some((s) => s.letters.includes(noSpace))) return { refs: [], total: 0 };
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

    /** Does `cur` come straight after `prev` in the mushaf? */
    private follows(
        prev: { surah: number; ayah: number },
        cur: { surah: number; ayah: number }
    ): boolean {
        if (cur.surah === prev.surah && cur.ayah === prev.ayah + 1) return true;
        const prevCount = this.surahs.find((s) => s.number === prev.surah)?.versesCount;
        const atSurahEnd = prev.ayah === prevCount;
        return atSurahEnd && cur.surah === prev.surah + 1 && cur.ayah === 1;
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
            const wordIdx = cumulative.findIndex((c) => c > pos) - 1;
            let bestV: QuranVerseWithDisplay | null = null;
            let bestMatchChars = 0;
            // Some verses share identical text (e.g. 55:13 repeats through
            // surah 55, and several surahs open with the same letters). Among
            // equally long matches, prefer the verse that follows the previous
            // segment, so a real passage is never reported out of order.
            const prevSeg = segments[segments.length - 1];
            for (const [v, vNoSpace] of this.lettersByStart.get(noSpace.slice(pos, pos + 2)) ?? []) {
                if (pos + vNoSpace.length > totalChars) continue;
                // A very short verse is only found as whole words: "الم" (2:1) is not in "المستقيم".
                if (vNoSpace.length < 6 && !cumulative.includes(pos + vNoSpace.length)) continue;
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
     * Text with whole verses of one surah and something else: which of its words are not in the passage, and which words
     * of the passage are not in the text. Undefined when the verses are not from one place.
     */
    private compareWithPassage(text: string, segments: VerseSegment[], unmatched: number): { extra: string[]; missing: string[] } | undefined {
        const body = withoutLeadingBasmalas(segments);
        const [first, last] = [body[0], body[body.length - 1]];
        if (first.surah !== last.surah || last.ayah < first.ayah) return undefined;
        // Each word as it is looked up, and as a reader knows it
        const split = (t: string, ayah = 0) => {
            const keys = spellingKey(t).split(/\s+/).filter(Boolean);
            const shown = t.split(/\s+/).map((w) => w.replace(/[\p{M}\p{P}\p{N}\p{S}\p{Cf}\u0640]/gu, '')).filter(Boolean);
            return keys.map((key, i) => ({ key, shown: shown.length === keys.length ? shown[i] : key, ayah }));
        };
        const a = split(text).slice(body.length < segments.length ? 4 : 0);
        // The verses that were found, and enough verses on both sides for the words that are left
        const surah = this.verses.filter((v) => v.surah === first.surah).map((v) => split(v.textImlaei ?? v.text, v.ayah));
        let [from, to] = [first.ayah - 1, last.ayah];
        for (let n = 0; from > 0 && n < unmatched; n += surah[from].length) from--;
        for (let n = 0; to < surah.length && n < unmatched; to++) n += surah[to].length;
        const b = surah.slice(from, to).flat();
        if (a.length * b.length > 4e6) return undefined;
        // The longest list of words that both have in the same order
        const best = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
        for (let i = a.length - 1; i >= 0; i--) {
            for (let j = b.length - 1; j >= 0; j--) best[i][j] = a[i].key === b[j].key ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
        }
        const extra: string[] = [];
        const missing: string[] = [];
        // i and j are the places after the last word that both have. What is before the first such word is not left out.
        let [i, j] = [0, 0];
        for (let [x, y] = [0, 0]; x < a.length; ) {
            if (y < b.length && a[x].key === b[y].key) {
                if (i > 0) missing.push(...b.slice(j, y).map((w) => w.shown));
                [i, j] = [++x, ++y];
            } else if (y < b.length && best[x][y + 1] >= best[x + 1][y]) y++;
            else extra.push(a[x++].shown);
        }
        // Other words at the end stand in the place of the last words of that verse.
        if (i > 0) missing.push(...b.slice(j, j + a.length - i).filter((w) => w.ayah === b[j - 1].ayah).map((w) => w.shown));
        return extra.length + missing.length > 0 ? { extra, missing } : undefined;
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
            (expectedImlaei && verseLookupKey(trimmedText) === verseLookupKey(expectedImlaei)) ||
            spellingKey(trimmedText) === spellingKey(expectedImlaei || expectedText)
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
     * marks, after words like "Allah said:" or with vowel marks, and a sentence
     * that is a verse or close to one. The other sentences are in `unchecked`,
     * and so are sentences in Urdu, Persian or Jawi. When there are no such
     * quotes, all the Arabic is checked, except titles and the lines around a list.
     *
     * @example
     * ```ts
     * const r = validator.validateAnswer('Allah says: "إن مع العسر يسرا" (94:6)');
     * r.quotes[0].validation.isValid; // true
     * r.quotes[0].referenceCheck;     // 'matches'
     * ```
     */
    validateAnswer(text: string): AnswerCheck {
        const isReal = (part: string) => this.validate(part).isValid;
        const { hidden, unchecked } = findProse(text, isReal, (part) => this.isCloseToVerse(part));
        const spans = splitSpans(text, findQuoteSpans(text, hidden), isReal);
        const refs = findReferences(text);

        const cited = pairReferences(text, spans, refs);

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
            if (!ref.named) quote.referenceIndex = ref.index;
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
        const clean = cleanQuranInput(quote);
        if (!verseLookupKey(clean)) return false;
        const opening = this.verseKeys[0][1] + ' ';
        const keys = [verseLookupKey(clean), spellingKey(clean)].flatMap((k) => (k.startsWith(opening) ? [k, k.slice(opening.length)] : [k]));
        const spellings = [
            range.map((v) => verseLookupKey(v.text)),
            range.map((v) => verseLookupKey(v.textImlaei ?? v.text)),
            range.map((v) => spellingKey(v.textImlaei ?? v.text)),
        ].map((s) => s.join(' '));
        return [...new Set(keys)].some((k) => spellings.some((s) => wholeWordMatch(s, k, k.replace(/ /g, ''))));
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
                // No match at all. The word can still be there in another spelling (السموات, شئ).
                results.push({ word: words[i], isFabricated: !this.getWordIndex().places.has(spellingKey(words[i])) });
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
