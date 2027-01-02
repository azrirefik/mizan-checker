/**
 * LLMProcessor must never say "all valid" about a bad verse, and must never
 * put words in the text that are not in the verse.
 */
import { describe, it, expect } from 'vitest';
import { LLMProcessor, quickValidate } from './llm-integration';
import { QuranValidator } from './validator';
import versesData from '../data/quran-verses.min.json';

interface Row { surah: number; ayah: number; text: string; textImlaei?: string }
const rows = versesData as Row[];
const validator = new QuranValidator();
const p = new LLMProcessor();
const tag = (ref: string, text: string) => `<quran ref="${ref}">${text}</quran>`;
const uthmani = (s: number, a: number) => validator.validateAnswer(`"${rows.find((v) => v.surah === s && v.ayah === a)!.textImlaei}" (${s}:${a})`).quotes[0].citedText!;
const BASMALA = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';
const BASMALA_TEXT = rows[0].text;

const EASE = 'إن مع العسر يسرا'; // 94:6
const CHANGED = 'إن مع الصبر يسرا'; // one word changed
const INVENTED = 'إن الله يحب الذين يعملون بالذكاء الاصطناعي';

describe('a bad verse is never "all valid"', () => {
    const bad: Array<[string, string]> = [
        ['invented, in quotation marks, with a reference', `Allah says: "${INVENTED}" (3:200).`],
        ['one word changed, in quotation marks', `The Quran says: "${CHANGED}" (94:6).`],
        ['one word changed, no quotation marks', `The Quran says: ${CHANGED} (94:6).`],
        ['one word changed, no reference', `The Quran says: "${CHANGED}".`],
        ['invented, no hint that it is a verse', `Here is a nice line: ${INVENTED}.`],
        ['the reference comes first', `In 94:6, Allah says "${CHANGED}".`],
        ['invented, in a tag', tag('3:200', INVENTED)],
        ['a tag with a name for a reference', `<quran ref="Ash-Sharh 6">${CHANGED}</quran>`],
        ['a tag that was cut off', `<quran ref="94:6">${CHANGED}`],
        ['a tag with a translation only', tag('94:6', 'With hardship comes ease')],
        ['a good verse, then a bad one', `"${EASE}" (94:6) and "${CHANGED}" (94:5)`],
        ['two real verses that are not together, in one tag', tag('112:1-2', 'إذا جاء نصر الله والفتح\nالله الصمد')],
    ];
    it.each(bad)('%s', (_name, text) => {
        const r = p.process(text);
        expect(r.allValid).toBe(false);
        expect(r.quotes.some((q) => !q.isValid)).toBe(true);
        expect(quickValidate(text).allValid).toBe(false);
        expect(quickValidate(text).issues.length).toBeGreaterThan(0);
    });

    it('leaves a bad quote as it is, and says what is wrong', () => {
        const text = `The Quran says: "${CHANGED}" (94:6).`;
        const r = p.process(text);
        expect(r.correctedText).toBe(text);
        expect(r.quotes).toHaveLength(1);
        expect(r.quotes[0]).toMatchObject({ original: CHANGED, isValid: false, wasCorrected: false, citedReference: '94:6', referenceCheck: 'mismatch' });
        expect(r.quotes[0].fabricationAnalysis).toBeDefined();
        expect(text.slice(r.quotes[0].startIndex, r.quotes[0].endIndex)).toBe(CHANGED);
    });
});

