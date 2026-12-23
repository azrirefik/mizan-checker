import { describe, it, expect } from 'vitest';
import { checkHadith, NOTE_TEXT, WORDING_TEXT, wordingView, type HadithResult } from './check';
import { GRADE_TEXT, gradeView } from './grade';
import { HadithIndex } from './index';
import type { Collection, Grade, GradeClass, Hadith } from './types';

// One group for each fault found by the independent review. Small made-up data:
// famous.test.ts checks the same rules on the real data.

let id = 0;
const make = (c: Collection, text: string, gradeState: Hadith['gradeState'], ...grades: Grade[]): Hadith => ({ c, n: String(++id), text, grades, gradeState, unconfirmed: [] });
const g = (text: string, cls: GradeClass, by = 'Al-Albani'): Grade => ({ by, text, cls });
const enc = (text: string) => make('hadeethenc', text, 'source', g('صحيح', 'sound', 'HadeethEnc'));
const bukhari = (text: string) => make('bukhari', text, 'collection');
const daif = (text: string, c: Collection = 'ibnmajah') => make(c, text, 'confirmed', g('Daif', 'weak', 'Zubair Ali Zai'));
const run = (hadiths: Hadith[], text: string) => checkHadith(text, new HadithIndex(hadiths), () => false);
const only = (hadiths: Hadith[], text: string): HadithResult => {
    const r = run(hadiths, text).results;
    expect(r).toHaveLength(1);
    return r[0];
};
/** The result and the quote, without tags and without an introduction that the source also has */
const kinds = (hadiths: Hadith[], text: string) => run(hadiths, text).results.map((r) => [r.wording, r.quote.replace(/<[^>]*>/g, '').replace(/^و?قال.*: /, '')]);

const SAID = 'قال رسول الله صلى الله عليه وسلم';
const FAITH = bukhari('عن أبي هريرة رضي الله عنه قال: قال رسول الله صلى الله عليه وسلم: «الحياء شعبة من الإيمان والبذاء من الجفاء».');
const HARM = enc('عن أبي سعيد الخدري رضي الله عنه أن رسول الله صلى الله عليه وسلم قال: «لا ضرر ولا ضرار، من ضار ضاره الله».');
const HARM_WEAK = daif('حدثنا قتادة عن ابن عباس قال قال رسول الله صلى الله عليه وسلم "لا ضرر ولا ضرار".');
const INTENT = enc('عن عمر بن الخطاب رضي الله عنه قال: قال رسول الله صلى الله عليه وسلم: «إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى».');
const CHEAT = bukhari('عن أبي هريرة أن رسول الله صلى الله عليه وسلم قال: «من غشنا فليس منا».');

describe('C1: the introduction and the source note never help a quote', () => {
    it.each([
        `${SAID}: «النظافة من الإيمان»`,
        `${SAID}: النظافة من الإيمان`,
        `عن أبي هريرة رضي الله عنه قال: ${SAID}: «النظافة شطر من الإيمان»`,
        `عن أبي هريرة رضي الله عنه قال: ${SAID}: النظافة من الإيمان. رواه البخاري`,
    ])('not found: %s', (t) => expect(only([FAITH, HARM, CHEAT], t)).toMatchObject({ wording: 'not_found' }));
    it('a quote of 2 words stays too short', () => {
        for (const t of [`${SAID}: «تهادوا تحابوا»`, `${SAID}: تهادوا تحابوا`]) expect(only([FAITH], t)).toMatchObject({ wording: 'too_short' });
    });
    it('still finds a changed hadith behind an introduction', () => {
        const r = only([FAITH, HARM], `${SAID}: «الحياء شعبة من الإسلام والبذاء من الجفاء»`);
        expect(r).toMatchObject({ wording: 'differs', quote: 'الحياء شعبة من الإسلام والبذاء من الجفاء' });
        expect(r.close!.score).toBeCloseTo(6 / 7);
    });
});

