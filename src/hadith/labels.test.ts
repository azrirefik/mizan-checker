import { describe, it, expect } from 'vitest';
import { checkHadith } from './check';
import { HadithIndex } from './index';
import type { Hadith } from './types';
import { pageView } from './view';

// An AI answer often has the hadith, its narrator and its source on separate lines. Found by the review before
// launch: the name of the narrator got "Same wording", and a made-up hadith next to it got no result at all.

let id = 0;
const make = (text: string): Hadith => ({ c: 'bukhari', n: String(++id), text, grades: [], gradeState: 'collection', unconfirmed: [] });
const REAL = 'إنما الأعمال بالنيات وإنما لكل امرئ ما نوى';
const SECOND = 'لا يؤمن أحدكم حتى يحب لأخيه ما يحب لنفسه';
const FAKE = 'اطلبوا العلم ولو في الصين';
const VERSE = 'إن مع العسر يسرا';
const NAMES = ['أنس بن مالك', 'عبد الله بن عمر', 'عبد الله بن عباس', 'عمر بن الخطاب', 'علي بن أبي طالب', 'أبو سعيد الخدري', 'أبو هريرة', 'جابر بن عبد الله', 'عائشة أم المؤمنين', 'الصحابي الجليل أنس بن مالك'];
const index = new HadithIndex([
    ...NAMES.map((n) => make(`حدثنا عبد الله بن يوسف، أخبرنا مالك، عن ${n} أن رسول الله صلى الله عليه وسلم قال: "لا يبيع بعضكم على بيع بعض".`)),
    make(`عن عمر بن الخطاب قال: قال رسول الله صلى الله عليه وسلم: "${REAL}".`),
    make(`عن أنس بن مالك، عن النبي صلى الله عليه وسلم قال: "${SECOND}".`),
    make(`قال رجل: السلام عليكم ورحمة الله وبركاته. ثم قال: بسم الله الرحمن الرحيم، جزاك الله خيرا.`),
    make(`قال ابن عباس: لن يغلب عسر يسرين، قال الله: "${VERSE}". ثم قام`),
]);
const isVerse = (t: string) => t.replace(/[^\u0621-\u064A ]/g, '').trim() === VERSE;
const check = (t: string) => checkHadith(t, index, isVerse);
const view = (t: string) => pageView(t, check(t));
const short = (t: string) => check(t).results.map((r) => [r.wording, r.quote]);

describe('the name of the narrator is not a quote', () => {
    const forms: [string, (h: string, n: string) => string][] = [
        ['Arabic labels', (h, n) => `الحديث: ${h}\nالراوي: ${n} رضي الله عنه\nالمصدر: صحيح البخاري`],
        ['bold Arabic labels', (h, n) => `**نص الحديث:** ${h}\n\n**الراوي:** ${n}\n\n**المصدر:** صحيح البخاري، رقم 1`],
        ['English labels', (h, n) => `**Hadith:** ${h}\n**Narrator:** ${n} رضي الله عنه\n**Source:** Sahih al-Bukhari`],
        ['a translation between them', (h, n) => `**Arabic:** ${h}\n**Translation:** "Seek knowledge."\n**Narrator:** ${n}\n**Source:** صحيح البخاري`],
        ['the narrator first', (h, n) => `Narrator: ${n}\nHadith: ${h}\nGrade: صحيح`],
    ];
    for (const [name, form] of forms)
        describe(name, () => {
            it.each(NAMES)('%s', (n) => {
                expect(short(form(FAKE, n))).toEqual([['not_found', FAKE]]);
                expect(short(form(REAL, n))).toEqual([['same', REAL]]);
            });
        });
    it('a name alone has no grade', () => {
        for (const t of ['عمر بن الخطاب', '«عمر بن الخطاب»', 'عمر بن الخطاب رضي الله عنه']) expect(view(t).results[0]).toMatchObject({ title: 'Only narrators', neutral: true });
    });
});