describe('a wrong reference', () => {
    it('is found and corrected when the verse is in one place', () => {
        for (const [text, want] of [
            [`"${EASE}" (94:8).`, `"${uthmani(94, 6)}" (94:6).`],
            [`In 94:8, Allah says "${EASE}".`, `In 94:6, Allah says "${uthmani(94, 6)}".`],
            [tag('94:8', EASE), tag('94:6', uthmani(94, 6))],
            [tag('94:80', EASE), tag('94:6', uthmani(94, 6))],
        ]) {
            const r = p.process(text);
            expect(r.allValid).toBe(false);
            expect(r.quotes[0]).toMatchObject({ isValid: true, reference: '94:6', wasCorrected: true });
            expect(r.correctedText).toBe(want);
        }
    });

    it('is reported but not guessed when the words are in many places', () => {
        const text = tag('94:8', 'إن الله غفور رحيم');
        const r = p.process(text);
        expect(r.allValid).toBe(false);
        expect(r.quotes[0]).toMatchObject({ isValid: true, referenceCheck: 'mismatch', wasCorrected: false });
        expect(r.correctedText).toBe(text);
        expect(r.warnings.join()).toContain('94:8');
    });

    it('corrects the second of two equal quotes, not the first', () => {
        const r = p.process(`${tag('112:1', uthmani(112, 1))} and ${tag('2:1', uthmani(112, 1))}`);
        expect(r.correctedText).toBe(`${tag('112:1', uthmani(112, 1))} and ${tag('112:1', uthmani(112, 1))}`);
        expect(r.allValid).toBe(false);
    });
});

describe('a right verse', () => {
    it('does not get the Basmala added', () => {
        const text = tag('112:1', 'قُلْ هُوَ ٱللَّهُ أَحَدٌ');
        const r = p.process(text);
        expect(r.correctedText).toBe(text);
        expect(r.allValid).toBe(true);
        expect(p.validateQuote('قل هو الله أحد', '112:1').correctText).toBe(uthmani(112, 1));
    });

    it('does not get the Basmala added in 95:1 and 97:1, where the data writes it with one more mark', () => {
        for (const s of [95, 97]) {
            const v = rows.find((x) => x.surah === s && x.ayah === 1)!;
            const body = v.textImlaei!.split(' ').slice(4).join(' ');
            const want = v.text.split(' ').slice(4).join(' ');
            expect(p.process(tag(`${s}:1`, body))).toMatchObject({ allValid: true, correctedText: tag(`${s}:1`, want) });
            expect(p.process(tag(`${s}:1`, v.text)).correctedText).toBe(tag(`${s}:1`, v.text));
            expect(p.process(tag(`${s}:1`, v.textImlaei!)).correctedText).toBe(tag(`${s}:1`, `${BASMALA_TEXT} ${want}`));
        }
    });

    it('is valid with the Basmala before it, and keeps it', () => {
        const text = tag('112:1', `${BASMALA} قُلْ هُوَ ٱللَّهُ أَحَدٌ`);
        const r = p.process(text);
        expect(r.allValid).toBe(true);
        expect(r.correctedText).toBe(text);
        expect(p.process(tag('112:1', 'بسم الله الرحمن الرحيم قل هو الله أحد')).correctedText).toBe(tag('112:1', `${BASMALA_TEXT} ${uthmani(112, 1)}`));
    });

    it('in everyday spelling is valid, and gets the Uthmani text', () => {
        const r = p.process(`The Quran says: "${EASE}" (94:6).`);
        expect(r.allValid).toBe(true);
        expect(r.correctedText).toBe(`The Quran says: "${uthmani(94, 6)}" (94:6).`);
        expect(new LLMProcessor({ autoCorrect: false }).process(`"${EASE}" (94:6)`).correctedText).toBe(`"${EASE}" (94:6)`);
    });

    it('with a section or prostration sign keeps one sign', () => {
        for (const [s, a] of [[2, 75], [7, 206]]) {
            const v = rows.find((x) => x.surah === s && x.ayah === a)!;
            expect(v.text).toMatch(/[\u06DE\u06E9]/);
            expect(p.process(tag(`${s}:${a}`, v.text)).correctedText).toBe(tag(`${s}:${a}`, v.text));
        }
    });

    it('the Basmala is 1:1, not the first verse of another surah', () => {
        expect(p.process(tag('1:1', BASMALA)).allValid).toBe(true);
        const r = p.process(tag('2:1', BASMALA));
        expect(r.allValid).toBe(false);
        expect(r.correctedText).toBe(tag('1:1', BASMALA));
    });

    it('that is a part of a verse is valid and is not changed', () => {
        const text = tag('2:286', 'لا يكلف الله نفسا إلا وسعها');
        const r = p.process(text);
        expect(r.allValid).toBe(true);
        expect(r.quotes[0].wasCorrected).toBe(false);
        expect(r.correctedText).toBe(text);
    });

    it('that repeats in a surah keeps the reference the answer gives', () => {
        const refrain = rows.find((v) => v.surah === 55 && v.ayah === 16)!.textImlaei!;
        const r = p.process(tag('55:16', refrain));
        expect(r.allValid).toBe(true);
        expect(r.quotes[0].reference).toBe('55:16');
        expect(p.validateQuote(refrain, '55:16').isValid).toBe(true);
    });

    it('with its translation in the same tag keeps the translation', () => {
        const r = p.process(tag('94:6', `${EASE}\nIndeed, with hardship comes ease.`));
        expect(r.allValid).toBe(true);
        expect(r.correctedText).toBe(tag('94:6', `${uthmani(94, 6)}\nIndeed, with hardship comes ease.`));
    });
});