describe('C2: an introduction does not change the result', () => {
    it('leads with the best supported hadith', () => {
        const bare = only([HARM_WEAK, HARM], 'لا ضرر ولا ضرار');
        expect(bare.match!.hadith).toBe(HARM);
        for (const t of [`${SAID}: «لا ضرر ولا ضرار»`, `${SAID} لا ضرر ولا ضرار`, `قال النبي ﷺ: «لا ضرر ولا ضرار» رواه البخاري`]) {
            const r = only([HARM_WEAK, HARM], t);
            expect(r.match!.hadith).toBe(HARM);
            expect(r.others.map((m) => m.hadith)).toEqual([HARM_WEAK]);
            expect(r.grade).toEqual(bare.grade);
        }
    });
    it('a pasted chain of narrators keeps the narration it belongs to', () => {
        const r = only([HARM_WEAK, HARM], HARM_WEAK.text);
        expect(r).toMatchObject({ wording: 'same', part: false });
        expect(r.match!.hadith).toBe(HARM_WEAK);
        expect(r.grade!.title).toBe(GRADE_TEXT.sources);
    });
});

describe('C3: another scholar in the same source grades it the other way', () => {
    const T = 'أبغض الحلال إلى الله الطلاق';
    const sound: Hadith = { ...make('ibnmajah', T, 'confirmed', g('Sahih', 'sound', 'Zubair Ali Zai')), othersDiffer: 'weak' };
    const weak: Hadith = { ...daif(T), othersDiffer: 'not weak' };
    it('says so, in amber, with the scholar we show', () => {
        expect(gradeView(sound)).toMatchObject({
            colour: 'amber',
            title: 'Scholars differ',
            lines: [{ by: 'Zubair Ali Zai', text: 'Sahih' }],
            notes: ['At least one other scholar grades it weak.', 'We have only one source for that grade, so we do not show it.'],
        });
        expect(gradeView(weak)).toMatchObject({
            colour: 'amber',
            title: 'Scholars differ',
            notes: ['At least one other scholar grades it as accepted, not weak.', 'We have only one source for that grade, so we do not show it.'],
        });
    });
    it('does not lead when an undisputed sound one has the same words', () => {
        const clear = make('nasai', T, 'confirmed', g('Sahih', 'sound'));
        const r = only([sound, clear], T);
        expect(r.match!.hadith).toBe(clear);
        expect(r.grade!.notes).toEqual([GRADE_TEXT.alsoDiffer]);
    });
    it('keeps the rule for Bukhari, Muslim and HadeethEnc', () => {
        expect(gradeView(bukhari(T), [sound])).toMatchObject({ colour: 'green', notes: [] });
        expect(gradeView(enc(T), [weak]).notes).toEqual([GRADE_TEXT.alsoIn('weak')]);
    });
    it('is said beside each grade in a list', () => {
        const v = gradeView(sound, [daif(T)]);
        expect(v.title).toBe('Sources differ');
        expect(v.lines.map((l) => l.note)).toEqual(['At least one other scholar grades it weak. We have only one source for that grade, so we do not show it.', undefined]);
    });
    it('a common phrase with a disputed grade is not simply accepted', () => {
        const six = Array.from({ length: 5 }, () => bukhari(T));
        expect(gradeView(six[0], [...six.slice(1), sound], 5)).toMatchObject({ colour: 'neutral', title: GRADE_TEXT.common(6) });
    });
});

