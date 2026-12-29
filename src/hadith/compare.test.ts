import { describe, it, expect } from 'vitest';
import { checkHadith } from './check';
import { gapParts, type Gaps } from './compare';
import { HadithIndex } from './index';
import type { Collection, Hadith } from './types';
import { BOOK_TEXT, pageView } from './view';
import { words } from './words';

let id = 0;
const make = (c: Collection, text: string, attribution?: string): Hadith => ({
    c,
    n: String(++id),
    text,
    grades: c === 'hadeethenc' ? [{ by: 'HadeethEnc', text: 'صحيح', cls: 'sound' }] : [],
    gradeState: c === 'hadeethenc' ? 'source' : c === 'bukhari' || c === 'muslim' ? 'collection' : 'none',
    unconfirmed: [],
    ...(attribution && { attribution }),
});
const list = [
    make('tirmidhi', 'عن أبي هريرة قال قال رسول الله تبسمك في وجه أخيك لك صدقة وأمرك بالمعروف صدقة'),
    make('bukhari', 'من سن سنة حسنة فله أجرها وأجر من عمل بها'),
    make('bukhari', 'لا يقبل الله صلاة أحدكم إذا أحدث حتى يتوضأ'),
    make('muslim', 'لا تقبل صلاة بغير طهور ولا صدقة من غلول'),
    make('ibnmajah', 'لا يقبل الله صلاة بغير طهور ولا صدقة من غلول'),
    make('hadeethenc', 'صلوا كما رأيتموني أصلي فإذا حضرت الصلاة', 'متفق عليه'),
    make('bukhari', 'ارجعوا إلى أهليكم وصلوا كما رأيتموني أصلي'),
    make('hadeethenc', 'لا ضرر ولا ضرار في هذا الدين كله', 'رواه ابن ماجه والدارقطني'),
    make('abudawud', 'كل بيمينك وكل مما يليك يا غلام'),
    make('nasai', 'كل بيمينك وكل مما يليك يا غلام'),
    make('muslim', 'والله لا يؤمن عبد بهذا الأمر العظيم حقا إلا من صدق'),
    make('tirmidhi', 'لا يؤمن عبد بهذا الأمر العظيم حقا أبدا'),
    make('bukhari', 'حدثنا أبو الوليد، حدثنا سلم بن زرير، عن عمران بن حصين، عن النبي قال " اطلعت في الجنة فرأيت أكثر أهلها الفقراء "'),
    make('muslim', 'وحدثنا زهير بن حرب، حدثنا إسماعيل، عن أيوب، عن ابن عباس قال " اطلعت في الجنة فرأيت أكثر أهلها الفقراء "'),
    make('hadeethenc', 'خير الناس أنفعهم للناس في كل زمان', 'متفق عليه واللفظ بنحوه لمسلم'),
    make('hadeethenc', 'أحب البلاد إلى الله مساجدها في كل زمان', 'رواه النسائي في الكبرى'),
    make('bukhari', 'التسبيح للرجال والتصفيح للنساء'),
    make('muslim', 'التسبيح للرجال والتصفيق للنساء'),
    { ...make('muslim', 'ما لم تسمعوا أنتم ولا آباؤكم فإياكم وإياهم'), gradeState: 'intro' as const },
];
const index = new HadithIndex(list);
const none: Gaps = { bukhari: '', muslim: '', abudawud: '', tirmidhi: '', nasai: '', ibnmajah: '' };
const see = (t: string, gaps: Gaps | undefined = none) => pageView(t, checkHadith(t, index, () => false, gaps)).results.map((r) => r.book);
const one = (t: string, gaps?: Gaps) => see(t, gaps)[0];
const SMILE = 'تبسمك في وجه أخيك لك صدقة';

