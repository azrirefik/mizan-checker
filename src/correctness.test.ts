import { describe, it, expect } from 'vitest';
import { QuranValidator, cleanQuranInput, normalizeArabic } from './index';
import versesData from '../data/quran-verses.min.json';

// Correctness suite. For a Quran validator, marking fake text as valid is the
// worst possible error, so these tests guard both directions: every real verse
// must validate to itself, and altered or stitched text must never pass.

type V = { surah: number; ayah: number; text: string };
const verses = versesData as V[];
const byRef = new Map(verses.map((v) => [`${v.surah}:${v.ayah}`, v]));
const BASMALA = byRef.get('1:1')!.text;
const arabicDigits = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
/** Verse text without the Basmala the source data prepends to ayah 1. */
const body = (ref: string) => {
    const v = byRef.get(ref)!;
    return v.ayah === 1 && v.surah !== 1 && v.surah !== 9 && v.text.startsWith(BASMALA + ' ')
        ? v.text.slice(BASMALA.length + 1)
        : v.text;
};
const sameText = (a: string, b: string) =>
    normalizeArabic(byRef.get(a)!.text) === normalizeArabic(byRef.get(b)!.text);

const validator = new QuranValidator();

describe('every verse validates to itself', () => {
    it('all 6,236 verses, as given and with an ﴿n﴾ ayah marker', () => {
        const failures: string[] = [];
        for (const v of verses) {
            const ref = `${v.surah}:${v.ayah}`;
            for (const input of [v.text, `${v.text} ﴿${arabicDigits(v.ayah)}﴾`]) {
                const r = validator.validate(input);
                if (!r.isValid || !r.reference || !sameText(r.reference.split('-')[0], ref)) {
                    failures.push(`${ref} -> ${r.matchType} ${r.reference}`);
                }
            }
        }
        expect(failures).toEqual([]);
    }, 120_000);
});

describe('pasted input with ayah numbers, brackets and punctuation', () => {
    const q = body('112:1');
    const cases: Array<[string, string]> = [
        ['Arabic-Indic number', `${q} ١`],
        ['ornate brackets', `${q} ﴿١﴾`],
        ['ornate brackets, no space', `${q}﴿١﴾`],
        ['end-of-ayah sign', `${q} ۝١`],
        ['Western (1)', `${q} (1)`],
        ['Persian digit', `${q} ۱`],
        ['reference in brackets', `${q} [112:1]`],
        ['leading number', `١. ${q}`],
        ['trailing full stop', `${q}.`],
        ['Arabic comma', `${q}،`],
        ['guillemets', `«${q}»`],
        ['English around it', `Allah says: ${q} (112:1)`],
        ['Basmala and number', `${BASMALA} ${q} ﴿١﴾`],
    ];
    it.each(cases)('%s', (_name, input) => {
        const r = validator.validate(input);
        expect(r.isValid).toBe(true);
        expect(r.reference).toBe('112:1');
    });

    it('Persian ی and ک are read as Arabic ي and ك', () => {
        const input = byRef.get('2:2')!.text.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک');
        expect(validator.validate(input).reference).toBe('2:2');
    });

    it('a whole numbered surah, on one line or one ayah per line', () => {
        const ayat = [1, 2, 3, 4].map((a) => `${body(`112:${a}`)} ﴿${arabicDigits(a)}﴾`);
        for (const input of [ayat.join(' '), ayat.join('\n')]) {
            const r = validator.validate(input);
            expect(r.isValid).toBe(true);
            expect(r.reference).toBe('112:1-4');
        }
    });

    it('numbers alone are not Quran', () => {
        expect(validator.validate('١٢٣').isValid).toBe(false);
        expect(validator.validate('(1) [2]').isValid).toBe(false);
    });

    it('cleaning never removes anything from real verse text', () => {
        for (const v of verses) {
            expect(normalizeArabic(cleanQuranInput(v.text))).toBe(normalizeArabic(v.text));
        }
    });
});

describe('real passages across repeated verses and surah boundaries', () => {
    it('55:31-33 (55:32 repeats the text of 55:13)', () => {
        const r = validator.validate(['55:31', '55:32', '55:33'].map(body).join(' '));
        expect(r.isValid).toBe(true);
        expect(r.reference).toBe('55:31-33');
    });

    it('end of 2 followed by the start of 3 (الم also opens 2, 29, 30, 31, 32)', () => {
        const r = validator.validate(`${body('2:286')} ${BASMALA} ${body('3:1')} ${body('3:2')}`);
        expect(r.isValid).toBe(true);
        expect(r.consecutive).toBe(true);
    });

    it('end of 111 into 112 with the Basmala between them', () => {
        const r = validator.validate(`${body('111:5')} ${BASMALA} ${body('112:1')}`);
        expect(r.isValid).toBe(true);
    });
});