describe('I4: a quote that stops before a condition', () => {
    it.each([
        ['لا يحل لمسلم أن يهجر أخاه', 'لا يحل لمسلم أن يهجر أخاه فوق ثلاث ليال.', 'فوق ثلاث ليال'],
        ['لا زكاة في مال', 'لا زكاة في مال حتى يحول عليه الحول. وقال أيضا', 'حتى يحول عليه الحول'],
        ['لا بأس بالرقى', 'لا بأس بالرقى، ما لم يكن فيه شرك.', 'ما لم يكن فيه شرك'],
        ['لا يقبل الله صلاة أحدكم', 'لا يقبل الله صلاة أحدكم إذا أحدث حتى يتوضأ.', 'إذا أحدث حتى يتوضأ'],
        ['خير من ألف صلاة فيما سواه', 'صلاة خير من ألف صلاة فيما سواه من المساجد إلا المسجد الحرام.', 'من المساجد إلا المسجد الحرام'],
        ['لا جناح عليكم اليوم', 'لا جناح عليكم اليوم إِنْ لم تفعلوا ذلك.', 'إِنْ لم تفعلوا ذلك'],
    ])('%s', (q, text, next) => {
        const h = bukhari(text);
        const r = only([h], `${SAID}: «${q}»`);
        expect(r.wording).toBe('same');
        expect(h.text.slice(...r.goesOn!)).toBe(next);
        expect(wordingView(r)).toMatchObject({ title: 'Same wording', text: 'Every word you pasted is in this hadith, but the hadith goes on.' });
        expect(wordingView(r).notes).toContain('Your quote stops in the middle of a sentence. Read what comes next, it can change the meaning.');
    });
    it.each([
        ['من غشنا فليس منا', 'من غشنا فليس منا. إلا أن يتوب'],
        ['من غشنا فليس منا', 'من غشنا فليس منا وقال حتى تعلموا'],
        ['من غشنا فليس منا', 'من غشنا فليس منا إِنَّ الله يعلم'],
        ['من غشنا فليس منا', 'من غشنا فليس منا فإذا كان ذلك'],
        ['من غشنا فليس منا', 'من غشنا فليس منا ومن حمل علينا السلاح فليس منا حتى يتوب'],
        ['من غشنا فليس منا', 'من غشنا فليس منا'],
    ])('no warning for %s in: %s', (q, text) => {
        const r = only([bukhari(text)], q);
        expect(r.goesOn).toBeUndefined();
        expect(wordingView(r).text).toBe(WORDING_TEXT.same.text);
    });
});

describe('I5: words that are spelled differently', () => {
    const see = (source: string, q: string) => only([bukhari(source)], q);
    it.each([
        ['كل أمتي يدخلون الجنة إلا من أبى', 'كل أمتي يدخلون الجنة إلا من أبي', [['أبي', 'أبى']]],
        ['يؤم القوم أقرؤهم لكتاب الله', 'يوم القوم أقرؤهم لكتاب الله', [['يوم', 'يؤم']]],
        ['أنا دار الحكمة وعليٌّ بابها', 'أنا دار الحكمة وعلى بابها', [['وعلى', 'وعليٌّ']]],
        ['لا تضربوا أمة الله', 'لا تضربوا أمه الله', [['أمه', 'أمة']]],
        ['إلى حيث يَرَى الناس', 'إلى حيث يُرَى الناس', [['يُرَى', 'يَرَى']]],
        ['شربوا ماء من البئر', 'شربوا ما من البئر', [['ما', 'ماء']]],
    ])('%s', (source, q, want) => {
        const r = see(source, `«${q}»`);
        expect(r.wording).toBe('same');
        expect(r.spelling!.map((s) => [s.yours, s.source])).toEqual(want);
        const [s] = r.spelling!;
        expect(r.quote.slice(...s.quoteRange)).toBe(s.yours);
        expect(source.slice(...s.textRange)).toBe(s.source);
        const v = wordingView(r);
        expect(v.title).toBe('Same wording');
        expect(v.text).toBe('The words match this hadith, but some are spelled differently. Check them, because spelling can change the meaning.');
        expect(v.notes).toContain('Some words are spelled differently from the source.');
    });
    it('keeps this sentence when the quote also stops too early', () => {
        const r = see('لا يدخل الجنة من أبى حتى يتوب', 'لا يدخل الجنة من أبي');
        expect(r.goesOn).toBeDefined();
        expect(wordingView(r).text).toContain('some are spelled differently');
        expect(wordingView(r).notes).toContain(NOTE_TEXT.goesOn);
    });
    it.each([
        ['إِنَّ الأَعْمَالَ إِلَى اللَّهِ آخِرًا', 'ان الاعمال الى الله اخرا'],
        ['كَذَبَ عَلَىَّ مُتَعَمِّدًا فِى شَىْءٍ', 'كذب علي متعمدا في شيء'],
        ['قال من غَشَّنَا فَلَيْسَ مِنَّا', 'من غَشَّنا فليسَ مِنّا'],
        ['إلى الناسِ في البيتِ كلهم', 'إلى الناسَ في البيتُ كلهم'],
        ['وقال من غشنا فليس منا', 'فقال من غشنا فليس منا'.slice(1)],
    ])('says nothing for hamza on alif, vowel marks, or the way a source types ya: %s', (source, q) => expect(see(source, q).spelling).toBeUndefined());
    it('does not list the leading "and", which has its own note', () => {
        const r = see('سمعته ومن غشنا فليس منا', 'من غشنا فليس منا');
        expect(r.match!.lead).toBe('missing');
        expect(r.spelling).toBeUndefined();
    });
});