describe('the book that the text names', () => {
    it('has the words', () => {
        expect(one(`«${SMILE}» رواه الترمذي`)).toEqual({ lines: ["Your text names Jami' at-Tirmidhi. These words are in it.", BOOK_TEXT.number] });
        expect(one('«كل بيمينك وكل مما يليك» رواه أبو داود والنسائي')!.lines[0]).toBe("Your text names Sunan Abu Dawud and Sunan an-Nasa'i. These words are in both.");
    });
    it('has nothing close: amber, and where the words are', () => {
        expect(one(`«${SMILE}» رواه البخاري`)).toEqual({
            title: 'Check the book',
            lines: [
                `Your text names Sahih al-Bukhari. We did not find these words there. We found them in Jami' at-Tirmidhi, no. ${list[0].n}.`,
                'The named book may have this hadith in other words.',
            ],
        });
        expect(one(`«${SMILE}» متفق عليه`)!.lines).toEqual([
            `Your text names Sahih al-Bukhari and Sahih Muslim. We did not find these words there. We found them in Jami' at-Tirmidhi, no. ${list[0].n}.`,
            'The named books may have this hadith in other words.',
        ]);
    });
    it('gives the source line of HadeethEnc, unchanged, when only HadeethEnc has the words', () => {
        expect(one('«لا ضرر ولا ضرار في هذا الدين» رواه مسلم')!.lines[0]).toBe(
            'Your text names Sahih Muslim. We did not find these words there. HadeethEnc has them, and gives this source: رواه ابن ماجه والدارقطني'
        );
    });
    it('is named by HadeethEnc: says that it is HadeethEnc who says so', () => {
        const r = one('«صلوا كما رأيتموني أصلي» رواه مسلم')!;
        expect(r.title).toBeUndefined();
        expect(r.lines).toEqual(['Your text names Sahih Muslim. HadeethEnc gives it as a source of this hadith.', BOOK_TEXT.number]);
    });
    it('has the hadith in other words: a small line', () => {
        const r = one('«لا يقبل الله صلاة بغير طهور» رواه مسلم')!;
        expect(r.title).toBeUndefined();
        expect(r.lines).toEqual(['Your text names Sahih Muslim. Our copy does not have these exact words. It may have this hadith in other words.']);
    });
    it('has it with only one or two words changed: silent, because editions of a book differ that much', () => {
        expect(one('«ارجعوا إلى أهليكم وصلوا كما رأيتموني أفعل» رواه البخاري')).toBeUndefined();
        const t = 'لا تقبل صلاة بغير طهور ولا صدقة من غلول';
        expect(one(`«${t}» رواه ابن ماجه`)).toBeUndefined();
        expect(one(`«${t}» رواه مسلم`)!.lines[0]).toContain('These words are in it.');
    });
    it('is one of two, and only one has the words: a small line', () => {
        const r = one('«من سن سنة حسنة فله أجرها» رواه البخاري ومسلم')!;
        expect(r.title).toBeUndefined();
        expect(r.lines).toEqual([
            'Your text names Sahih al-Bukhari and Sahih Muslim. These words are in Sahih al-Bukhari. Our copy of Sahih Muslim does not have these exact words. It may have this hadith in other words.',
            BOOK_TEXT.number,
        ]);
    });
    it('is not one of ours', () => {
        expect(one(`«${SMILE}» رواه أحمد`)).toEqual({ lines: ['Your text names Musnad Ahmad. Mizan does not have it, so this was not checked.'] });
        const both = one(`«${SMILE}» رواه أحمد والترمذي`)!;
        expect(both.lines).toContain('Your text also names Musnad Ahmad. Mizan does not have it, so that was not checked.');
        // One of them was not checked, so this is no reason for a warning.
        expect(one(`«${SMILE}» رواه أحمد ومسلم`)!.title).toBeUndefined();
    });
    it('says nothing when no book is named, or only the meaning is claimed', () => {
        expect(one(`«${SMILE}»`)).toBeUndefined();
        expect(one(`«${SMILE}» رواه مسلم بمعناه`)).toBeUndefined();
        expect(one(`«${SMILE}» على شرط مسلم`)).toBeUndefined();
    });
    it('says nothing when the wording is not the same', () => {
        for (const t of ['«تبسمك في وجه جارك لك صدقة وأمرك بالمعروف» رواه البخاري', '«كلام لم يرد في أي كتاب من الكتب» رواه البخاري', '«صدقة» رواه البخاري']) expect([t, one(t)]).toEqual([t, undefined]);
    });
    it('a pasted chain of narrators is not part of the words', () => {
        const chain = 'حدثنا أبو الوليد، حدثنا سلم بن زرير، عن عمران بن حصين، عن النبي قال " اطلعت في الجنة فرأيت أكثر أهلها الفقراء "';
        expect(one(`${chain}\nرواه مسلم`)!.lines[0]).toBe('Your text names Sahih Muslim. These words are in it.');
        expect(one(`${chain}\nرواه الترمذي`)!.title).toBe('Check the book');
    });
    it('is never doubted when the source line of HadeethEnc mentions it in any way', () => {
        expect(one('«خير الناس أنفعهم للناس» متفق عليه')).toBeUndefined();
        expect(one('«أحب البلاد إلى الله مساجدها» رواه النسائي')).toBeUndefined();
        expect(one('«أحب البلاد إلى الله مساجدها» رواه مسلم')!.title).toBe('Check the book');
    });
    it('has a short quote with one word changed: never amber', () => {
        expect(one('«التسبيح للرجال والتصفيح للنساء» رواه مسلم')).toEqual({ lines: ['Your text names Sahih Muslim. Our copy does not have these exact words. It may have this hadith in other words.'] });
    });
    it('no amber for one book when we are not sure about another one that is named', () => {
        const t = '«ارجعوا إلى أهليكم وصلوا كما رأيتموني أفعل» رواه البخاري والترمذي';
        expect(checkHadith(t, index, () => false, none).results[0].wording).toBe('differs');
        // Bukhari has it with one word changed, so we say nothing about it.
        const u = '«لا تقبل صلاة بغير طهور ولا صدقة من غلول» رواه ابن ماجه والترمذي';
        expect(one(u)!.title).toBeUndefined();
    });
    it('is Sahih Muslim, but only its introduction', () => {
        expect(one('«ما لم تسمعوا أنتم ولا آباؤكم» رواه مسلم')!.lines[0]).toBe('Your text names Sahih Muslim. These words are in it, in the introduction.');
    });
    it('uses the plural for two books', () => {
        expect(one('«لا ضرر ولا ضرار في هذا الدين» رواه أحمد والبخاري ومسلم')!.lines[0]).toBe(
            'Your text names Sahih al-Bukhari and Sahih Muslim. Our copies do not have these exact words. They may have this hadith in other words.'
        );
        expect(one('«صلوا كما رأيتموني أصلي فإذا حضرت الصلاة» رواه البخاري ومسلم')!.lines[0]).toBe(
            'Your text names Sahih al-Bukhari and Sahih Muslim. HadeethEnc gives them as sources of this hadith.'
        );
    });
    it('changes nothing else', () => {
        const strip = (t: string, gaps?: Gaps) => pageView(t, checkHadith(t, index, () => false, gaps)).results.map(({ book: _, ...r }) => r);
        const t = `«${SMILE}» رواه البخاري`;
        expect(strip(t, none)).toEqual(strip(t));
    });
    it('takes each source for its own quote', () => {
        const r = see(`1. «${SMILE}» رواه الترمذي\n2. «من سن سنة حسنة فله أجرها» رواه الترمذي`);
        expect(r.map((x) => x!.title)).toEqual([undefined, 'Check the book']);
    });
});

