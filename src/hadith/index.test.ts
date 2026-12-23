import { describe, it, expect } from 'vitest';
import { HadithIndex, rank } from './index';
import type { Collection, GradeClass, Hadith } from './types';
import { words } from './words';

let id = 0;
const h = (text: string, c: Collection = 'hadeethenc', extra: Partial<Hadith> = {}): Hadith => ({
    c,
    n: String(++id),
    text,
    grades: c === 'hadeethenc' ? [{ by: 'HadeethEnc', text: 'صحيح', cls: 'sound' }] : [],
    gradeState: c === 'hadeethenc' ? 'source' : c === 'bukhari' || c === 'muslim' ? 'collection' : 'none',
    unconfirmed: [],
    ...extra,
});
const graded = (text: string, c: Collection, cls: GradeClass) =>
    h(text, c, { gradeState: c === 'hadeethenc' ? 'source' : 'confirmed', grades: [{ by: 'X', text: cls, cls }] });
const INTENT = 'سمعت رسول الله صلى الله عليه وسلم يقول: «إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى»';
const same = (text: string, quote: string) => new HadithIndex([h(text)]).same(quote).length === 1;

describe('same wording', () => {
    it('finds a piece of a hadith and points at the original text', () => {
        const [m] = new HadithIndex([h('حديث آخر عن الصلاة'), h(INTENT)]).same('إنما الأعمال بالنيات');
        expect(m.hadith.text).toBe(INTENT);
        expect(INTENT.slice(m.start, m.end)).toBe('إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ');
        expect(words(INTENT).slice(m.from, m.to).map((x) => x.w)).toEqual(['انما', 'الاعمال', 'بالنيات']);
        expect(m.lead).toBeUndefined();
    });

    it('needs 3 words', () => {
        expect(same(INTENT, 'الأعمال بالنيات')).toBe(false);
        expect(same(INTENT, '')).toBe(false);
    });

    it('never matches inside a word', () => {
        expect(same('من غشنا فليس منا', 'من غشنا فليس من')).toBe(false);
        expect(same('من غشنا فليس منا', 'ن غشنا فليس منا')).toBe(false);
    });

    it('never matches across two hadiths', () =>
        expect(new HadithIndex([h('الدين النصيحة لله'), h('ولرسوله ولأئمة المسلمين')]).same('النصيحة لله ولرسوله ولأئمة')).toEqual([]));

    it.each([
        ['a word changed', 'إنما الأعمال بالقلوب'],
        ['one letter changed', 'إنما الأعمال بالنيان'],
        ['a word added', 'إنما الأعمال كلها بالنيات'],
        ['a word missing', 'الأعمال بالنيات لكل امرئ ما نوى'],
        ['wrong order', 'إنما بالنيات الأعمال'],
        ['a digit added', 'إنما الأعمال 5 بالنيات'],
        ['a foreign word added', 'إنما الأعمال not بالنيات'],
        ['a foreign letter stuck to the last word', 'إنما الأعمال بالنياتپ'],
    ])('rejects %s', (_, q) => expect(same(INTENT, q)).toBe(false));

    it('ignores footnote numbers and tags', () => {
        expect(same(INTENT, 'إنما الأعمال [1] بالنيات')).toBe(true);
        expect(same(INTENT, 'إنما الأعمال (٢) <b>بالنيات</b>')).toBe(true);
    });

    it('accepts a stray number that the source itself has', () => {
        expect(same('كتب إلى أن4661 - وحدثنا ابن رافع', 'كتب إلى أن4661 - وحدثنا ابن رافع')).toBe(true);
        expect(same('كتب إلى أن4661 - وحدثنا ابن رافع', 'كتب إلى أن 77 وحدثنا ابن رافع')).toBe(false);
    });

    it('tells قال from قيل', () => expect(same('قال له رجل من القوم', 'قيل له رجل من القوم')).toBe(false));
});

