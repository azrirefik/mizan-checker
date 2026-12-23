import { describe, it, expect } from 'vitest';
import { checkHadith, MAX_CHARS, MAX_QUOTES, MESSAGE_TEXT, NOTE_TEXT, WORDING_TEXT, wordingView } from './check';
import { GRADE_TEXT, gradeView } from './grade';
import { HadithIndex } from './index';
import type { Collection, Grade, GradeClass, Hadith } from './types';

let id = 0;
const make = (c: Collection, text: string, gradeState: Hadith['gradeState'], ...grades: Grade[]): Hadith => ({ c, n: String(++id), text, grades, gradeState, unconfirmed: [] });
const g = (text: string, cls: GradeClass, by = 'Al-Albani'): Grade => ({ by, text, cls });

const INTENT = make('hadeethenc', 'عن عمر بن الخطاب رضي الله عنه قال: «إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى»', 'source', g('صحيح', 'sound', 'HadeethEnc'));
const CHEAT = make('muslim', 'أن رسول الله صلى الله عليه وسلم قال من غشنا فليس منا', 'collection');
const MUSLIM = make('bukhari', 'المسلم من سلم المسلمون من لسانه ويده والمهاجر من هجر ما نهى الله عنه', 'collection');
const WEAK = make('abudawud', 'هذا نص ضعيف للاختبار فقط لا غير', 'confirmed', g('Daif', 'weak'));
const VERSE_TOO = make('bukhari', 'فقرأ قل هو الله أحد الله الصمد ثم ركع', 'collection');
const VERSES = ['قل هو الله أحد الله الصمد', 'إن الله مع الصابرين', 'الحمد لله رب العالمين'];
const index = new HadithIndex([INTENT, CHEAT, MUSLIM, WEAK, VERSE_TOO]);
const isVerse = (t: string) => VERSES.includes(t.trim());
const check = (t: string) => checkHadith(t, index, isVerse);
const one = (t: string) => {
    const r = check(t);
    expect(r.results).toHaveLength(1);
    const [x] = r.results;
    expect(t.slice(x.start, x.end)).toBe(x.quote);
    return x;
};

describe('wording results use the text of the design', () => {
    it('same', () => {
        const r = one('إنما الأعمال بالنيات');
        expect(r).toMatchObject({ wording: 'same', part: false, others: [], alsoVerse: false });
        expect(wordingView(r)).toEqual({ title: 'Same wording', text: 'Every word matches this hadith.', notes: [NOTE_TEXT.speaker] });
    });
    it('differs, with the grade note, and ranges that fit the quote', () => {
        const r = one('المسلم من سلم الناس من لسانه ويده والمهاجر');
        expect(r.wording).toBe('differs');
        expect(WORDING_TEXT.differs.text).toBe('Close to this hadith, but the wording is different.');
        expect(r.grade!.notes).toEqual(['Grade of the original hadith, not of the text you pasted']);
        const op = r.close!.ops.find((o) => o.op !== 'same')!;
        expect(r.quote.slice(...op.quoteRange!)).toBe('الناس');
    });
    it('not found, with no grade', () => {
        const r = one('كلام لم يرد في أي كتاب من الكتب');
        expect(r).toMatchObject({ wording: 'not_found', others: [] });
        expect(r.grade).toBeUndefined();
        expect(WORDING_TEXT.not_found.text).toBe(
            'Not found in the collections we checked. This does not prove it is false. Check with a scholar or a larger collection.'
        );
    });
    it('too short', () => {
        expect(one('الأعمال بالنيات').wording).toBe('too_short');
        expect(WORDING_TEXT.too_short.text).toBe('Paste at least 3 words.');
        expect(one('قال رسول الله صلى الله عليه وسلم').wording).toBe('too_short');
    });
    it('verse', () => {
        const r = one('﴿إن الله مع الصابرين﴾');
        expect(r).toMatchObject({ wording: 'verse', markedAsVerse: true });
        expect(r.grade).toBeUndefined();
        expect(WORDING_TEXT.verse.text).toBe('This is a Quran verse, not a hadith.');
        expect(one('قال تعالى: إن الله مع الصابرين')).toMatchObject({ wording: 'verse', quote: 'إن الله مع الصابرين' });
    });
    it('a verse inside a hadith keeps the hadith result', () => {
        const r = one('قل هو الله أحد الله الصمد');
        expect(r).toMatchObject({ wording: 'same', alsoVerse: true });
        expect(wordingView(r).notes).toContain('This text is also a Quran verse');
    });
    it('a verse that is only close to a hadith is a verse', () => {
        const i = new HadithIndex([make('bukhari', 'قل هو الله أحد الله الصمد لم يولد ثم ركع', 'collection')]);
        expect(checkHadith('قل هو الله أحد الله الصمد ثم', i, () => true).results[0].wording).toBe('verse');
    });
    it('never says fake, and says false only in "does not prove"', () => {
        const all = JSON.stringify([WORDING_TEXT, NOTE_TEXT, MESSAGE_TEXT, GRADE_TEXT]).replace('does not prove it is false', '');
        expect(all).not.toMatch(/fake|false|fabricated|\u2014/i);
    });
});