describe('I6: a hadith in the layout of an AI answer', () => {
    const A = 'إنما الأعمال بالنيات وإنما لكل امرئ ما نوى';
    const B = 'من غشنا فليس منا';
    const data = [INTENT, CHEAT, HARM, FAITH];
    const found = (t: string) => kinds(data, t);
    it.each([
        ['a label', `**الحديث:** ${A}\n\n**المصدر:** صحيح البخاري`],
        ['a heading and html', `### الحديث الأول\n<b>إنما الأعمال بالنيات</b> وإنما لكل امرئ ما نوى`],
        ['a comment after the full stop', `${SAID}: ${A}. وهذا الحديث يدل على أهمية النية في كل عمل يقوم به المسلم. فالنية أساس العمل كله.`],
        ['a comment with no full stop', `${A} وهذه قاعدة عظيمة يستدل بها العلماء`],
        ['round brackets', `قال صلى الله عليه وسلم (${A}) وهو يدل على فضل النية والإخلاص`],
        ['wide brackets', `هذا كلام طويل قبله （${A}） وهذا كلام بعده`],
        ['low marks', `Der Hadith: „${A}“ und so weiter`],
        ['single angle marks', `كلام قبله ‹${A}› وكلام بعده`],
        ['single curly marks', `كلام قبله هنا ‘${A}’ وكلام بعده`],
        ['bold only', `نص الحديث **${A}** والله أعلم بذلك`],
        ['a closing "to the end"', `«${A} ... الحديث»`],
    ])('%s', (_, t) => expect(found(t)).toEqual([['same', A]]));

    it.each([
        ['a list', `من الأحاديث:\n- ${A}\n- ${B}`],
        ['a numbered list', `1. ${A}\n2) ${B}`],
        ['two lines', `${A}\n${B}`],
        ['two sentences', `${A}. ${B}.`],
        ['one line, nothing between', `${A} ${B}`],
        ['source notes between', `${SAID}: ${A} رواه البخاري. وقال: ${B} رواه مسلم`],
        ['low and angle marks', `„${A}“ und ‹${B}›`],
    ])('two hadiths: %s', (_, t) => expect(found(t)).toEqual([['same', A], ['same', B]]));

    it('a cut shown with dots gives both pieces', () =>
        expect(found('«إنما الأعمال بالنيات ... لكل امرئ ما نوى»')).toEqual([['same', 'إنما الأعمال بالنيات'], ['same', 'لكل امرئ ما نوى']]));
    it('a list item that is not found is said', () => {
        const fake = 'كلام جميل لا أصل له';
        expect(found(`- ${A}\n- ${fake}\n- ${B}`)).toEqual([['same', A], ['not_found', fake], ['same', B]]);
        expect(found(`${A}. ${fake}.`)).toEqual([['same', A], ['not_found', fake]]);
    });

    describe('is never a way around a changed word', () => {
        it.each([
            'إنما الأعمال بالنيات وإنما لكل إنسان ما نوى',
            'إنما الأعمال بالنيات. وإنما لكل إنسان ما نوى',
            'إنما الأعمال بالنيات\nوإنما لكل إنسان ما نوى',
            `${SAID}: إنما الأعمال بالنيات، **وإنما** لكل إنسان ما نوى`,
            'إنما الأعمال بالنيات\nليس\nوإنما لكل امرئ ما نوى',
        ])('%s', (t) => expect(run(data, t).results.map((r) => r.wording)).toEqual(['differs']));
        it('a changed end with a comment after it is not hidden', () => {
            const r = found('إنما الأعمال بالنيات وإنما لكل إنسان ما نوى. وهذا الحديث يدل على أهمية النية في العمل');
            expect(r).toEqual([['differs', 'إنما الأعمال بالنيات وإنما لكل إنسان ما نوى']]);
        });
        it.each([
            'وجبت أمور لا بد منها: من غشنا فليس منا',
            'من غشنا فليس منا: هذه وصية كاذبة لا أصل لها',
            'كلام لا أصل له قاله الناس، **من غشنا فليس منا**',
            'إنما الأعمال بالنيات فإن من غشنا فليس منا',
        ])('a right piece inside a longer sentence proves nothing: %s', (t) => expect(run(data, t).results.map((r) => r.wording)).toEqual(['not_found']));
        it('says so when a whole sentence beside it is not found', () =>
            expect(found('كلام جميل لا أصل له. من غشنا فليس منا')).toEqual([['not_found', 'كلام جميل لا أصل له'], ['same', B]]));
        it('dots do not join two hadiths', () => {
            for (const t of ['«إنما الأعمال بالنيات ... من غشنا فليس منا»', 'إنما الأعمال بالنيات ... من غشنا فليس منا', '«لكل امرئ ما نوى ... إنما الأعمال بالنيات»'])
                expect(run(data, t).results.map((r) => r.wording)).toEqual(['not_found']);
        });
        it('two pieces of one hadith with the middle left out are not two hadiths', () => {
            const h = bukhari('«إن الله طيب. لا يقبل إلا طيبا. وإن الله أمر المؤمنين».');
            expect(run([h], 'إن الله طيب وإن الله أمر المؤمنين').results.every((r) => r.wording !== 'same')).toBe(true);
        });
    });
});

