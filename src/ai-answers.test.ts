import { describe, it, expect } from 'vitest';
import { QuranValidator } from './index';
import versesData from '../data/quran-verses.min.json';
import hadithRefs from '../test-data/hadith-references.json';
import arabicReplies from '../test-data/arabic-replies.json';

// People paste what an AI told them. AI models write the Quran in modern
// (imla'i) spelling, mix several quotes with English, and attach a surah:ayah
// reference that may be wrong. These tests cover that workflow, with the same
// rule as the rest of the suite: fake text must never pass.

type V = { surah: number; ayah: number; text: string; textImlaei: string };
const verses = versesData as V[];
const byRef = new Map(verses.map((v) => [`${v.surah}:${v.ayah}`, v]));
const validator = new QuranValidator();

// Independent oracle: plain-letter key, then whole-word search in the
// continuous Quran text in each spelling.
const key = (s: string) =>
    s
        .normalize('NFKC')
        .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
        .replace(/ءا/g, 'ا')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي')
        .replace(/[^\u0621-\u064A\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
const corpora = [verses.map((v) => key(v.text)).join(' '), verses.map((v) => key(v.textImlaei)).join(' ')];
const inQuran = (s: string) => {
    const k = key(s);
    const nospace = k.replace(/ /g, '');
    // Treat anything that matches with spaces ignored as possibly real, so the
    // fake set below only holds text that is certainly not in the Quran.
    return corpora.some((c) => (' ' + c + ' ').includes(' ' + k + ' ') || c.replace(/ /g, '').includes(nospace));
};

const BASMALA_IMLAEI = byRef.get('1:1')!.textImlaei;
const imlaeiBody = (v: V) =>
    v.ayah === 1 && v.surah !== 1 && v.textImlaei.startsWith(BASMALA_IMLAEI + ' ')
        ? v.textImlaei.slice(BASMALA_IMLAEI.length + 1)
        : v.textImlaei;
const sameText = (a: string, b: string) => {
    const va = byRef.get(a), vb = byRef.get(b);
    return !!va && !!vb && (key(va.text) === key(vb.text) || key(imlaeiBody(va)) === key(imlaeiBody(vb)));
};

describe('modern (imla\'i) spelling, as AI writes it', () => {
    it('every verse in modern spelling validates to itself', () => {
        const failures: string[] = [];
        for (const v of verses) {
            const ref = `${v.surah}:${v.ayah}`;
            for (const input of [v.textImlaei, imlaeiBody(v)]) {
                const r = validator.validate(input);
                if (!r.isValid || !r.reference || !sameText(r.reference.split('-')[0], ref)) {
                    failures.push(`${ref} -> ${r.matchType} ${r.reference}`);
                }
            }
        }
        expect(failures.slice(0, 20)).toEqual([]);
    }, 180_000);

    const real: Array<[string, string, string]> = [
        ['2:2 plain', 'ذلك الكتاب لا ريب فيه هدى للمتقين', '2:2'],
        ['2:2 with harakat', 'ذَٰلِكَ الْكِتَابُ لَا رَيْبَ ۛ فِيهِ ۛ هُدًى لِلْمُتَّقِينَ', '2:2'],
        ['2:43', 'وأقيموا الصلاة وآتوا الزكاة واركعوا مع الراكعين', '2:43'],
        ['7:59 part, يا قوم', 'يا قوم اعبدوا الله ما لكم من إله غيره', '7:59'],
        ['2:164 opening', 'إن في خلق السماوات والأرض', '2:164'],
        ['94:5-6 passage', 'فإن مع العسر يسرا إن مع العسر يسرا', '94:5-6'],
        ['112 with ayah numbers', 'قل هو الله أحد ﴿١﴾ الله الصمد ﴿٢﴾ لم يلد ولم يولد ﴿٣﴾ ولم يكن له كفوا أحد ﴿٤﴾', '112:1-4'],
        ['2:183 يا أيها', 'يا أيها الذين آمنوا كتب عليكم الصيام', '2:183'],
    ];
    it.each(real)('%s', (_name, input, ref) => {
        const r = validator.validate(input);
        expect(r.isValid).toBe(true);
        expect(r.reference === ref || (r.partialMatches ?? []).includes(ref)).toBe(true);
    });

    const fakes: Array<[string, string]> = [
        ['invented, looks like 85:14', 'إن الله غفور ودود'],
        ['2:2 with one word changed', 'ذلك الكتاب لا شك فيه هدى للمتقين'],
        ['2:43 with words swapped', 'وأقيموا الزكاة وآتوا الصلاة واركعوا مع الراكعين'],
        ['stitched 2:255 and 112:1', 'الله لا إله إلا هو الحي القيوم قل هو الله أحد'],
    ];
    it.each(fakes)('rejects %s', (_name, input) => {
        expect(inQuran(input)).toBe(false);
        expect(validator.validate(input).isValid).toBe(false);
    });

    it('rejects generated modern-spelling fakes', () => {
        let seed = 7;
        const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
        const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
        const vocab = [...new Set(verses.flatMap((v) => v.textImlaei.split(' ')))].filter((w) => /[\u0621-\u064A]{3,}/.test(w));
        const long = verses.filter((v) => imlaeiBody(v).split(' ').length >= 5);
        const accepted: string[] = [];
        let tested = 0;
        for (let i = 0; i < 600; i++) {
            const words = imlaeiBody(pick(long)).split(' ');
            const j = 1 + Math.floor(rand() * (words.length - 2));
            const kind = i % 3;
            if (kind === 0) words[j] = pick(vocab);
            else if (kind === 1) words.splice(j, 1);
            else [words[j], words[j + 1]] = [words[j + 1], words[j]];
            const fake = words.join(' ');
            if (inQuran(fake)) continue;
            tested++;
            if (validator.validate(fake).isValid) accepted.push(fake);
        }
        expect(tested).toBeGreaterThan(400);
        expect(accepted).toEqual([]);
    }, 120_000);
});

describe('validateAnswer: a whole AI answer, one verdict per quote', () => {
    it('splits quotes on English text and checks each', () => {
        const answer =
            'The Quran reminds us: "إن مع العسر يسرا" (94:6). It also says: ' +
            '"لا يكلف الله نفسا إلا وسعها" (2:286). These verses teach patience.';
        const r = validator.validateAnswer(answer);
        expect(r.quotes).toHaveLength(2);
        expect(r.quotes.map((q) => q.validation.isValid)).toEqual([true, true]);
        expect(r.quotes.map((q) => q.citedReference)).toEqual(['94:6', '2:286']);
        expect(r.quotes.map((q) => q.referenceCheck)).toEqual(['matches', 'matches']);
        expect(r.allValid).toBe(true);
    });

    it('reads references written before the quote', () => {
        const r = validator.validateAnswer(
            'In Surah Al-Ikhlas (112:1), Allah says: قل هو الله أحد. And in 2:255: الله لا إله إلا هو الحي القيوم'
        );
        expect(r.quotes.map((q) => q.citedReference)).toEqual(['112:1', '2:255']);
        expect(r.quotes.map((q) => q.referenceCheck)).toEqual(['matches', 'matches']);
    });

    it('flags a real verse with the wrong reference', () => {
        const r = validator.validateAnswer('Allah says: "إن مع العسر يسرا" (Surah Ash-Sharh 94:8)');
        const q = r.quotes[0];
        expect(q.validation.isValid).toBe(true);
        expect(q.referenceCheck).toBe('mismatch');
        expect(r.allValid).toBe(false);
    });

    it('shows the real cited verse when the quote is invented', () => {
        const r = validator.validateAnswer('The Quran says: "إِنَّ اللَّهَ غَفُورٌ وَدُودٌ" (Surah Al-Buruj 85:14)');
        const q = r.quotes[0];
        expect(q.validation.isValid).toBe(false);
        expect(q.referenceCheck).toBe('mismatch');
        expect(q.citedText).toBe(byRef.get('85:14')!.text);
        expect(r.allValid).toBe(false);
    });

    it('reports a reference that does not exist', () => {
        const r = validator.validateAnswer('As stated in 2:300: "لا يكلف الله نفسا إلا وسعها"');
        expect(r.quotes[0].referenceCheck).toBe('not_found');
        expect(r.allValid).toBe(false);
    });

    it('keeps a numbered passage together as one quote', () => {
        const r = validator.validateAnswer('Surah Al-Ikhlas:\nقل هو الله أحد ﴿١﴾ الله الصمد ﴿٢﴾ لم يلد ولم يولد ﴿٣﴾ ولم يكن له كفوا أحد ﴿٤﴾');
        expect(r.quotes).toHaveLength(1);
        expect(r.quotes[0].validation.isValid).toBe(true);
        expect(r.quotes[0].validation.reference).toBe('112:1-4');
    });

    it('splits two quotes separated only by a reference', () => {
        const r = validator.validateAnswer('«إن مع العسر يسرا» 94:6 «قل هو الله أحد» 112:1');
        expect(r.quotes).toHaveLength(2);
        expect(r.quotes.map((q) => q.referenceCheck)).toEqual(['matches', 'matches']);
    });

    it('accepts a range reference and Arabic-Indic digits', () => {
        const r = validator.validateAnswer('(١١٢:١-٢) قل هو الله أحد الله الصمد');
        expect(r.quotes[0].citedReference).toBe('112:1-2');
        expect(r.quotes[0].referenceCheck).toBe('matches');
    });

    it('accepts a reference to the first verse of a quote that runs on', () => {
        const r = validator.validateAnswer('"وجعلنا نومكم سباتا وجعلنا الليل لباسا" (78:9)');
        expect(r.quotes[0].referenceCheck).toBe('matches');
    });

    it('catches a reference one verse off', () => {
        const r = validator.validateAnswer('"ربنا آتنا في الدنيا حسنة وفي الآخرة حسنة" (2:200)');
        expect(r.quotes[0].validation.isValid).toBe(true);
        expect(r.quotes[0].referenceCheck).toBe('mismatch');
    });

    it('checks separate verses pasted one per line on their own', () => {
        const r = validator.validateAnswer('قل هو الله أحد\nإن مع العسر يسرا');
        expect(r.quotes.map((q) => q.validation.reference)).toEqual(['112:1', '94:6']);
        expect(r.allValid).toBe(true);
    });

    it('still flags a fake line among real ones', () => {
        const r = validator.validateAnswer('قل هو الله أحد\nإن الله غفور ودود');
        expect(r.quotes.map((q) => q.validation.isValid)).toEqual([true, false]);
        expect(r.allValid).toBe(false);
    });

    it('a quote with no reference is judged on its text alone', () => {
        const r = validator.validateAnswer('He recited "ذلك الكتاب لا ريب فيه" softly.');
        expect(r.quotes[0].referenceCheck).toBe('none');
        expect(r.allValid).toBe(true);
    });

    it('returns no quotes for text without Arabic', () => {
        const r = validator.validateAnswer('No Arabic here, 2:255.');
        expect(r.quotes).toEqual([]);
        expect(r.allValid).toBe(false);
    });
});

describe('a number after the name of a hadith book', () => {
    const verse = 'إن مع العسر يسرا';
    const say = (place: string, ref: string) => place.replace('{}', ref);

    it.each(hadithRefs.hadith)('%s is not read as surah:ayah', (place) => {
        const q = validator.validateAnswer(`"${verse}" ${say(place, '2:255')}`).quotes[0];
        expect(q.citedReference).toBeUndefined();
        expect(q.referenceCheck).toBe('none');
        expect(q.hadithReference).toMatch(/^\d+:\d+$/);
    });
    it.each(hadithRefs.quran)('%s is read as surah:ayah', (place) => {
        const q = validator.validateAnswer(`"${verse}" ${say(place, '2:255')}`).quotes[0];
        expect(q.citedReference).toBe('2:255');
        expect(q.referenceCheck).toBe('mismatch');
        expect(q.hadithReference).toBeUndefined();
    });

    it('a hadith with Bukhari 1:1 is not told that it cites the Fatihah', () => {
        const r = validator.validateAnswer('The Prophet said: "إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى" (Sahih al-Bukhari 1:1)');
        expect(r.quotes).toHaveLength(1);
        expect(r.quotes[0].validation.isValid).toBe(false);
        expect(r.quotes[0].hadithReference).toBe('1:1');
        expect(r.quotes[0].citedText).toBeUndefined();
        expect(r.allValid).toBe(false);
    });
    it('the wrong verse number next to it is still found', () => {
        const r = validator.validateAnswer(`"إنما الأعمال بالنيات" (Bukhari 1:1). Allah says: "${verse}" (94:8).`);
        expect(r.quotes.map((q) => [q.citedReference, q.hadithReference, q.referenceCheck])).toEqual([
            [undefined, '1:1', 'none'],
            ['94:8', undefined, 'mismatch'],
        ]);
    });
    it('a hadith never takes the verse number of the next quote', () => {
        const r = validator.validateAnswer(`"إنما الأعمال بالنيات" (Bukhari 1:1). In 94:6 Allah says: "${verse}"`);
        expect(r.quotes[0].citedReference).toBeUndefined();
        expect(r.quotes[0].hadithReference).toBe('1:1');
    });
    it('splits the quotes in the same way as with any other number', () => {
        const spans = (book: string) => validator.validateAnswer(`«${verse}» ${book} «قل هو الله أحد» (112:1)`).quotes.map((q) => q.text);
        expect(spans('(Bukhari 1:1)')).toEqual(spans('(Number 1:1)'));
        expect(spans('(Bukhari 1:1)')).toHaveLength(2);
    });
    // The number of the verse can stand next to it, so the answer is not called correct.
    it.each([
        `"${verse}" (Sahih al-Bukhari 65:4; Quran 94:7)`,
        `Sahih al-Bukhari 65:4 explains this verse. Allah says: "${verse}" (94:7)`,
        `In Quran 94:7 (see also Sahih al-Bukhari 65:4), Allah says: "${verse}"`,
    ])('a hadith number never makes a wrong verse number correct: %s', (text) => {
        const r = validator.validateAnswer(text);
        expect(r.quotes[0].validation.isValid).toBe(true);
        expect(r.allValid).toBe(false);
    });
});

describe('a blessing after a name', () => {
    const verse = 'إن مع العسر يسرا';
    it.each(hadithRefs.blessings)('%s is not in the Quran, and is not a quote', (b) => {
        expect(validator.validate(b).isValid).toBe(false);
        expect(validator.validateAnswer(`He (${b}) said this.`).quotes).toEqual([]);
    });
    it.each(['ﷺ', '(ﷺ)', '(صلى الله عليه وسلم)', '(صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ)', '(عليه السلام)', '(رضي الله عنه)'])('%s is not a quote', (b) => {
        const r = validator.validateAnswer(`Allah told the Prophet ${b}: "${verse}" (94:6)`);
        expect(r.quotes.map((q) => q.text)).toEqual([verse]);
        expect(r.quotes[0].referenceCheck).toBe('matches');
        expect(r.allValid).toBe(true);
        expect(validator.validateAnswer(`The Prophet ${b} said: "Actions are by intentions" (Bukhari 1:1)`).quotes).toEqual([]);
    });
    it('a real verse right after it is still a real verse', () => {
        for (const t of [`He ﷺ: «${verse}»`, `(ﷺ) "${verse}" (94:6)`, `Musa عليه السلام: ${verse}`]) {
            const q = validator.validateAnswer(t).quotes;
            expect([q.length, q[0].text, q[0].validation.isValid]).toEqual([1, verse, true]);
        }
    });
    it('is still checked when it is the whole text, or a part of a longer quote', () => {
        expect(validator.validateAnswer('صلى الله عليه وسلم').quotes).toHaveLength(1);
        expect(validator.validateAnswer(`He said: "قال رسول الله ﷺ إنما الأعمال بالنيات"`).quotes[0].text).toContain('ﷺ');
    });
    it('words that are in the Quran are still a quote', () => {
        expect(validator.validateAnswer('Allah says: "رضي الله عنهم" (98:8)').quotes).toHaveLength(1);
    });
    // The writer put these words in the place of Quran text, so they must be checked.
    it.each(hadithRefs.wrongQuotes)('does not hide a wrong quote: %s', (text) => {
        const r = validator.validateAnswer(text);
        expect(r.allValid).toBe(false);
        expect(r.quotes.some((q) => !q.validation.isValid)).toBe(true);
    });
    it.each(hadithRefs.afterName)('is cut off from the verse: %s', (text) => {
        const r = validator.validateAnswer(text);
        expect(r.quotes).toHaveLength(1);
        expect(r.allValid).toBe(true);
    });
});

describe('a reply that is written in Arabic', () => {
    it.each(arabicReplies)('$name', ({ text, quotes, unchecked }) => {
        const r = validator.validateAnswer(text);
        expect(r.quotes.map((q) => ({ text: q.text, valid: q.validation.isValid, cited: q.citedReference ?? null, check: q.referenceCheck }))).toEqual(quotes);
        expect(r.unchecked).toEqual(unchecked);
        for (const q of r.quotes) expect(text.slice(q.startIndex, q.endIndex)).toBe(q.text);
    });
});

describe('the Basmala is not a part of 95:1 and 97:1', () => {
    it.each(['95:1', '97:1', '112:1'])('%s', (ref) => {
        const [s, a] = ref.split(':').map(Number);
        const v = validator.getVerse(s, a)!;
        const body = v.text.split(' ').slice(4).join(' ');
        for (const text of [body, imlaeiBody(v as never)]) {
            expect(validator.validate(text)).toMatchObject({ isValid: true, reference: ref });
            expect(['exact', 'normalized']).toContain(validator.validate(text).matchType);
        }
        expect(validator.validateAnswer(`"${body}" (${ref})`).quotes[0]).toMatchObject({ referenceCheck: 'matches', citedText: body });
    });
});