describe('quotes in an answer', () => {
    it('checks each quote and says other text was not checked', () => {
        const r = check('الأول «إنما الأعمال بالنيات» والثاني «من غشنا فليس منا» والثالث «كلام غير موجود هنا».');
        expect(r.results.map((x) => x.wording)).toEqual(['same', 'same', 'not_found']);
        expect(r).toMatchObject({ uncheckedText: true, quotesFound: 3, quotesChecked: 3 });
    });
    it('reads mixed marks, also when turned round', () => {
        const q = ['إنما الأعمال بالنيات', 'من غشنا فليس منا'];
        for (const t of [`"${q[0]}" ثم “${q[1]}”`, `”${q[0]}“ ثم ”${q[1]}“`, `»${q[0]}« ثم "${q[1]}"`])
            expect(check(t).results.map((x) => x.quote)).toEqual(q);
    });
    it('does not treat an apostrophe as a mark', () => expect(check("The Prophet's words: من غشنا فليس منا, it's known").results[0].quote).toBe('من غشنا فليس منا'));
    it('takes an unclosed mark as one quote', () => {
        const r = check('قال رسول الله: «إنما الأعمال بالنيات');
        expect(r).toMatchObject({ quotesFound: 1, uncheckedText: true });
        expect(r.results[0]).toMatchObject({ wording: 'same', part: true, quote: 'إنما الأعمال بالنيات' });
    });
    it('an odd " does not shift the pairs after it', () =>
        expect(check('كلمة " هنا\nثم "إنما الأعمال بالنيات" و"من غشنا فليس منا"').results.map((x) => x.wording)).toEqual(['same', 'same']));
    it('does not take the words between two quotes for a quote when the first mark is missing', () => {
        const r = check('كلام لا أصل له أبدا"، فقال له رسول الله: "وهذا أيضا لا أصل له"، قال: "ولا هذا له أصل هنا"');
        expect(r.results.map((x) => x.quote)).toEqual(['وهذا أيضا لا أصل له', 'ولا هذا له أصل هنا']);
        expect(r.results.every((x) => x.wording === 'not_found')).toBe(true);
        expect(r.uncheckedText).toBe(true);
    });
    it('pairs marks that have a space on both sides', () =>
        expect(check('قال \u200f"\u200f إنما الأعمال بالنيات \u200f"\u200f \u200f.\u200f وقال **"من غشنا فليس منا"**').results.map((x) => x.wording)).toEqual(['same', 'same']));
    it('does not call "he said to him" a hadith', () => {
        const i = new HadithIndex([make('bukhari', 'فقال له رسول الله صلى الله عليه وسلم اجلس', 'collection')]);
        for (const t of ['فقال له رسول الله', 'فقال لها النبي', 'قال لي رسول الله'])
            expect(checkHadith(t, i, isVerse).results[0]).toMatchObject({ wording: 'too_short' });
    });
    it('leaves quotes under 3 words, and says so', () =>
        expect(check('«الأعمال بالنيات» و«من غشنا فليس منا»')).toMatchObject({ quotesFound: 1, uncheckedText: true }));
    it('takes the whole text first when it is one hadith', () => {
        const r = check(INTENT.text);
        expect(r).toMatchObject({ uncheckedText: false, quotesFound: 1 });
        expect(r.results[0]).toMatchObject({ wording: 'same', part: false });
    });
    it('tries inner marks when the outer quote is not found', () =>
        expect(check('«ذكر أحد العلماء في كتابه كلاما طويلا وفيه "من غشنا فليس منا" وانتهى كلامه هناك»').results.map((r) => r.quote)).toEqual(['من غشنا فليس منا']));
    it('keeps a changed outer quote, even when a part inside it is right', () => {
        const r = check('«المسلم من سلم الناس من لسانه ويده "والمهاجر من هجر ما نهى"»');
        expect(r.results.map((x) => x.wording)).toEqual(['differs']);
    });
    describe('a narration with marks only around the words that were said', () => {
        const story = make('bukhari', 'جاء رجل إلى النبي فسأله عن الإسلام فقال «خمس صلوات في اليوم والليلة»', 'collection');
        const see = (t: string) => checkHadith(t, new HadithIndex([story]), isVerse).results;
        it('sees a change outside the marks', () => {
            const r = see('جاء رجل إلى النبي فسأله عن الزكاة فقال: «خمس صلوات في اليوم والليلة»');
            expect(r.map((x) => x.wording)).toEqual(['differs']);
            expect(r[0].quote.startsWith('جاء رجل')).toBe(true);
        });
        it('does not blame the quote for the words of the answer around it', () => {
            for (const t of ['قال رسول الله: «خمس صلوات في اليوم والليلة» رواه البخاري', 'وهذا دليل واضح: «خمس صلوات في اليوم والليلة»'])
                expect(see(t)).toMatchObject([{ wording: 'same', part: false, quote: 'خمس صلوات في اليوم والليلة' }]);
        });
    });
    it('caps the work and says how many were checked', () => {
        const r = check('«من غشنا فليس منا» '.repeat(MAX_QUOTES + 5));
        expect(r).toMatchObject({ quotesFound: MAX_QUOTES + 5, quotesChecked: MAX_QUOTES, uncheckedText: true });
        expect(r.results).toHaveLength(MAX_QUOTES);
    });
});