describe('a leading and / so', () => {
    it.each([
        ['ومن غشنا فليس منا', 'من غشنا فليس منا', 'missing'],
        ['من غشنا فليس منا', 'ومن غشنا فليس منا', 'extra'],
        ['من غشنا فليس منا', 'فمن غشنا فليس منا', 'extra'],
        ['وصلوا كما رأيتموني أصلي', 'صلوا كما رأيتموني أصلي', 'missing'],
        ['ثم قال له الرجل', 'وثم قال له الرجل', undefined],
    ])('%s / %s', (text, q, lead) => {
        const [m] = new HadithIndex([h(text), h('كلمات أخرى صلوا')]).same(q);
        expect(m?.lead).toBe(lead);
        expect(!!m).toBe(lead !== undefined);
    });

    it.each([
        ['وجد رجل كنزا في داره', 'جد رجل كنزا في داره'], // found / grandfather
        ['فقر يخافه على أمته', 'قر يخافه على أمته'],
        ['والله لا يؤمن من لا يأمن جاره', 'الله لا يؤمن من لا يأمن جاره'], // an oath
        ['وكل الله بالرحم ملكا', 'كل الله بالرحم ملكا'], // entrusted / all
        ['فُضِّلْتُ على الأنبياء بست', 'ضلت على الأنبياء بست'], // favoured / went astray
        ['وَلَاءُ العبد لمن أعتقه', 'لا العبد لمن أعتقه'],
    ])('does not strip a letter of the word itself: %s', (text, q) => {
        expect(new HadithIndex([h(text), h('كلمات أخرى جد قر كل ضلت لا')]).same(q)).toEqual([]);
    });

    it('learns from the collections when the letter belongs to the word', () => {
        const all = [h('وهبت نفسي للنبي الكريم'), h('هبت ريح شديدة'), h('جاءت فوهبت له')];
        expect(new HadithIndex(all).same('هبت نفسي للنبي الكريم')).toEqual([]);
        const plain = [h('ضلت على الأنبياء بست'), h('قال ففضلت بها')];
        expect(new HadithIndex(plain).same('فضلت على الأنبياء بست')).toEqual([]);
    });

    it('does not trade and for so, and only looks at the first word', () => {
        expect(same('ومن غشنا فليس منا', 'فمن غشنا فليس منا')).toBe(false);
        expect(same('من غشنا فليس منا', 'من غشنا وليس منا')).toBe(false);
        expect(same('من غشنا فليس منا', 'من غشنا ليس منا')).toBe(false);
    });
});

describe('a negation left out at the edge', () => {
    const FAITH = 'قال: لا يؤمن أحدكم حتى يحب لأخيه ما يحب لنفسه';
    it('is never the same wording', () => {
        expect(same(FAITH, 'يؤمن أحدكم حتى يحب لأخيه')).toBe(false);
        expect(same(FAITH, 'لا يؤمن أحدكم حتى يحب لأخيه')).toBe(true);
        expect(same('لا ضرر ولا ضرار', 'ضرر ولا ضرار')).toBe(false);
        expect(same('ولم يكن له كفوا أحد', 'يكن له كفوا أحد')).toBe(false);
    });
    it('shows the missing word when the quote is long enough', () => {
        const c = new HadithIndex([h(FAITH)]).close('يؤمن أحدكم حتى يحب لأخيه ما يحب لنفسه')!;
        expect(c.ops[0]).toMatchObject({ op: 'missing', h: 1 });
        expect(FAITH.slice(...c.ops[0].textRange!)).toBe('لا');
        expect(c.score).toBeCloseTo(1 - 1 / 8);
    });
    it('allows a separate "no" before the quote', () =>
        expect(same('قالوا: أفلا نتكل؟ قال: لا، اعملوا فكل ميسر', 'اعملوا فكل ميسر')).toBe(true));
    it('does not accept a quote that stops just before "except"', () => {
        const t = 'لا صلاة بعد إقامة الصلاة إلا المكتوبة';
        expect(same(t, 'لا صلاة بعد إقامة الصلاة')).toBe(false);
        expect(same(t, t)).toBe(true);
        expect(same('إن دماءكم حرام عليكم ألا كل شيء موضوع', 'إن دماءكم حرام عليكم')).toBe(true);
        expect(same('إذا خطب إليكم من ترضون دينه فزوجوه. إلا تفعلوا تكن فتنة', 'إذا خطب إليكم من ترضون دينه فزوجوه')).toBe(true);
    });
    it('does not take "indeed" or "no, by Allah" for a negation', () => {
        expect(same('فقال أما إنهما ليعذبان في كبير', 'إنهما ليعذبان في كبير')).toBe(true);
        expect(same('ولا والله ما مست يده يد امرأة', 'والله ما مست يده يد امرأة')).toBe(true);
    });
});

