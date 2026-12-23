import type { Word } from './words';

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
/** "to him", only after "said" */
const TO = set('له لها لهم لهما لهن لي لنا');
/** Only after "said" */
const GOD = phrases(['الله سبحانه وتعالي', 'الله تبارك وتعالي', 'الله تعالي', 'ربنا تبارك وتعالي', 'سبحانه وتعالي', 'تعالي', 'الله']);
/** Words of an answer that leads up to a hadith */
const PROSE = set(`في الحديث الشريف حديث النبوي القدسي الصحيح صحيح ورد جاء ثبت قد وقد كما لقد هذا هو نص رضي الله عنه
    البخاري مسلم الصحيحين الترمذي النسائي داود ماجه احمد الامام اخرج`);
const NAMES = set(`ابي ابو ابا ابن بن بنت ام امير المومنين عبد الله هريره عائشه عايشه انس مالك عمر الخطاب عباس عثمان عفان علي طالب بكر الصديق
    جابر سعيد الخدري مسعود عمرو العاص موسي الاشعري ذر الغفاري الدرداء الدردا معاذ جبل سلمه سلمان الفارسي حذيفه اليمان البراء البرا عازب
    النعمان بشير ثوبان عقبه عامر زيد ثابت ارقم سهل سعد وقاص الساعدي المغيره شعبه بريده بلال ابيه جده اسامه عمران حصين تميم الداري
    العرباض ساريه ايوب الانصاري امامه الباهلي قتاده حفصه ميمونه عنه عنها عنهما`);

/** In the set, with or without a leading "and" or "so" */
const base = (w: string, s: Set<string>) => s.has(w) || (/^[وف]/.test(w) && s.has(w.slice(1)));
const phrase = (list: Word[], i: number, all: string[][]) => all.find((p) => p.every((w, k) => list[i + k]?.w === w))?.length ?? 0;

/**
 * Places where the hadith may start, after an introduction or a chain of
 * narrators, in order. A place is the index of the first word after it.
 */
export function starts(list: Word[], isName: (w: string) => boolean): number[] {
    const out = new Set<number>();
    let after: '' | 'said' | 'link' = '';
    for (let i = 0; i < list.length; ) {
        const w = list[i].w;
        if (base(w, SAID)) {
            after = 'said';
            out.add(++i);
            if (i < list.length && TO.has(list[i].w)) out.add(++i);
            continue;
        }
        const who = (after && phrase(list, i, SPEAKER)) || (after === 'said' && phrase(list, i, GOD)) || 0;
        if (who) {
            i += who;
            out.add(i);
        } else if (base(w, LINK)) {
            after = 'link';
            i++;
        } else if (NAMES.has(w) || base(w, PROSE) || isName(w)) i++;
        else break;
    }
    return [...out];
}

const REPORTED = set('رواه اخرجه خرجه رواهما اخرجهما رواها اخرجها');
const BOOKS = set(`البخاري مسلم الشيخان الشيخين الامام احمد ابو ابي ابن الترمذي النسائي النسايي مالك الطبراني البيهقي الحاكم الدارقطني الدارمي
    الجماعه الخمسه السته اهل اصحاب الاربعه البزار في`);
const BOOK_NAME = phrases([
    'صحيح البخاري', 'صحيح مسلم', 'سنن ابي', 'سنن ابن', 'سنن الترمذي', 'سنن النسائي', 'سنن النسايي', 'جامع الترمذي', 'مسند احمد', 'مسند الامام',
    'البخاري', 'مسلم', 'الترمذي', 'النسائي', 'النسايي', 'متفق عليه', 'حديث صحيح', 'حديث حسن', 'حديث ضعيف', 'حديث متفق',
]);
// Bracket, dash (hyphen, en dash, em dash), full stop or new line
const BREAK = /[([{\-\u2013\u2014.\n]/;

/** Index of the first word of a closing source note, such as "reported by al-Bukhari". list.length if none. */
export function sourceNote(text: string, list: Word[]): number {
    for (let i = 1; i < list.length; i++) {
        const next = list[i + 1]?.w ?? '';
        if (base(list[i].w, REPORTED) && BOOKS.has(next)) return i;
        if (list[i].w === 'متفق' && next === 'عليه') return i;
        // A bare book name counts only behind a bracket, dash, full stop or new line.
        if (phrase(list, i, BOOK_NAME) && BREAK.test(text.slice(list[i - 1].end, list[i].start))) return i;
    }
    return list.length;
}
