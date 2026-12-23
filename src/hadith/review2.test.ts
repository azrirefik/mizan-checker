import { describe, it, expect } from 'vitest';
import { checkHadith, NARRATORS_TEXT, NOTE_TEXT, wordingView } from './check';
import { HadithIndex } from './index';
import type { Collection, Hadith } from './types';

// One group for each engine fault found by the second review. Small made-up data.
// famous.test.ts checks chains from all six books on the real data.

let id = 0;
const make = (c: Collection, text: string): Hadith => ({ c, n: String(++id), text, grades: [], gradeState: 'collection', unconfirmed: [] });
const run = (texts: string[], q: string, c: Collection = 'bukhari') => checkHadith(q, new HadithIndex(texts.map((t) => make(c, t))), () => false);

const CHAIN = 'حدثنا عبد الله بن يوسف، أخبرنا مالك، عن نافع، عن عبد الله بن عمر';
const SAID = 'قال رسول الله صلى الله عليه وسلم';
const SOURCE = `${CHAIN}، أن ${SAID.replace('قال ', '')} قال: "لا يبيع بعضكم على بيع بعض".`;
const FAKE = 'حب الوطن من الإيمان';

describe('I1: narrators alone never get a match or a grade', () => {
    const quiet = (r: ReturnType<typeof run>['results'][number]) => {
        expect(r).toMatchObject({ wording: 'too_short', others: [] });
        expect([r.match, r.close, r.grade]).toEqual([undefined, undefined, undefined]);
    };
    it.each([CHAIN, `${CHAIN}.`, `«${CHAIN}»`, `${CHAIN} أن ${SAID.replace('قال ', '')} قال`, 'عن عبد الله بن عمر، عن أبيه', `روى البخاري: ${CHAIN}.`])('%s', (q) => {
        const { results } = run([SOURCE], q);
        expect(results).toHaveLength(1);
        quiet(results[0]);
        expect(results[0].narratorsOnly).toBe('chain');
        expect(wordingView(results[0])).toEqual({ title: 'Only narrators', text: 'This is only the chain of narrators. Paste the hadith itself.', notes: [] });
    });
    it.each([`${CHAIN}.\n${FAKE}`, `${CHAIN}. ${FAKE}`, `روى البخاري: ${CHAIN}.\n${SAID}: ${FAKE}.`, `«${CHAIN}» «${FAKE}»`])('and an invented saying after them is not found: %s', (q) => {
        const { results } = run([SOURCE], q);
        for (const r of results) expect([r.match, r.grade], q).toEqual([undefined, undefined]);
        expect(results.map((r) => r.wording)).toContain('not_found');
    });
    it('the chain with its own saying is still the same wording', () => {
        for (const q of [SOURCE, SOURCE.replace(/"/g, ''), `${CHAIN}\n«لا يبيع بعضكم على بيع بعض»`]) expect(run([SOURCE], q).results[0].wording, q).toBe('same');
    });
    it.each(['أنا محمد بن عبد الله', 'سمع الله لمن حمده', 'الأذى عن طريق المسلمين', 'حدثوا الناس بما يعرفون', 'فأخبرني عن الإيمان بالله'])('a short hadith is not a chain: %s', (q) => {
        expect(run([`قال: "${q}".`], q).results[0].wording).toBe('same');
    });
    it('an introduction alone has its own text', () => {
        for (const q of ['قال رسول الله', SAID, `${SAID}:`]) {
            const [r] = run([SOURCE], q).results;
            quiet(r);
            expect(wordingView(r), q).toEqual({ title: 'Only an introduction', text: NARRATORS_TEXT.intro.text, notes: [] });
        }
        const [r] = run([SOURCE], `${SAID}: تهادوا تحابوا`).results;
        expect([r.wording, r.narratorsOnly, wordingView(r).text]).toEqual(['too_short', undefined, 'Paste at least 3 words.']);
    });
});

describe('I2: "Allah says in His Book" before the words of the Prophet', () => {
    const H = `عن أبي مالك قال: ${SAID}: «الطهور شطر الإيمان والحمد لله تملأ الميزان».`;
    it.each([
        'قال الله تعالى في كتابه الكريم',
        'يقول الله عز وجل في محكم كتابه',
        'قال الله تعالى في كتابه العزيز',
        'قال تعالى في القرآن الكريم',
        'يقول الله تعالى في سورة البقرة',
        'قال الله سبحانه وتعالى في محكم التنزيل',
        'الله تعالى يقول',
        'قوله تعالى',
        'يقول المولى عز وجل',
        'كما قال ربنا في كتابه',
    ])('%s', (intro) => {
        for (const q of [`${intro}: «الطهور شطر الإيمان والحمد لله تملأ الميزان»`, `${intro}: الطهور شطر الإيمان والحمد لله تملأ الميزان`]) {
            const [r] = run([H], q).results;
            expect(r.wording, q).toBe('same');
            expect(wordingView(r).notes, q).toContain(NOTE_TEXT.god);
        }
    });
    it('says nothing when the narration has it too, or when the Prophet is named', () => {
        const Q = `عن أبي ذر قال: ${SAID}: «قال الله تعالى: يا عبادي إني حرمت الظلم على نفسي».`;
        expect(run([Q], 'قال الله تعالى في الحديث القدسي: «يا عبادي إني حرمت الظلم على نفسي»').results[0].godDiffers).toBeUndefined();
        expect(run([H], `${SAID}: «الطهور شطر الإيمان والحمد لله تملأ الميزان»`).results[0].godDiffers).toBeUndefined();
    });
});

describe('I3: what comes next in the sentence', () => {
    const next = (source: string, q: string) => {
        const [r] = run([source], q).results;
        expect(r.wording).toBe('same');
        return { r, text: r.next && r.match!.hadith.text.slice(...r.next) };
    };
    it.each([
        ['قال: "نهيتكم عن زيارة القبور فزوروها".', 'نهيتكم عن زيارة القبور', 'فزوروها'],
        ['قال: "ليس منا من لم يتغن بالقرآن"، وزاد غيره.', 'ليس منا من لم يتغن', 'بالقرآن'],
        ['"إذا التقى المسلمان بسيفيهما، فالقاتل والمقتول في النار، كلهم في هذا سواء عند ربهم".', 'إذا التقى المسلمان بسيفيهما', 'فالقاتل والمقتول في النار، كلهم في هذا سواء'],
    ])('%s', (source, q, want) => {
        const { r, text } = next(source, q);
        expect(text).toBe(want);
        expect(wordingView(r).text).toBe('Every word matches this hadith.');
    });
    it.each([
        ['قال: "من غشنا فليس منا". قال الناس نعم', 'من غشنا فليس منا'],
        ['قال من غشنا فليس منا قال الناس نعم', 'من غشنا فليس منا'],
        ['من غشنا فليس منا', 'من غشنا فليس منا'],
    ])('nothing when the sentence ends: %s', (source, q) => expect(next(source, q).r.next).toBeUndefined());
    it('is left out when a condition follows, which has the stronger text', () => {
        const { r } = next('لا يحل لمسلم أن يهجر أخاه فوق ثلاث ليال', 'لا يحل لمسلم أن يهجر أخاه');
        expect(r.goesOn).toBeDefined();
        expect(r.next).toBeUndefined();
    });
});

describe('minor faults of review 2', () => {
    it("knows at-Tirmidhi's notes that start with \"it is also narrated from\"", () => {
        const T = 'حدثنا سفيان قال: "الكيس من دان نفسه". قال هذا حديث حسن. ويروى عن عمر بن الخطاب قال حاسبوا أنفسكم قبل أن تحاسبوا وتزينوا للعرض الأكبر.';
        const note = (q: string, c: Collection) => run([T], q, c).results[0].match!.note;
        expect(note('حاسبوا أنفسكم قبل أن تحاسبوا', 'tirmidhi')).toBe(true);
        expect(note('الكيس من دان نفسه', 'tirmidhi')).toBe(false);
        expect(note('حاسبوا أنفسكم قبل أن تحاسبوا', 'bukhari')).toBe(false);
    });
    it('does not compare across a full stop into the words of a new speaker', () => {
        const S = 'أشهد أن لا إله إلا الله. قال رسول الله صلى الله عليه وسلم: من قالها دخل الجنة';
        expect(run([S], 'لا إله إلا الله محمد رسول الله').results[0].wording).toBe('not_found');
        // The same speaker, or a quote that has the new speaker too
        expect(run(['من صام يوما في سبيل الله. باعد الله وجهه عن النار'], 'من صام يوما في سبيل الله باعد الله وجهه عن جهنم').results[0].wording).toBe('differs');
        expect(run([S], 'أشهد أن لا إله إلا الله قال رسول الله من قالها دخل النار').results[0].wording).toBe('differs');
    });
    describe('a shown cut with a last piece of 1 or 2 words', () => {
        const FIVE = 'قال: "بني الإسلام على خمس شهادة أن لا إله إلا الله وإقام الصلاة وصوم رمضان".';
        it('shows the longer piece, and says that the rest was not compared', () => {
            for (const q of ['«بني الإسلام على خمس ... وصوم رمضان»', 'بني الإسلام على خمس ... وصوم رمضان']) {
                const { results, uncheckedText } = run([FIVE], q);
                expect(results, q).toHaveLength(1);
                expect(results[0], q).toMatchObject({ wording: 'same', quote: 'بني الإسلام على خمس', joined: 'cut' });
                expect(wordingView(results[0]).notes).toContain(NOTE_TEXT.cut);
                expect(uncheckedText).toBe(true);
            }
        });
        it('but not when the hadith does not have it there', () => {
            for (const tail of ['وحب الوطن', 'وصوم شعبان', 'بني الإسلام']) expect(run([FIVE], `«بني الإسلام على خمس ... ${tail}»`).results.map((r) => r.wording), tail).toEqual(['not_found']);
        });
    });
});
