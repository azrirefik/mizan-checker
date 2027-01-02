import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { checkHadith } from './check';
import { HadithIndex } from './index';
import type { Hadith } from './types';
import { verseChecker } from './verse';
import { words } from './words';

// The faults found by the last review before the launch. famous.test.ts has the real data.

let id = 0;
const index = (...texts: string[]) => new HadithIndex(texts.map((text) => ({ c: 'bukhari', n: String(++id), text, grades: [], gradeState: 'collection', unconfirmed: [] })));
const run = (source: string | string[], q: string) => checkHadith(q, index(...[source].flat()), () => false).results.map((r) => [r.wording, r.quote]);
const one = (w: string) => words(w).map((x) => x.w).join(' ');

describe('one word, more than one way to write the hamza', () => {
    it.each([
        ['مسئول', 'مسؤول', 'مسوول', 'مَسْؤُوْلٌ', 'مَسْئُولٌ'],
        ['رءوس', 'رؤوس', 'رووس', 'روس'],
        ['جاءوا', 'جاؤوا', 'جاووا', 'جاوا'],
        ['اقرءوا', 'اقرؤوا', 'اقرووا', 'اقرأوا', 'اقروا'],
        ['توضئوا', 'توضؤوا', 'توضووا'],
        ['مائة', 'مئة', 'مِئَةٌ'],
        ['ثلاثمائة', 'ثلاثمئة'],
        ['وبمائتين', 'وبمئتين'],
        ['داود', 'داوود'],
        ['السموات', 'السماوات'],
        ['امرئ', 'امرء'],
    ])('%s', (...list) => {
        expect(new Set(list.map(one)).size, list.map(one).join(' ')).toBe(1);
    });
    it.each([
        ['يرون', 'يروون'],
        ['روا', 'رووا'],
        ['ذو', 'ذوو'],
        ['سواء', 'سووا'],
        ['استوا', 'استووا'],
        ['النوى', 'النووي'],
        ['لواء', 'لووا'],
        ['يخطون', 'يخطئون'],
        ['المودة', 'الموءودة'],
        ['ميتين', 'مئتين'],
        ['رأوا', 'رووا'],
        ['أقروا', 'اقرءوا'],
        ['أقروا', 'اقروا'],
        ['حمئة', 'حماية'],
        ['سمية', 'سماية'],
        ['كمية', 'كمئة'],
        ['حمية', 'حماية'],
        ['قال', 'قائل'],
        ['وجد', 'ووجد'],
        ['ممن', 'مؤمن'],
    ])('%s and %s are not one word', (a, b) => {
        expect(one(a)).not.toBe(one(b));
    });
    it('the modern spelling has the same wording', () => {
        expect(run('كلكم راع وكلكم مسئول عن رعيته، الإمام راع ومسئول عن رعيته', 'كُلُّكُمْ رَاعٍ وَكُلُّكُمْ مَسْؤُولٌ عَنْ رَعِيَّتِهِ')).toEqual([['same', 'كُلُّكُمْ رَاعٍ وَكُلُّكُمْ مَسْؤُولٌ عَنْ رَعِيَّتِهِ']]);
        expect(run('إن لله تسعة وتسعين اسما مائة إلا واحدا من أحصاها دخل الجنة', 'إن لله تسعة وتسعين اسما مئة إلا واحدا')[0][0]).toBe('same');
    });
});