describe('words around the hadith', () => {
    it.each([
        'قال رسول الله صلى الله عليه وسلم: من غشنا فليس منا. رواه مسلم',
        'قال النبي ﷺ: من غشنا فليس منا (رواه مسلم)',
        'عن أبي هريرة رضي الله عنه أن رسول الله ﷺ قال: من غشنا فليس منا، متفق عليه',
        'حدثنا قتيبة بن سعيد قال حدثنا مالك عن أبي هريرة أنه قال قال رسول الله من غشنا فليس منا أخرجه مسلم في صحيحه',
        'من غشنا فليس منا [صحيح مسلم 101]',
        'ورد في الحديث الشريف أن النبي يقول: من غشنا فليس منا',
    ])('compares only the hadith in: %s', (t) => {
        const i = new HadithIndex([make('muslim', 'سمعته: من غشنا فليس منا', 'collection'), make('bukhari', 'حدثنا قتيبة عن فلان حدثنا قتيبة عن فلان حدثنا قتيبة', 'collection')]);
        const r = checkHadith(t, i, isVerse);
        expect(r.results[0]).toMatchObject({ wording: 'same', quote: 'من غشنا فليس منا', part: true });
        expect(r.uncheckedText).toBe(true);
        expect(wordingView(r.results[0]).notes).toContain(NOTE_TEXT.part);
    });

    it('compares the introduction too when the hadith has it', () => expect(one('قال من غشنا فليس منا').part).toBe(false));

    it('never sets aside changed words of the hadith as an introduction', () => {
        const i = new HadithIndex([make('bukhari', 'أن رجلا قال للنبي أوصني قال لا تغضب فردد مرارا قال لا تغضب أبدا يا رجل', 'collection')]);
        const r = checkHadith('أن رجلا قال للنبي انصحني قال لا تغضب فردد مرارا قال لا تغضب أبدا', i, isVerse).results[0];
        expect(r.wording).toBe('differs');
        expect(r.part).toBe(false);
    });
    it('a changed hadith is never same behind an introduction', () => {
        expect(one('قال رسول الله: من غشنا فهو منا').wording).toBe('not_found');
        expect(one('قال رسول الله: المسلم من سلم الناس من لسانه ويده. رواه البخاري')).toMatchObject({ wording: 'differs', quote: 'المسلم من سلم الناس من لسانه ويده' });
    });
});

