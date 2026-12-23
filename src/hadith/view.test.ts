import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { checkHadith, MAX_QUOTES, MESSAGE_TEXT, NOTE_TEXT } from './check';
import { GRADE_TEXT, gradeView } from './grade';
import { HadithIndex } from './index';
import type { Collection, Grade, Hadith } from './types';
import { GRADE_MEANING, MAX_FULL, NO_LINK, PAGE_TEXT, pageView, segments, type Seg } from './view';

let id = 0;
const make = (c: Collection, text: string, gradeState: Hadith['gradeState'], ...grades: Grade[]): Hadith => ({ c, n: String(++id), text, grades, gradeState, unconfirmed: [] });
const sahih: Grade = { by: 'HadeethEnc', text: 'صحيح', cls: 'sound' };
const list = [
    make('hadeethenc', 'عن عمر رضي الله عنه قال: «إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى»، متفق عليه', 'source', sahih),
    make('bukhari', 'المسلم من سلم المسلمون من لسانه ويده والمهاجر من هجر ما نهى الله عنه', 'collection'),
    make('bukhari', 'فقرأ قل هو الله أحد الله الصمد ثم ركع', 'collection'),
];
const index = new HadithIndex(list);
const isVerse = (t: string) => ['إن الله مع الصابرين', 'قل هو الله أحد الله الصمد'].includes(t.trim());
const see = (t: string) => pageView(t, checkHadith(t, index, isVerse));
const join = (s: Seg[]) => s.map((x) => x.t).join('');
const marked = (s: Seg[], k: string) => s.filter((x) => x.k === k).map((x) => x.t);