describe('a reply with no verse', () => {
    it('in English has nothing to report', () => {
        for (const text of ['Hello.', 'The Quran says to be kind (2:83).', 'The word إنترنت is new.', 'The Prophet ﷺ taught patience.']) {
            expect(p.process(text)).toEqual({ correctedText: text, allValid: true, quotes: [], warnings: [] });
        }
    });

    it('with a hadith says that the words are not a verse, and keeps its number apart', () => {
        const r = p.process('The Prophet said: "إنما الأعمال بالنيات" (Sahih al-Bukhari 1:1).');
        expect(r.allValid).toBe(false);
        expect(r.quotes[0]).toMatchObject({ isValid: false, hadithReference: '1:1', referenceCheck: 'none' });
        expect(quickValidate('He said: "إنما الأعمال بالنيات".').hasQuranContent).toBe(false);
    });
});

describe('a reply written in Arabic', () => {
    const ar = new LLMProcessor({ scanUntagged: false });
    const good: Array<[string, string]> = [
        ['tag', `الصبر مهم في الحياة. ${tag('94:6', EASE)} وهذا وعد من الله.`],
        ['quotation marks', `قال الله تعالى: "${EASE}" (94:6) وهذا يعني أن الفرج قريب.`],
        ['ornate brackets', `يقول الله ﴿${EASE}﴾ وهذه آية عظيمة في القرآن الكريم.`],
        ['colon', `قال تعالى: ${EASE} (94:6)`],
    ];
    it.each(good)('a right verse after a %s is valid', (_n, text) => {
        const r = ar.process(text);
        expect(r.quotes).toHaveLength(1);
        expect(r.quotes[0]).toMatchObject({ isValid: true, reference: '94:6' });
        expect(r.allValid).toBe(true);
    });
    it.each(good)('a changed verse after a %s is not valid', (_n, text) => {
        const r = ar.process(text.replace(EASE, CHANGED));
        expect(r.quotes).toHaveLength(1);
        expect(r.quotes[0].isValid).toBe(false);
        expect(r.allValid).toBe(false);
    });
    it('a verse that starts with "Allah said" is checked as a whole', () => {
        const v = rows.find((x) => x.surah === 5 && x.ayah === 119)!.textImlaei!;
        expect(ar.process(`"${v}" (5:119)`).allValid).toBe(true);
        expect(ar.process(`${v} (5:119)`).allValid).toBe(true);
    });
});