describe('grades', () => {
    const view = (state: Hadith['gradeState'], c: Collection, ...gr: Grade[]) => gradeView(make(c, 'نص', state, ...gr));
    it.each([
        ['collection', 'bukhari', 'green', 'In Sahih al-Bukhari. Scholars accept this collection as sound.'],
        ['collection', 'muslim', 'green', 'In Sahih Muslim. Scholars accept this collection as sound.'],
        ['intro', 'muslim', 'neutral', 'In the introduction of Sahih Muslim. Its hadiths do not have the status of the main book.'],
        ['unconfirmed', 'nasai', 'neutral', 'We could not confirm a grade for this hadith.'],
        ['none', 'nasai', 'neutral', 'We do not have a grade for this hadith.'],
    ] as const)('%s in %s', (state, c, colour, title) => expect(view(state, c)).toEqual({ colour, title, lines: [], notes: [] }));

    it.each([
        ['صحيح', 'sound', 'green', 'Graded sound by X', 'sound'],
        ['Hasan', 'good', 'green', 'Graded good by X', 'good'],
        ['Munkar', 'weak', 'amber', 'Graded weak by X', 'weak'],
        ['Mawdu', 'fabricated', 'red', 'Graded fabricated by X', 'fabricated'],
        ['صحيح، دون الجملة الأخيرة', 'partial', 'neutral', 'Read the whole grade', 'covers only a part of the hadith or its chain'],
        ['Mursal', 'other', 'neutral', 'Read the whole grade', ''],
    ] as const)('%s keeps its own words', (text, cls, colour, title, meaning) => {
        const v = view('confirmed', 'abudawud', g(text, cls, 'X'));
        expect(v).toMatchObject({ colour, title });
        expect(v.lines).toMatchObject([{ by: 'X', text, meaning }]);
    });
    it('never shows a grade that is not confirmed, even if the data holds one', () =>
        expect(view('unconfirmed', 'nasai', g('Sahih', 'sound'))).toEqual({ colour: 'neutral', title: GRADE_TEXT.unconfirmed, lines: [], notes: [] }));
    it.each([
        ['sound', 'green', GRADE_TEXT.levelAccepted],
        ['good', 'green', GRADE_TEXT.levelAccepted],
        ['partial', 'neutral', GRADE_TEXT.levelAccepted],
        ['weak', 'amber', GRADE_TEXT.levelWeak],
    ] as const)('says when copies differ on the level: %s', (cls, colour, note) => {
        const h: Hadith = { ...make('nasai', 'نص', 'confirmed', g('x', cls)), levelDiffers: true };
        expect(gradeView(h)).toMatchObject({ colour, notes: [note] });
        const other = make('nasai', 'نص', 'confirmed', g('x', cls === 'weak' ? 'sound' : 'weak'));
        if (cls !== 'partial') expect(gradeView(h, [other]).lines.map((l) => l.note)).toEqual([note, undefined]);
    });
    it('two grades on one hadith that disagree', () =>
        expect(view('confirmed', 'nasai', g('Sahih', 'sound'), g('Daif', 'weak', 'Y'))).toMatchObject({ colour: 'amber', title: 'Scholars differ', lines: [{ by: 'Al-Albani' }, { by: 'Y' }] }));

    it('same wording with a sound and a weak grade: the sound one leads, and it says that sources differ', () => {
        const T = 'المؤمن مرآة المؤمن دائما';
        const weak = make('tirmidhi', T, 'confirmed', g('Daif', 'weak', 'Zubair Ali Zai'));
        const good = make('abudawud', T, 'confirmed', g('Hasan', 'good'));
        const r = checkHadith(T, new HadithIndex([weak, good]), isVerse).results[0];
        expect(r.match!.hadith).toBe(good);
        expect(r.others.map((m) => m.hadith)).toEqual([weak]);
        expect(r.grade).toMatchObject({ colour: 'amber', title: 'Sources differ', notes: [GRADE_TEXT.sourcesNote] });
        expect(r.grade!.lines.map((l) => [l.by, l.text, l.source])).toEqual([
            ['Al-Albani', 'Hasan', `Sunan Abu Dawud, no. ${good.n}`],
            ['Zubair Ali Zai', 'Daif', `Jami' at-Tirmidhi, no. ${weak.n}`],
        ]);
    });
    it('a sound hadith keeps its grade, with a note, when another narration is weak', () => {
        const weakNote = 'The same words are also in another narration that is graded weak. See it under Also found in.';
        expect(gradeView(MUSLIM, [WEAK])).toEqual({ colour: 'green', title: 'In Sahih al-Bukhari. Scholars accept this collection as sound.', lines: [], notes: [weakNote] });
        expect(gradeView(INTENT, [WEAK])).toMatchObject({ colour: 'green', title: 'Graded sound by HadeethEnc', notes: [weakNote] });
        const made = make('ibnmajah', 'نص', 'confirmed', g('Mawdu', 'fabricated'));
        expect(gradeView(MUSLIM, [WEAK, made]).notes).toEqual([weakNote.replace('graded weak', 'graded fabricated')]);
        expect(gradeView(INTENT, [MUSLIM])).toMatchObject({ colour: 'green', title: 'Graded sound by HadeethEnc', notes: [] });
    });
    it('a weak lead stays weak when no other has a grade', () =>
        expect(gradeView(WEAK, [make('nasai', 'نص', 'none')])).toMatchObject({ colour: 'amber', title: 'Graded weak by Al-Albani' }));
    it('a hadith with only a partial grade does not hide a weak one', () => {
        const part = make('abudawud', 'نص', 'confirmed', g('Isnaad Sahih', 'partial'));
        expect(gradeView(WEAK, [part])).toMatchObject({ colour: 'amber', title: 'Graded weak by Al-Albani' });
    });
    it('lists 6 grades, always with the weak one, and says how many more there are', () => {
        const good = Array.from({ length: 8 }, () => make('nasai', 'نص', 'confirmed', g('Sahih', 'sound')));
        const v = gradeView(good[0], [...good.slice(1), WEAK], 10);
        expect(v.lines).toHaveLength(6);
        expect(v.lines[5].text).toBe('Daif');
        expect(v.lines[0]).not.toHaveProperty('weak');
        expect(v.notes[1]).toBe('3 more grades are not in this list. See them under Also found in.');
    });
    it('lists the grades of a short phrase that is in many hadiths', () => {
        const T = 'من صام رمضان إيمانا';
        const sound = Array.from({ length: 6 }, () => make('bukhari', T, 'collection'));
        const five = sound.slice(0, 4);
        const none = make('nasai', T, 'none');
        const see = (l: Hadith[], q = T) => checkHadith(q, new HadithIndex(l), isVerse).results[0];
expect(see([none, ...sound]).grade).toEqual({
            colour: 'neutral',
            title: 'These words are in 7 hadiths, and we could not confirm a grade for all of them.',
            lines: sound.map((h) => ({ by: 'Sahih al-Bukhari', text: 'Scholars accept this collection as sound.', meaning: '', source: `Sahih al-Bukhari, no. ${h.n}` })),
            notes: ['There is 1 more under Also found in.', 'If this is only part of a hadith, paste more of it.'],
        });
        const weak = make('abudawud', T, 'confirmed', g('Daif', 'weak'));
        const mixed = see([none, weak, ...sound, ...five.map((h) => ({ ...h }))]).grade!;
        expect(mixed.title).toBe('These words are in 12 hadiths, and their grades are not all the same.');
        expect(mixed.lines.map((l) => l.by)).toEqual([...Array(5).fill('Sahih al-Bukhari'), 'Al-Albani']);
        expect(mixed.notes[0]).toBe('There are 6 more under Also found in.');
        expect(see([weak, ...five, none].slice(0, 7)).grade!.notes).toEqual(['There is 1 more under Also found in.', 'If this is only part of a hadith, paste more of it.']);
        expect(see(sound).grade!.colour).toBe('green');
        expect(see([...five, none]).grade!.colour).toBe('green');
        const long = [...sound, none].map((h) => ({ ...h, text: T + ' واحتسابا غفر له' }));
        expect(see(long, T + ' واحتسابا غفر له').grade!.colour).toBe('green');
    });
});

