import { describe, it, expect } from 'vitest';
import { words } from './words';

const f = (t: string) => words(t).map((x) => x.w).join(' ');

describe('words', () => {
    it('ignores vowel marks, tatweel and direction marks', () =>
        expect(f('\u200fإِنَّمَا الأَعْـــمَالُ بِالنِّيَّاتِ')).toBe(f('إنما الأعمال بالنيات')));

    it.each(['ﷺ', 'صلى الله عليه وسلم', 'صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ', 'صلى الله عليه وآله وسلم', '(صلى الله عليه وسلم)'])(
        'drops the praise %s',
        (p) => expect(f(`قال رسول الله ${p} من غشنا فليس منا`)).toBe(f('قال رسول الله من غشنا فليس منا'))
    );

    it('keeps praise words that belong to the hadith', () =>
        expect(f('صلى الله عليه بها عشرا')).toBe('صلي الله عليه بها عشرا'));

    it('keeps a negation', () => expect(f('لا ضرر ولا ضرار')).not.toBe(f('ضرر ولا ضرار')));

    it('opens the ligature for Allah', () => expect(f('ﷲ أكبر')).toBe(f('الله أكبر')));

    it('points back at the original text', () => {
        const t = '«مَنْ غَشَّنَا»';
        expect(words(t).map((x) => t.slice(x.start, x.end))).toEqual(['مَنْ', 'غَشَّنَا']);
    });

    it('does not join words across punctuation or digits', () => expect(f('قال،ثم 12 قام')).toBe('قال ثم قام'));

    it('returns nothing for text with no Arabic letters', () => expect(words('Hello 123 ﴿﴾')).toEqual([]));
});
