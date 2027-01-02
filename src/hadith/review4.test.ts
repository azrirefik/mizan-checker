import { describe, it, expect } from 'vitest';
import { checkHadith } from './check';
import { HadithIndex } from './index';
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
        ['اقرءوا', 'اقرؤوا', 'اقرووا', 'اقرأوا'],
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