describe('a label or a source on the line of a hadith, with no colon', () => {
    const H = 'الدنيا سجن المؤمن وجنة الكافر';
    const source = `عن أبي هريرة قال: قال رسول الله صلى الله عليه وسلم: «${H}».`;
    it.each(['حديث شريف 🌹 ', 'حديث شريف ', 'حديث نبوي شريف ', 'حديث نبوي - ', 'الحديث الشريف ', 'حديث اليوم 🌿 ', 'حديث صحيح '])('before: %s', (label) => {
        for (const end of ['', ' 🌹', ' (رواه مسلم)']) expect(run(source, label + H + end), label + end).toEqual([['same', H]]);
    });
    it.each([' حديث صحيح', ' حديث حسن', ' صحيح مسلم', ' صحيح البخاري', ' صدق رسول الله', ' صدق رسول الله صلى الله عليه وسلم', ' 🌹 صحيح مسلم', ' 🤍'])('after: %s', (end) => {
        expect(run(source, H + end)).toEqual([['same', H]]);
    });
    it('a changed hadith with such words is still not the same', () => {
        for (const q of ['حديث شريف الدنيا سجن المؤمن وجنة المنافق', 'حديث شريف 🌹 الدنيا سجن الصابر وجنة الكافر 🌹', 'الدنيا سجن المؤمن وجنة المنافق حديث صحيح', 'الدنيا سجن الصابر وجنة الكافر صدق رسول الله']) {
            const got = run(source, q);
            expect(got.length, q).toBeGreaterThan(0);
            expect(got.map((r) => r[0]), q).not.toContain('same');
        }
    });
    it('a sentence that names a book is not cut at the name', () => {
        const q = 'هذا ما ورد في صحيح البخاري (629): الصلاة تقوم على ستة أعمدة كبيرة';
        expect(run(source, q)).toEqual([['not_found', q]]);
    });
    it('the words stay a part of a hadith that has them', () => {
        expect(run('جاء رجل فقال صدق رسول الله فيما بلغ عن ربه', 'فقال صدق رسول الله فيما بلغ عن ربه')).toEqual([['same', 'فقال صدق رسول الله فيما بلغ عن ربه']]);
        expect(run('قال أبو عيسى هذا حديث حسن صحيح غريب من هذا الوجه', 'هذا حديث حسن صحيح غريب من هذا الوجه')[0][0]).toBe('same');
    });
});

describe('a quote of two words in marks', () => {
    const source = 'عن تميم الداري أن النبي صلى الله عليه وسلم قال: «الدين النصيحة» قلنا لمن قال: «لله ولكتابه ولرسوله».';
    it.each([
        ['«الدين النصيحة»\nمعنى الحديث: أن النصيحة هي عماد الدين وقوامه.', ['الدين النصيحة']],
        ['1. "الدِّينُ النَّصِيحَةُ" (Muslim 55)\n2. "المؤمن مرآة" (Abu Dawud)', ['الدِّينُ النَّصِيحَةُ', 'المؤمن مرآة']],
    ])('is too short, and is not joined with the text around it: %s', (q, quotes) => {
        expect(run(source, q)).toEqual(quotes.map((t) => ['too_short', t]));
    });
    it('keeps its own source: that book is not compared with the next quote', () => {
        const list = index('المؤمن مرآة المؤمن، والمؤمن أخو المؤمن');
        const { results } = checkHadith('1. "الدِّينُ النَّصِيحَةُ" (Muslim 55)\n2. "المؤمن مرآة المؤمن" (Bukhari)', list, () => false, { bukhari: '', muslim: '', abudawud: '', tirmidhi: '', nasai: '', ibnmajah: '' });
        expect(results.map((r) => [r.wording, r.books?.named])).toEqual([['same', ['bukhari']]]);
    });
    it('a hadith with such marks in it is still found', () => {
        expect(run(source, 'أن النبي صلى الله عليه وسلم قال: «الدين النصيحة» قلنا لمن')[0][0]).toBe('same');
    });
});

const DIR = join(__dirname, '../../docs/hadith-data/v1');
const NAMES = ['hadeethenc', 'bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'];