describe('a quote with "..." is never shown as one unbroken narration', () => {
    const CUT = 'Your quote is cut at "...". Each part was checked on its own. The words left out can change the meaning.';
    const LONG = 'لا تدخلون الجنة حتى تؤمنوا ولا تؤمنوا حتى تحابوا أفشوا السلام بينكم';
    const T = 'لا تدخلون الجنة حتى تؤمنوا ... أفشوا السلام بينكم';
    it.each([`«${T}»`, T, `${SAID}: «${T}»`])('says so on each part: %s', (t) => {
        const r = run([bukhari(LONG)], t).results;
        expect(r).toHaveLength(2);
        for (const x of r) {
            expect(x).toMatchObject({ wording: 'same', joined: 'cut' });
            expect(wordingView(x).text).toBe('Every word of this part is in this hadith.');
            expect(wordingView(x).notes).toContain(CUT);
        }
    });
    it('shows the hadith that has every part, with its own grade, not a better one that has only one part', () => {
        const whole = daif(LONG);
        const [one, two] = [enc('أيها الناس لا تدخلون الجنة حتى تؤمنوا'), enc('أيها الناس أفشوا السلام بينكم')];
        const r = run([one, two, whole], `«${T}»`).results;
        expect(r.map((x) => x.match!.hadith)).toEqual([whole, whole]);
        for (const x of r) expect(x.grade!.colour).not.toBe('green');
    });
    it('says nothing when the dots are only at the end', () => {
        const [r] = run([bukhari(LONG)], '«لا تدخلون الجنة حتى تؤمنوا...»').results;
        expect(r.joined).toBeUndefined();
        expect(wordingView(r).notes).not.toContain(CUT);
    });
    it('parts of different hadiths with nothing between them are not one narration', () => {
        const r = run([bukhari('قال: «إنما الأعمال بالنيات»'), CHEAT], 'إنما الأعمال بالنيات من غشنا فليس منا').results;
        for (const x of r) if (x.wording === 'same') expect(wordingView(x).notes).toContain('Your text joins parts of different hadiths. They are not one narration.');
        const long = run([bukhari('قال: «إنما الأعمال بالنيات كلها»'), CHEAT], 'إنما الأعمال بالنيات كلها من غشنا فليس منا').results;
        expect(long.map((x) => [x.wording, x.joined])).toEqual([['same', 'many'], ['same', 'many']]);
    });
});