describe('gaps in our copy', () => {
    const text = `«${SMILE}» رواه البخاري`;
    it('a book is not judged when another copy of it has the words', () => {
        expect(one(text, { ...none, bukhari: 'قال رسول الله تبسمك في وجه اخيك لك صدقه وامرك' })).toBeUndefined();
        expect(one(text, { ...none, bukhari: 'قال رسول الله تبسمك يوما\nوجه اخيك' })!.title).toBe('Check the book');
        // The words are split over two parts that overlap, as gapParts leaves them.
        expect(one(text, { ...none, bukhari: 'تبسمك في وجه اخيك لك\nفي وجه اخيك لك صدقه' })).toBeUndefined();
    });
    it('no amber line when another copy has it in other words', () => {
        expect(one(text, { ...none, bukhari: 'تبسمك يا هذا في وجه اخيك صدقه' })!.title).toBeUndefined();
    });
    it('without the list, only what is found is said', () => {
        const old = (t: string) => pageView(t, checkHadith(t, index, () => false)).results[0].book;
        expect(old(text)).toBeUndefined();
        expect(old(`«${SMILE}» رواه الترمذي`)!.lines[0]).toContain('These words are in it.');
    });
    it('is silent when the book has the words, but goes on with "except"', () => {
        const t = 'لا يؤمن عبد بهذا الأمر العظيم حقا';
        expect(one(`«${t}» رواه مسلم`)).toBeUndefined();
    });
    it('gapParts gives every run of words that ours does not have, and no more', () => {
        const ours = ['ا ب ج د ه و ز ح ط'];
        expect(gapParts(ours, ['ا ب ج د ه و ز ح ط'])).toEqual([]);
        expect(gapParts(ours, ['ا ب ج د ه و س ح ط ي'])).toEqual(['ج د ه و س ح ط ي']);
        expect(gapParts(ours, ['ك ل م ن س ع', 'ك ل م ن س ع'])).toEqual(['ك ل م ن س ع']);
        expect(gapParts(ours, ['ك ل'])).toEqual(['ك ل']);
    });
});

describe('searching in one book', () => {
    it('close() can look in one book only', () => {
        const q = 'لا يقبل الله صلاة بغير طهور أبدا';
        expect(index.close(q)!.hadith.c).toBe('ibnmajah');
        expect(index.close(q, 'nasai')).toBeNull();
    });
    it('hasRun finds words side by side in one book', () => {
        const has = (t: string, c: Collection) => index.hasRun(words(t).map((x) => x.w), c);
        expect(has('لا تقبل صلاة بغير طهور', 'muslim')).toBe(true);
        expect(has('لا تقبل صلاة بغير طهور', 'bukhari')).toBe(false);
        expect(has('طهور بغير صلاة', 'muslim')).toBe(false);
    });
});