// MIZAN_ALL=1 checks all 6,236 verses. It takes some minutes, so the normal run takes a part.
describe('verses from the whole Quran', () => {
    const sample = rows.filter((_, i) => process.env.MIZAN_ALL || i % 31 === 0);
    it('is valid in a tag, in both spellings, and comes back in the Uthmani text', () => {
        const wrong: string[] = [];
        for (const v of sample) {
            const ref = `${v.surah}:${v.ayah}`;
            const r = p.process(tag(ref, v.textImlaei!));
            const good = uthmani(v.surah, v.ayah).replace(/^بِّسْمِ \S+ \S+ \S+ /, '');
            // The everyday spelling data has the Basmala before the first verse of most surahs.
            const first = v.ayah === 1 && v.surah !== 1 && v.textImlaei!.startsWith('بسم الله') ? `${BASMALA_TEXT} ` : '';
            if (!r.allValid || r.quotes[0].reference !== ref || r.correctedText !== tag(ref, first + good)) wrong.push(ref);
            if (p.process(tag(ref, good)).correctedText !== tag(ref, good)) wrong.push(`${ref} uthmani`);
        }
        expect(wrong).toEqual([]);
    });
    it('is not valid when one word is changed', () => {
        const wrong: string[] = [];
        for (const v of sample) {
            const w = v.textImlaei!.split(' ');
            if (w.length < 3) continue;
            w[1] = 'الحاسوب';
            if (p.process(`"${w.join(' ')}" (${v.surah}:${v.ayah})`).allValid) wrong.push(`${v.surah}:${v.ayah}`);
        }
        expect(wrong).toEqual([]);
    });
});

describe('text in a tag that is not a verse', () => {
    it.each([
        ['between two quotes', '<quran ref="94:6-8">«إن مع العسر يسرا»\nفإذا فرغت فاسترح\n«وإلى ربك فارغب»</quran>'],
        ['after a quote', '<quran ref="112:1-2">"قل هو الله أحد" الله الصمت</quran>'],
        ['a sentence of the answer', '<quran ref="94:6">"إن مع العسر يسرا" وهذا يعني أن الفرج قريب</quran>'],
    ])('is never left out: %s', (_, text) => {
        const r = p.process(text);
        expect(r.allValid).toBe(false);
        expect(r.quotes.some((q) => !q.isValid)).toBe(true);
        for (const q of r.quotes) expect(text.slice(q.startIndex, q.endIndex)).toBe(q.original);
    });
});

describe('the reference that is put right', () => {
    it('is the one of this quote, also after a heading with a reference', () => {
        const text = '## Patience and ease (94:5-6)\n\n"إن مع العسر يسرا" (94:6)\n\n"قل هو الله أحد" (112:2)';
        expect(p.process(text).correctedText).toMatch(/\(94:5-6\)[^(]*\(94:6\)[^(]*\(112:1\)$/);
    });
    it('is not changed when the name of a surah stands next to it', () => {
        for (const ref of ['(Surah Al-Baqarah 2:153)', '(Al-Baqarah, 2:153)', '(سورة البقرة 2:153)', '[البقرة: 153]', '(Surah Al-Baqarah, verse 153)']) {
            const r = p.process(`"قل هو الله أحد" ${ref}`);
            expect([ref, r.allValid, r.correctedText.endsWith(ref), r.warnings.length]).toEqual([ref, false, true, 1]);
        }
        for (const ref of ['(2:153)', '(Quran 2:153)', '(Surah 2:153)', '[2:153]']) expect(p.process(`"قل هو الله أحد" ${ref}`).correctedText).toContain('112:1');
    });
});

describe('scanUntagged: false', () => {
    const only = new LLMProcessor({ scanUntagged: false });
    it.each(['وقال سبحانه: ﴿X﴾', 'قَالَ تَعَالَى: ﴿X﴾ [البقرة: 153]', 'وقوله تعالى: ﴿X﴾', 'وفي سورة البقرة: "X"', 'وقال عز وجل: "X"', '﴿X﴾', 'In Surah Al-Baqarah: "X"'])(
        'still checks a verse that the reply calls a verse: %s',
        (text) => expect(only.process(text.replace('X', 'إن الله مع الصابرون')).allValid).toBe(false)
    );
    it('does not check other Arabic', () => {
        expect(only.process('The Prophet said: "إنما الأعمال بالنيات"').quotes).toEqual([]);
    });
});