describe('limits', () => {
    it('says when there is no Arabic', () => {
        expect(check('The Prophet said actions are by intentions')).toEqual({ results: [], uncheckedText: false, quotesFound: 0, quotesChecked: 0, message: 'no_arabic' });
        expect(check('').message).toBe('no_arabic');
    });
    it('says when the text is too long', () => {
        expect(check('ا'.repeat(MAX_CHARS + 1)).message).toBe('too_long');
        expect(check('ا'.repeat(MAX_CHARS)).message).toBeUndefined();
    });
    it('stays quick and does not crash on hostile input', () => {
        const t0 = performance.now();
        for (const t of ['«من قال هذا '.repeat(2000) + '»'.repeat(2000), 'حدثنا قال حدثنا '.repeat(3000), '«'.repeat(40000) + 'من قال هذا', '" '.repeat(20001) + 'من قال هذا', 'من < '.repeat(10000)])
            expect(check(t).message).toBeUndefined();
        expect(performance.now() - t0).toBeLessThan(5000);
        const many = check('«كلام لا أصل له ' + '«من غشنا فليس منا» '.repeat(200) + '»');
        expect(many).toMatchObject({ quotesFound: 200, quotesChecked: MAX_QUOTES, uncheckedText: true });
    });
    it('survives odd input', () => {
        for (const t of ['«»', '«««', '""""', '﴿﴾ قال', '\u200f\u200f ا', '« “ » ”  من غشنا فليس منا', 'ﷺ من غشنا فليس منا ﷺ']) expect(() => check(t)).not.toThrow();
    });
});