describe('a verse inside a longer story', () => {
    const V = 'اليوم أكملت لكم دينكم';
    const H = [bukhari(`قال رجل من اليهود آية في كتابكم لو نزلت علينا قال أي آية قال «${V}» قال عمر قد عرفنا`)];
    const see = (t: string) => checkHadith(t, new HadithIndex(H), (x) => x.replace(/[^\u0621-\u064A ]/g, '').trim() === V).results;
    it('does not make the story the same wording', () => {
        const t = `أن رجلا جاء يوما وسأل عمر عن آية من القرآن نزلت، قال: أي آية؟ قال: (${V}...)، فقال عمر: "قد علمنا متى كان هذا وأين كنا يومئذ`;
        expect(see(t).map((r) => r.wording)).toEqual(['not_found']);
    });
    it('is still found by itself', () => {
        for (const t of [V, `(${V})`, `هذه آية:\n${V}`]) expect(see(t)[0], t).toMatchObject({ wording: 'same', alsoVerse: true });
    });
});

describe('I7: the narrator named before the quote', () => {
    const NOTE = 'The narrator named in your text is not in this narration.';
    const notes = (h: Hadith[], t: string) => wordingView(only(h, t)).notes;
    const Q = '«إنما الأعمال بالنيات»';
    it('says when no narration has the name', () => {
        expect(notes([INTENT], `عن عائشة رضي الله عنها قالت: ${SAID}: ${Q}`)).toContain(NOTE);
        expect(notes([INTENT], `عن أنس بن مالك رضي الله عنه قال قال رسول الله إنما الأعمال بالنيات`)).toContain(NOTE);
        expect(notes([INTENT], `عن ابن عمر رضي الله عنهما: ${Q}`)).toContain(NOTE);
    });
    it('says nothing when the name is there, in any usual form', () => {
        for (const who of ['عمر بن الخطاب', 'أمير المؤمنين أبي حفص عمر بن الخطاب', 'عمر']) expect(notes([INTENT], `عن ${who} رضي الله عنه قال: ${SAID}: ${Q}`)).not.toContain(NOTE);
        expect(notes([INTENT], `${SAID}: ${Q}`)).not.toContain(NOTE);
        const chain = bukhari('حدثنا سفيان عن سالم عن أبيه قال قال رسول الله إنما الأعمال بالنيات');
        expect(notes([chain], `عن ابن عمر قال: ${SAID}: ${Q}`)).not.toContain(NOTE);
        expect(notes([bukhari('عن علقمة عن عبد الله قال إنما الأعمال بالنيات')], `عن ابن مسعود قال: ${SAID}: ${Q}`)).not.toContain(NOTE);
        expect(notes([bukhari('قلت لأنس أكانت المصافحة في الناس قال نعم')], `سأل أنس بن مالك: «أكانت المصافحة في الناس»`)).not.toContain(NOTE);
        const father = bukhari('عن أبا هريرة قال إنما الأعمال بالنيات');
        expect(notes([father], `عن أبي هريرة قال: ${SAID}: ${Q}`)).not.toContain(NOTE);
    });
    it('prefers a narration with the name, but never for a better colour', () => {
        const T = 'كل معروف يصنعه المسلم صدقة';
        const a = bukhari(`عن جابر قال ${T}`);
        const b = bukhari(`عن حذيفة قال ${T}`);
        const w = daif(`عن أنس قال ${T}`);
        expect(only([a, b, w], `عن حذيفة رضي الله عنه قال: قال رسول الله: «${T}»`).match!.hadith).toBe(b);
        const r = only([a, b, w], `عن أنس رضي الله عنه قال: قال رسول الله: «${T}»`);
        expect(r.match!.hadith).toBe(a);
        expect(r.narratorDiffers).toBeUndefined();
    });
    it('says when the text says "Allah said" and the narration does not', () => {
        for (const t of [`قال الله تعالى: ${Q}`, 'قال الله تعالى: إنما الأعمال بالنيات']) {
            expect(only([INTENT], t).godDiffers).toBe(true);
            expect(notes([INTENT], t)).toContain(NOTE_TEXT.god);
        }
        for (const s of ['قال قال الله أنا عند ظن عبدي بي', 'فيما يروي عن ربه قال أنا عند ظن عبدي بي', 'إن الله تعالى يقول أنا عند ظن عبدي بي'])
            expect(notes([bukhari(s)], 'قال الله تعالى: «أنا عند ظن عبدي بي»')).not.toContain(NOTE_TEXT.god);
    });
});