describe('a made-up hadith next to a real one is not silent', () => {
    it.each([
        `First: ${FAKE}\nSecond: ${REAL}`,
        `1) ${FAKE}\n2) ${REAL}`,
        `${FAKE}\n${REAL}`,
        `The first is ${FAKE} and the second is ${REAL}`,
        `الحديث الأول: ${FAKE}\nالحديث الثاني: ${REAL}`,
    ])('%s', (t) => expect(short(t)).toEqual([['not_found', FAKE], ['same', REAL]]));
    it('the other way around', () => expect(short(`${REAL}\n${FAKE}`)).toEqual([['same', REAL], ['not_found', FAKE]]));
});

describe('words that are not a quote', () => {
    it.each([`بسم الله الرحمن الرحيم\n`, `السلام عليكم ورحمة الله وبركاته\n`, `السلام عليكم ورحمة الله وبركاته\nHere is the hadith: `, `بسم الله الرحمن الرحيم\n\nحديث عن النية\n`])('%s before the hadith', (before) => {
        expect(short(before + REAL)).toEqual([['same', REAL]]);
        expect(short(before + FAKE)).toEqual([['not_found', FAKE]]);
    });
    it.each(['\nجزاك الله خيرا', '\nصلى الله على نبينا محمد وعلى آله وصحبه وسلم', '\nمتفق عليه', '\nGrade: حديث حسن صحيح'])('%s after the hadith', (after) => {
        expect(short(REAL + after)).toEqual([['same', REAL]]);
        expect(short(FAKE + after)).toEqual([['not_found', FAKE]]);
    });
    it('a heading above the hadith', () => expect(short(`حديث عن الأخلاق\n${SECOND}\nمتفق عليه`)).toEqual([['same', SECOND]]));
});

describe('a hadith in a longer sentence', () => {
    it('is found after "the Prophet said:"', () => {
        const [r] = check(`من الأحاديث الصحيحة في فضل حب الخير للناس قول النبي صلى الله عليه وسلم: ${SECOND} متفق عليه وهو يدل على كمال الإيمان`).results;
        expect([r.wording, r.quote]).toEqual(['same', SECOND]);
    });
    it('but not after other words', () => expect(check(`من صلى ركعتين وقال: ${SECOND}`).results[0].wording).toBe('not_found'));
    const HINT = 'Your text has more than the hadith. Paste only the words of the hadith.';
    it('says what to do when nothing is found', () => {
        expect(view(`هذا كلام طويل عن فضل طلب العلم في حياة الناس اليوم وقد انتشر بينهم: ${FAKE}`).results[0].notes).toContain(HINT);
        expect(view(FAKE).results[0].notes).not.toContain(HINT);
    });
});

describe('a verse that is also in a hadith', () => {
    it.each([VERSE, `«${VERSE}»`, `﴿${VERSE}﴾ وقال النبي: «${REAL}»`])('does not look like an approved hadith: %s', (t) => {
        const r = view(t).results[0];
        expect(r).toMatchObject({ title: 'In the Quran', text: 'These words are in the Quran. The hadith below also has them, and the grade is for that hadith.', verse: VERSE });
        expect(r.grade!.colour).toBe('neutral');
    });
});

describe('another language in Arabic letters', () => {
    const URDU = 'اعمال کا دارومدار نیتوں پر ہے اور ہر شخص کے لیے وہی ہے جس کی اس نے نیت کی';
    const JAWI = 'سسوڠݢوهڽ ستياڤ عملن ايت برݢنتوڠ ڤد نية';
    it.each([URDU, JAWI, `"${URDU}"`])('says so: %s', (t) => {
        expect(view(t)).toMatchObject({ message: 'Paste the hadith in Arabic.', results: [] });
        expect(view(t).notices[0]).toContain('Urdu');
    });
    it.each([`${REAL}\n${URDU}`, `«${REAL}»\n"${URDU}"`])('is not a quote next to the Arabic text', (t) => expect(short(t)).toEqual([['same', REAL]]));
    it('Arabic from an Urdu or Persian keyboard is still Arabic', () => expect(check('انما الاعمال بالنیات وانما لکل امری ما نوی').results[0].wording).toBe('same'));
});