describe('order and confirmation', () => {
    const T = 'المسلم من سلم المسلمون من لسانه';
    it('puts the best supported first, stable within a level', () => {
        const all = [
            h(T, 'nasai', { gradeState: 'none' }),
            h(T, 'tirmidhi', { gradeState: 'unconfirmed' }),
            h(T, 'muslim', { gradeState: 'intro' }),
            graded(T, 'abudawud', 'weak'),
            graded(T, 'hadeethenc', 'partial'),
            graded(T, 'ibnmajah', 'good'),
            h(T, 'muslim'),
            h(T, 'bukhari'),
            graded(T, 'hadeethenc', 'good'),
        ];
        const got = new HadithIndex(all).same(T).map((m) => all.indexOf(m.hadith));
        expect(got).toEqual([8, 6, 7, 5, 3, 4, 2, 1, 0]);
        expect(got.map((i) => rank(all[i]))).toEqual([0, 1, 1, 2, 4, 4, 5, 6, 7]);
    });

    it('is not confirmed when it touches a range only one text has', () => {
        const one = h(T, 'nasai', { unconfirmed: [[3, 5]] });
        const q = 'سلم المسلمون من لسانه';
        expect(new HadithIndex([one]).same(q)[0].wordingConfirmed).toBe(false);
        expect(new HadithIndex([one]).same('المسلم من سلم')[0].wordingConfirmed).toBe(true);
        expect(new HadithIndex([one, h(T, 'nasai')]).same(q)[0].wordingConfirmed).toBe(false);
        expect(new HadithIndex([one, h(T, 'muslim')]).same(q).every((m) => m.wordingConfirmed)).toBe(true);
    });

    it('uses the confirmed place when a phrase repeats', () => {
        const [m] = new HadithIndex([h('من غش فليس منا ثم من غش فليس منا', 'nasai', { unconfirmed: [[0, 4]] })]).same('من غش فليس منا');
        expect(m).toMatchObject({ from: 5, to: 9, wordingConfirmed: true });
    });

    it("marks the author's note", () => {
        const i = new HadithIndex([h('من غش فليس منا. قال أبو عيسى هذا حديث حسن صحيح', 'tirmidhi')]);
        expect(i.same('من غش فليس منا')[0].note).toBe(false);
        expect(i.same('هذا حديث حسن صحيح')[0].note).toBe(true);
        expect(i.same('فليس منا قال أبو عيسى هذا')[0].note).toBe(true);
    });
});

describe('close wording', () => {
    const T = 'قال: المسلم من سلم المسلمون من لسانه ويده والمهاجر من هجر';
    const i = new HadithIndex([h('كلام آخر لا صلة له بهذا'), h(T)]);

    it('needs 6 words', () => expect(i.close('المسلم من سلم الناس من')).toBeNull());

    it('marks one changed word at the right place in both texts', () => {
        const q = 'المسلم من سلم «الناس» من لسانه ويده والمهاجر';
        const c = i.close(q)!;
        expect(c.score).toBe(1 - 1 / 8);
        expect(c.ops.map((o) => o.op)).toEqual(['same', 'same', 'same', 'changed', 'same', 'same', 'same', 'same']);
        const o = c.ops[3];
        expect([o.q, o.h]).toEqual([3, 4]);
        expect(q.slice(...o.quoteRange!)).toBe('الناس');
        expect(T.slice(...o.textRange!)).toBe('المسلمون');
        expect(T.slice(c.start, c.end)).toBe('المسلم من سلم المسلمون من لسانه ويده والمهاجر');
    });

    it('marks added and missing words', () => {
        expect(i.close('المسلم من سلم جميع المسلمون من لسانه ويده')!.ops.filter((o) => o.op !== 'same')).toMatchObject([{ op: 'added', q: 3 }]);
        expect(i.close('المسلم من سلم المسلمون لسانه ويده والمهاجر')!.ops.filter((o) => o.op !== 'same')).toMatchObject([{ op: 'missing', h: 5 }]);
    });

    it('marks a number that was put in', () => {
        const q = 'المسلم من سلم المسلمون 7 من لسانه ويده';
        const [o] = i.close(q)!.ops.filter((x) => x.op !== 'same');
        expect(o.op).toBe('added');
        expect(q.slice(...o.quoteRange!)).toBe('7');
    });

    it('is null under 75%', () => {
        expect(i.close('المسلم من سلم الناس من يده ولسانه والمهاجر')).toBeNull();
        expect(i.close('كلمات لا توجد في أي مكان هنا أبدا')).toBeNull();
    });

    it('prefers the better supported hadith when two are equally near', () => {
        const all = [h(T, 'nasai'), h(T, 'bukhari')];
        expect(new HadithIndex(all).close('المسلم من سلم الناس من لسانه ويده')!.hadith.c).toBe('bukhari');
    });
});