describe('I8 and I9: what a grade covers', () => {
    it.each([
        ['قال النووي: حديث حسن', "a named scholar's opinion, quoted by the source"],
        ['صححه الحافظ ابن حجر', "a named scholar's opinion, quoted by the source"],
        ['Sahih Muquf', 'the words of a companion or a later person, not of the Prophet'],
        ['Daif Maqtu', 'the words of a companion or a later person, not of the Prophet'],
        ['Isnaad Sahih', 'covers only a part of the hadith or its chain'],
    ])('%s', (text, meaning) =>
        expect(gradeView(make('abudawud', 'نص', 'confirmed', g(text, 'partial')))).toMatchObject({ colour: 'neutral', title: GRADE_TEXT.whole, lines: [{ text, meaning }] }));
    it('says when a partial grade stands beside a weak one', () => {
        const part = make('tirmidhi', 'نص', 'confirmed', g('Isnaad Hasan', 'partial'));
        expect(gradeView(daif('نص'), [part])).toMatchObject({ colour: 'amber', notes: [GRADE_TEXT.alsoPartial] });
        expect(gradeView(part, [daif('نص')])).toMatchObject({ colour: 'neutral', notes: [GRADE_TEXT.alsoIn('weak')] });
        expect(gradeView(daif('نص'), [make('nasai', 'نص', 'none')]).notes).toEqual([]);
    });
});

describe('I10: a changed text is never green', () => {
    it('keeps the grade text, in neutral', () => {
        const r = only([INTENT], 'إنما الأعمال بالنيات وإنما لكل إنسان ما نوى');
        expect(r.grade).toMatchObject({ colour: 'neutral', title: 'Graded sound by HadeethEnc', notes: [GRADE_TEXT.original] });
    });
});

describe('minor faults', () => {
    const same = (source: string, q: string) => run([bukhari(source), bukhari('أتته وعدنا عدنا صلها حدك رجا زنة رقه صلى')], q).results[0].wording === 'same';
    it.each([
        ['الذي فاتته صلاة العصر', 'أتته صلاة العصر'],
        ['قال وعدنا رسول الله خيرا', 'عدنا رسول الله خيرا'],
        ['من وصلها وصله الله', 'صلها وصله الله'],
        ['أن تصلي وحدك في البيت', 'حدك في البيت'],
    ])('M11: "and" is not taken from the root in %s', (source, q) => expect(same(source, q)).toBe(false));
    it('M11: "and" still counts as "and"', () => {
        expect(same('ثم فأتته امرأة من قومه', 'أتته امرأة من قومه')).toBe(true);
        expect(same('ثم وصلى ركعتين في بيته', 'صلى ركعتين في بيته')).toBe(true);
    });
    it('M12: signs stuck to a word or put between words are seen', () => {
        const A = 'إنما الأعمال بالنيات';
        for (const q of [`x${A}`, `non${A}`, `${A}5`, `7${A}`, 'إنما ① الأعمال بالنيات', 'إنما الأعمال ½ بالنيات', 'إنما الأعمال Ⅳ بالنيات'])
            expect(run([INTENT], q).results[0].wording, q).not.toBe('same');
        // Raised numbers are footnote marks, as [1] is.
        for (const q of ['إنما الأعمال² بالنيات', `${A}¹`, `1. ${A}`, `${A} [5]`]) expect(run([INTENT], q).results[0].wording, q).toBe('same');
    });
    it('M14: "and every" is "every" with "and", but "entrusted" is not', () => {
        const q = 'كل بدعة ضلالة وكل ضلالة في النار';
        const r = only([bukhari('وشر الأمور محدثاتها وَكُلَّ بدعة ضلالة وكل ضلالة في النار')], q);
        expect(r).toMatchObject({ wording: 'same', match: { lead: 'missing' } });
        expect(same('ثم وَكَلَ به ملكا', 'كل به ملكا')).toBe(false);
        expect(same('ثم وكل به ملكا', 'كل به ملكا')).toBe(false);
    });
});