describe('fake or altered text is never valid', () => {
    it('two real verses from different surahs stitched together', () => {
        const r = validator.validate(`${body('2:255')} ${body('112:1')}`);
        expect(r.isValid).toBe(false);
        expect(r.consecutive).toBe(false);
    });

    it('a fragment cut from the middle of a word', () => {
        // "حمن" sits inside "الرحمن" but is not a word in the Quran
        expect(validator.validate('حمن').isValid).toBe(false);
    });

    // Sampled from generated fakes (word replaced, letter changed, word
    // dropped, words swapped, half of one verse + half of another, surahs
    // stitched, mid-word fragments). None of these appears in the Quran.
    const fakes: Array<[string, string]> = [
        ["word replaced", "وقالت طايفه من اهل الكتب امنوا بالذي انزل علي الذين امنوا وجه النهار واكفروا اخره لعلهم من"],
        ["word replaced", "وان طلقتموهن من قبل ان تمسوهن وقد فرضتم لهن فريضه فنصف ما فرضتم الا ان بالله او يعفوا الذي بيده عقده النكاح وان تعفوا اقرب للتقوي ولا تنسوا الفضل بينكم ان الله بما تعملون بصير"],
        ["word replaced", "وان يروا علي يعرضوا ويقولوا سحر مستمر"],
        ["word replaced", "وقال نوح رب لا تذر علي الارض من الكفرين يريد"],
        ["letter changed", "رقالوا اتخذ الرحمن ولدا سبحنه بل عباد مكرمون"],
        ["letter changed", "ذلك بانهم استحبوا الحيوه الدنيا علي الاخره وسن الله لا يهدي القوم الكفرين"],
        ["letter changed", "قل من ينجيكم مس ظلمت البر والبحر تدعونه تضرعا وخفيه لين انجينا من هذه لنكونن من الشكرين"],
        ["letter changed", "ومن الذين قالوا انا نصري اخذنا ميثقهم فنسوا حظا مما ذكروا به فاغرينا بينهم العداوه والبغضاء اظي يوم القيمه وسوف ينبيهم الله بما كانوا يصنعون"],
        ["word dropped", "وما انت بهدي العمي عن ضللتهم ان تسمع الا يومن بايتنا فهم مسلمون"],
        ["word dropped", "فلنذيقن الذين كفروا عذابا شديدا اسوا الذي كانوا يعملون"],
        ["word dropped", "يايها الناس قد جاءتكم موعظه من ربكم لما في الصدور وهدي ورحمه للمومنين"],
        ["word dropped", "اولا يعلمون ان يعلم ما يسرون وما يعلنون"],
        ["two surahs stitched", "قيل ادخلوا ابوب جهنم خلدين فيها فبيس مثوي المتكبرين واذا قيل لهم ماذا انزل ربكم قالوا اسطير الاولين"],
        ["two surahs stitched", "قال هذه ناقه لها شرب ولكم شرب يوم معلوم ويوم تقوم الساعه يقسم المجرمون ما لبثوا غير ساعه كذلك كانوا يوفكون"],
        ["two surahs stitched", "فلما اتيها نودي من شطي الواد الايمن في البقعه المبركه من الشجره ان يموسي اني انا الله رب العلمين هم درجت عند الله والله بصير بما يعملون"],
        ["two surahs stitched", "قد فرض الله لكم تحله ايمنكم والله موليكم وهو العليم الحكيم قال تزرعون سبع سنين دابا فما حصدتم فذروه في سنبله الا قليلا مما تاكلون"],
        ["half + half", "لكم فيها منفع الي اجل بروح القدس افكلما جاءكم رسول بما لا تهوي انفسكم استكبرتم ففريقا كذبتم وفريقا تقتلون"],
        ["half + half", "ان الابرار يشربون من توعدون ام يجعل له ربي امدا"],
        ["half + half", "ولا تستوي الحسنه ولا السييه ادفع بالتي هي او مما رزقكم الله قالوا ان الله حرمهما علي الكفرين"],
        ["half + half", "يايها الذين امنوا انما الخمر والميسر والانصاب بهم من خلفهم لعلهم يذكرون"],
        ["mid-word fragment", "ليه"],
        ["mid-word fragment", "لرحي"],
        ["mid-word fragment", "لقيم"],
        ["mid-word fragment", "لفج"],
        ["two words swapped", "اولم ينظروا في ملكوت السموت والارض وما خلق الله من شيء وان عسي ان يكون اقترب قد اجلهم فباي حديث بعده يومنون"],
        ["two words swapped", "فقالوا انومن لبشرين وقومهما مثلنا لنا عبدون"],
        ["two words swapped", "لتجدن اشد الناس عدوه للذين امنوا اليهود والذين ولتجدن اشركوا اقربهم موده للذين امنوا الذين قالوا انا نصري ذلك بان منهم قسيسين ورهبانا وانهم لا يستكبرون"],
        ["two words swapped", "واذ قال ابرهم رب ارني كيف تحي الموتي قال اولم تومن قال بلي ولكن ليطمين قلبي قال اربعه فخذ من الطير فصرهن اليك ثم اجعل علي كل جبل منهن جزا ثم ادعهن ياتينك سعيا واعلم ان الله عزيز حكيم"]
    ];
    it.each(fakes)('%s: %s', (_kind, text) => {
        expect(validator.validate(text).isValid).toBe(false);
    });
});