describe.skipIf(!existsSync(join(DIR, 'bukhari.json')))('posts and answers as people paste them, on the real collections', () => {
    const all: Hadith[] = NAMES.flatMap((n) => JSON.parse(readFileSync(join(DIR, `${n}.json`), 'utf8')));
    const real = new HadithIndex(all);
    const isVerse = verseChecker();
    const check = (q: string) => checkHadith(q, real, isVerse).results;
    const seen = (q: string) => check(q).map((r) => r.wording);
    const WORLD = 'الدنيا سجن المؤمن';
    const MUSLIM = 'المسلم من سلم المسلمون من لسانه ويده';

    it.each([
        'إن الله جميل\nيحب المال',
        `${WORLD}\nوجنة المسلم`,
        `${WORLD}\n\nوجنة المسلم`,
        `قال رسول الله ﷺ:\n${WORLD}\nوجنة المسلم\nرواه مسلم`,
        `${WORLD}\nونار الكافر`,
        `${WORLD}.\nوجنة المسلم 🌹`,
        'الدنيا حبس\nالمؤمن وجنة الكافر',
        'المسلم من سلم المسلمون\nمن يده',
        'لا يؤمن أحدكم\nحتى يحب لأخيه ما يحب لنفسه\nمن الشر',
        'خيركم من تعلم القرآن\nوحفظه',
        'من صام رمضان إيمانا واحتسابا غفر له ما تقدم من ذنبه\nوما تأخر',
        'الكلمة الطيبة صدقة،\nوالابتسامة صدقة',
    ])('a changed short line is never green: %s', (q) => {
        expect(seen(q)).not.toContain('same');
        expect(seen(q)).not.toEqual([]);
    });
    it.each([
        `${WORLD}\nوجنة الكافر`,
        `${WORLD}\nوجنة الكافر\nرواه مسلم`,
        `${WORLD} وجنة الكافر\nجمعة مباركة`,
        `${WORLD} وجنة الكافر\nآمين يا رب`,
        'إنما الأعمال بالنيات\nصباح الخير',
        'إنما الأعمال بالنيات\nوشكرا لكم',
        'إنما الأعمال بالنيات\nوالحمد لله',
        'إنما الأعمال بالنيات\nوالله أعلم',
        'إنما الأعمال بالنيات\nوالسلام عليكم',
        'إنما الأعمال بالنيات\n\nونسأل الله',
        'إنما الأعمال بالنيات\nتأمل معي',
    ])('other short lines do not change a right hadith: %s', (q) => expect(seen(q)).toEqual(['same']));

    it.each(['إن الله مع الصابرين [البقرة: 153]', 'قال تعالى: إن الله مع الصابرين [البقرة: 153]', 'إن الله مع الصابرين (البقرة: 153)', 'إن الله مع الصابرين (سورة البقرة 153)', 'إن مع العسر يسرا [الشرح: 6]\nصدق الله العظيم', 'قال تعالى: إن مع العسر يسرا (الشرح)', 'إن مع العسر يسرا صدق الله العظيم'])(
        'a verse with its surah after it is a verse: %s',
        (q) => {
            const r = check(q);
            expect(r.map((x) => x.wording === 'verse' || x.alsoVerse)).toEqual([true]);
            expect(r[0].quote).not.toContain('الشرح');
        }
    );
    it('a hadith after a verse with its source is still checked', () => {
        const verse = 'قوله تعالى: {وما آتاكم الرسول فخذوه وما نهاكم عنه فانتهوا} [سورة الحشر: 7]، يشير إلى وجوب اتباع ما جاء به النبي محمد صلى الله عليه وسلم.';
        expect(seen(`${verse}\n\nكما قال النبي صلى الله عليه وسلم: "كل أمتي يدخلون الجنة إلا من أبى" (رواه البخاري).`)).toContain('same');
        expect(check(`${verse}\n\nكما قال النبي صلى الله عليه وسلم: "كل أمتي يدخلون الجنة إلا من أبى" (رواه البخاري).`).map((r) => r.quote)).toContain('كل أمتي يدخلون الجنة إلا من أبى');
    });
    it.each(['(ص)', 'ص', '(ص.)', '(صلعم)', 'صلعم', '(صلى الله عليه وسلم)', '(عليه الصلاة والسلام)', '[ص]', '"ص"', '(صلى الله عليه وآله وسلم)', '(عليه السلام)'])('the blessing written as %s', (b) => {
        for (const by of ['قال رسول الله', 'قال النبي', 'قال الرسول', 'عن أبي هريرة أن رسول الله', 'عن النبي']) {
            const said = /^عن/.test(by) ? ' قال' : '';
            expect(seen(`${by} ${b}${said}: المسلم من سلم المسلمون من لسانه ويده`), by).toEqual(['same']);
            expect(seen(`${by} ${b}${said}: المسلم من سلم الناس من لسانه وقلبه`), by).not.toContain('same');
            expect(seen(`${by} ${b}${said}: إنما الأعمال بالنيات`), by).toEqual(['same']);
            expect(seen(`${by} ${b}${said}: حب الوطن من الإيمان`), by).toEqual(['not_found']);
        }
    });
    it('a short form of praise behind another name', () => {
        expect(seen('عن أبي هريرة (رض) عن النبي (ص) قال: المسلم من سلم المسلمون من لسانه ويده')).toEqual(['same']);
        expect(seen('عن علي (ع) قال: قال رسول الله (ص): إنما الأعمال بالنيات')).toEqual(['same']);
        // Sad is also a surah
        expect(words('ص ليس من عزائم السجود')[0].w).toBe('ص');
        expect(words('أفي (ص) سجدة').map((x) => x.w)).toContain('ص');
        expect(words('رض رأس جارية')).toHaveLength(3);
    });
    it('a verse behind its source is a verse', () => {
        for (const q of ['قال الله تعالى في **سورة المائدة (الآية 6)**:\nيا أيها الذين آمنوا إذا قمتم إلى الصلاة فاغسلوا وجوهكم', 'يقول الله تعالى في **(سورة التحريم، الآية 6)**:\nيا أيها الذين آمنوا قوا أنفسكم وأهليكم نارا وقودها الناس والحجارة'])
            expect(seen(q), q).toEqual(['verse']);
    });
    it('a name of a surah that is another word here is not left out', () => {
        expect(seen('قال رسول الله (ص) : لا صلاة بثلاث نيات')).not.toContain('too_short');
        expect(seen('قال رسول الله (ص): المسلم من سلم المسلمون من لسانه ويده')).toEqual(['same']);
        expect(seen('الآيتان من آخر سورة البقرة من قرأهما في ليلة كفتاه')).toEqual(['same']);
        expect(seen('من قرأ بالآيتين من آخر سورة البقرة في نهار كفتاه')).toEqual(['differs']);
        expect(seen('من قرأ بالآيتين من آخر سورة آل عمران في ليلة كفتاه')).toEqual(['differs']);
    });
    it('a changed verse with its surah after it is no verse', () => {
        for (const q of ['إن الله مع الصالحين [البقرة: 153]', 'قال تعالى: إن مع الصبر يسرا [الشرح: 6]']) expect(check(q).some((x) => x.wording === 'verse' || x.wording === 'same'), q).toBe(false);
    });

    it.each(['حديث شريف', '🌹 حديث نبوي شريف 🌹', 'حديث اليوم', 'صباح الخير', 'جمعة مباركة', 'تذكير يومي', '*حديث شريف*', 'من هدي النبي'])('a title on its own line: %s', (title) => {
        for (const q of [MUSLIM, `قال رسول الله ﷺ: ${MUSLIM}`, `قال رسول الله صلى الله عليه وسلم:\n${MUSLIM}`, `عن عبد الله بن عمرو رضي الله عنهما عن النبي ﷺ قال: ${MUSLIM}`]) expect(seen(`${title}\n${q}`), q).toEqual(['same']);
        expect(seen(`${title}\nقال رسول الله ﷺ: المسلم من سلم الناس من لسانه وقلبه`)).not.toContain('same');
    });
    it('a hadith of two words behind a title is too short', () => expect(seen('حديث شريف\nالدين النصيحة')).toEqual(['too_short']));

    it('a long and a short hadith in one list are two hadiths', () => {
        const long = 'إذا مات الإنسان انقطع عنه عمله إلا من ثلاثة: إلا من صدقة جارية، أو علم ينتفع به، أو ولد صالح يدعو له';
        for (const end of ['', ' (HR. Muslim)', ' (رواه مسلم)']) {
            expect(seen(`1. ${long}${end}\n2. الطهور شطر الإيمان${end}`), end).toEqual(['same', 'same']);
            expect(seen(`1. الطهور شطر الإيمان${end}\n2. ${long}${end}`), end).toEqual(['same', 'same']);
        }
    });
    it('a hadith with a part left out is not the same wording', () => {
        expect(seen('إذا مات الإنسان انقطع عنه عمله إلا من ثلاثة أو ولد صالح يدعو له')).not.toContain('same');
    });

    it('typed with no hamza', () => expect(seen('اقروا القران فانه ياتي يوم القيامة شفيعا لاصحابه')).toEqual(['same']));
});