describe('what the page shows', () => {
    it('same wording: the quote, and the full narration with the same words marked', () => {
        const { results, summary, notices } = see('إنما الأعمال بالنيات');
        expect([results.length, summary, notices]).toEqual([1, undefined, []]);
        const [r] = results;
        expect(r).toMatchObject({ wording: 'same', title: 'Same wording', yours: [{ t: 'إنما الأعمال بالنيات', k: 'match' }] });
        expect(r.aside).toBeUndefined();
        expect(join(r.hadith!.text!)).toBe(list[0].text);
        expect(marked(r.hadith!.text!, 'match')).toEqual(['إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ']);
    });

    it('says beside the title that only a part was compared', () => {
        const part = see('قال رسول الله صلى الله عليه وسلم: إنما الأعمال بالنيات').results[0];
        expect(part).toMatchObject({ title: 'Same wording', aside: NOTE_TEXT.part });
        expect(part.notes).not.toContain(NOTE_TEXT.part);
        expect(marked(part.yours, 'match')).toEqual(['إنما الأعمال بالنيات']);
        const answer = see('The Prophet said: "إنما الأعمال بالنيات" and more.').results[0];
        expect(answer).toMatchObject({ title: 'Same wording', aside: PAGE_TEXT.onlyQuote });
    });

    it('differs: marks and a list, each side from its own text', () => {
        const [r] = see('المسلم من سلم الناس من لسانه ويده دائما والمهاجر من ما نهى الله عنه').results;
        expect(r.wording).toBe('differs');
        expect(r.differences).toEqual([
            { k: 'changed', yours: 'الناس', theirs: 'المسلمون' },
            { k: 'added', yours: 'دائما' },
            { k: 'missing', theirs: 'هجر' },
        ]);
        expect([marked(r.yours, 'changed'), marked(r.yours, 'added')]).toEqual([['الناس'], ['دائما']]);
        expect([marked(r.theirs!, 'changed'), marked(r.theirs!, 'missing')]).toEqual([['المسلمون'], ['هجر']]);
        expect(r.gradeOf).toBe(GRADE_TEXT.original);
        expect(r.grade!.notes).not.toContain(GRADE_TEXT.original);
    });

    it('several quotes: a summary and what was not checked', () => {
        const v = see('الأول «إنما الأعمال بالنيات» والثاني «المسلم من سلم المسلمون» والثالث «كلام غير موجود هنا» والرابع «إن الله مع الصابرين»');
        expect(v.summary).toBe('4 quotes: 2 same wording, 1 not found, 1 Quran verse');
        expect(v.notices).toEqual([PAGE_TEXT.outside]);
        expect(v.results.map((r) => r.aside)).toEqual([PAGE_TEXT.onlyQuote, PAGE_TEXT.onlyQuote, undefined, undefined]);
        expect(v.results[2]).toMatchObject({ others: [], differences: [] });
        expect([v.results[2].grade, v.results[2].hadith]).toEqual([undefined, undefined]);
        expect(v.results[3].verse).toBe('إن الله مع الصابرين');
    });

    it('says how many quotes were left out', () => {
        const text = Array.from({ length: MAX_QUOTES + 4 }, () => '«إنما الأعمال بالنيات»').join(' ');
        expect(see(text).notices).toContain(PAGE_TEXT.limit(MAX_QUOTES + 4, MAX_QUOTES));
    });

    it('verse marks with no verse', () => {
        expect(see('﴿إنما الأعمال بالنيات﴾').results[0]).toMatchObject({ markedAsVerse: PAGE_TEXT.markedAsVerse, verse: 'إنما الأعمال بالنيات' });
        const both = see('﴿قل هو الله أحد الله الصمد﴾').results[0];
        expect([both.wording, both.markedAsVerse, !!both.verse]).toEqual(['same', undefined, true]);
    });

    it('messages', () => {
        expect(see('Actions are by intentions')).toEqual({ message: MESSAGE_TEXT.no_arabic, notices: [PAGE_TEXT.noArabicHelp], results: [] });
        expect(see('ا'.repeat(50_001))).toMatchObject({ message: MESSAGE_TEXT.too_long, results: [] });
    });

    it('shortens a long quote at a space', () => {
        const words = Array.from({ length: 200 }, (_, i) => (i % 2 ? 'كلام' : 'طويل'));
        const { yours } = see(words.join(' ')).results[0];
        expect(join(yours).length).toBeLessThan(450);
        for (const w of join(yours).split(/\s+/)) expect(['كلام', 'طويل', '…']).toContain(w);
    });

    it('a phrase in very many hadiths: all are listed, the first ones with their text', () => {
        const many = new HadithIndex(Array.from({ length: 230 }, (_, i) => make('bukhari', `كلمات شائعة جدا ${'ابتثجحخدذر'[i % 10]}`, 'collection')));
        const [r] = pageView('كلمات شائعة جدا', checkHadith('كلمات شائعة جدا', many, isVerse)).results;
        expect(r.others).toHaveLength(229);
        expect(r.others.filter((o) => o.text)).toHaveLength(MAX_FULL);
        expect(r.others[228].grade.title).toContain('Sahih al-Bukhari');
    });

    it('marks whole words only, and never changes the text', () => {
        const all: Hadith[] = ['hadeethenc', 'nasai'].flatMap((n) => JSON.parse(readFileSync(`docs/hadith-data/v1/${n}.json`, 'utf8')) as Hadith[]);
        for (const h of all.filter((_, i) => i % 40 === 0)) {
            const mid = Math.floor(h.text.length / 2);
            const s = segments(h.text, 0, h.text.length, [
                { start: mid, end: mid + 1, k: 'changed' },
                { start: mid + 9, end: mid + 12, k: 'missing' },
            ]);
            expect(join(s)).toBe(h.text);
            for (let i = 1; i < s.length; i++) expect(/[\p{L}\p{M}]$/u.test(s[i - 1].t) && /^[\p{L}\p{M}]/u.test(s[i].t)).toBe(false);
        }
    });

    it('has a plain line for each grade meaning', () => {
        const meaning = (cls: Grade['cls']) => gradeView(make('abudawud', 'نص', 'confirmed', { by: 'x', text: 'y', cls })).lines[0].meaning;
        for (const cls of ['sound', 'good', 'weak', 'fabricated'] as const) expect(GRADE_MEANING[meaning(cls)]).toBeTruthy();
    });

    it('gives no Sunnah.com link for the numbers that the audit found different', () => {
        const { collections } = JSON.parse(readFileSync('hadith-data/audit.json', 'utf8'));
        const different = Object.entries<any>(collections).flatMap(([c, x]) => (x.numbers?.different ?? []).map((n: string) => `${c}:${n}`));
        expect([...NO_LINK].sort()).toEqual(different.sort());
    });
});
