import { describe, expect, it } from 'vitest';
import cases from '../test-data/real-verses.json';
import named from '../test-data/surah-names.json';
import mixed from '../test-data/changed-verses.json';
import changedWords from '../test-data/changed-words.json';
import surahs from '../data/quran-surahs.min.json';
import versesData from '../data/quran-verses.min.json';
import { QuranValidator } from './index';

const validator = new QuranValidator();

describe('one verse, more than one spelling, and passages that start or end inside a verse', () => {
    it.each(cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
        const r = validator.validate(c.text);
        expect([r.isValid, r.isValid ? r.reference : undefined]).toEqual([c.valid, c.reference]);
    });

    it('accepts the right reference of each of them', () => {
        for (const c of cases.filter((x) => x.valid)) {
            const q = validator.validateAnswer(`Allah says: "${c.text}" (${c.reference})`).quotes;
            expect([c.name, q.length, q[0].validation.isValid, q[0].referenceCheck]).toEqual([c.name, 1, true, 'matches']);
        }
    });

    it('tells which verse is only there in part', () => {
        const parts = (text: string) => validator.validate(text).multiVerse?.map((s) => [s.reference, s.partial ?? false]);
        expect(parts('ومن يتق الله يجعل له مخرجا ويرزقه من حيث لا يحتسب')).toEqual([['65:2', true], ['65:3', true]]);
        expect(parts('والعصر إن الإنسان لفي خسر إلا الذين آمنوا')).toEqual([['103:1', false], ['103:2', false], ['103:3', true]]);
    });
});

// The words of the Quran in modern spelling, each in the other spellings that people and AI models use.
describe('every verse in the other spellings', () => {
    const plain = (s: string) => s.normalize('NFC').replace(/[\u064B-\u0652\u0670\u06D6-\u06ED\u0640]/g, '');
    const word = (s: string) => new RegExp(`(?<![\u0621-\u064A])${s}(?![\u0621-\u064A])`, 'g');
    it.each([
        ['ؤو', /[ءئؤ](?=و)/g, 'ؤ'], ['ئو', /[ءئؤ](?=و)/g, 'ئ'], ['ءو', /[ئؤ](?=و)/g, 'ء'],
        ['السموات', /سماوات/g, 'سموات'], ['إسحق', /سحاق/g, 'سحق'], ['إسمعيل', /سماعيل/g, 'سمعيل'], ['الرحمان', /الرحمن/g, 'الرحمان'],
        ['داود', /داوود/g, 'داود'], ['داؤد', /داوود/g, 'داؤد'], ['شئ', /يء(?![\u0621-\u064A])/g, 'ئ'], ['أإذا', /(?<![\u0621-\u064A])أئ/g, 'أإ'],
        ['ءأنتم', /(?<![\u0621-\u064A])أأ/g, 'ءأ'], ['مئة', /مائة/g, 'مئة'], ['بن مريم', word('ابن مريم'), 'بن مريم'],
        ['يحي', /(?<![\u0621-\u064A])([ولف]*[ينأ]ح)يي(?![\u0621-\u064A])/g, '$1ي'], ['الزنى', word('الزنا'), 'الزنى'], ['ويلتى', /(يا ?(?:ويلت|حسرت|أسف))ا(?![\u0621-\u064A])/g, '$1ى'],
        ['الصلوة', /(صل|زك|حي)اة/g, '$1وة'],
    ] as Array<[string, RegExp, string]>)('%s', (_, from, to) => {
        let n = 0;
        for (const v of versesData as Array<{ surah: number; ayah: number; textImlaei?: string }>) {
            const text = plain(v.textImlaei ?? '');
            const other = text.replace(from, to);
            if (other === text) continue;
            n++;
            expect([`${v.surah}:${v.ayah}`, validator.validate(other).isValid]).toEqual([`${v.surah}:${v.ayah}`, true]);
        }
        expect(n).toBeGreaterThan(0);
    });
});

describe('references with the name of a surah', () => {
    it.each(named.one.map((c) => [c.text, c] as const))('%s', (_, c) => {
        const { quotes } = validator.validateAnswer(c.text);
        expect(quotes.map((q) => [q.validation.isValid, q.citedReference ?? null, q.referenceCheck])).toEqual([[true, c.cited, c.check]]);
    });

    it.each(named.more.map((c) => [c.text, c] as const))('%s', (_, c) => {
        expect(validator.validateAnswer(c.text).quotes.map((q) => q.citedReference ?? null)).toEqual(c.cites);
    });

    it.each(named.verse.map((c) => [c.text, c] as const))('is not read in the words of a verse: %s', (_, c) => {
        const { quotes, unchecked } = validator.validateAnswer(c.text);
        expect([quotes.every((q) => q.validation.isValid), quotes.some((q) => q.referenceCheck !== 'matches' && q.citedReference), unchecked]).toEqual([true, false, []]);
        if (c.quote) expect(quotes.map((q) => q.text)).toEqual([c.quote]);
        else expect(quotes.map((q) => q.text).join(' ')).toContain(c.text.match(/الرحمن|والعصر|والفجر|الفلق/)![0]);
    });

    it('reads all 114 names, in Arabic and in the English of the data', () => {
        for (const s of surahs) {
            const first = (versesData as Array<{ surah: number; ayah: number; textImlaei: string }>).find((v) => v.surah === s.number && v.ayah === 2)!;
            for (const name of [s.name, `Surah ${s.englishName}`]) {
                const { quotes } = validator.validateAnswer(`"${first.textImlaei}" (${name}: 2)`);
                expect([name, quotes[0].citedReference, quotes[0].referenceCheck]).toEqual([name, `${s.number}:2`, 'matches']);
            }
        }
    });
});

describe('a reply with one changed verse', () => {
    it.each(mixed.changed.map((c) => [c.name, c] as const))('is never all valid: %s', (_, c) => {
        const { allValid, quotes } = validator.validateAnswer(c.text);
        expect([allValid, quotes.some((q) => !q.validation.isValid)]).toEqual([false, true]);
    });

    it.each(mixed.right.map((c) => [c.name, c] as const))('is all valid when nothing is changed: %s', (_, c) => {
        expect(validator.validateAnswer(c.text).quotes.filter((q) => !q.validation.isValid).map((q) => q.text)).toEqual([]);
    });
});

describe('the words of a changed verse', () => {
    it('does not say that a word in another spelling is not in the Quran', () => {
        const wrong = (text: string) => validator.analyzeFabrication(text).words.filter((w) => w.isFabricated).map((w) => w.word);
        expect(wrong('له ما في السموات وما في الحاسوب')).toEqual(['الحاسوب']);
        expect(wrong('إن الرحمان على كل شئ مسؤولا رؤوف')).toEqual([]);
    });
});

describe('a surah with a changed word says which word it is', () => {
    it.each(changedWords.map((c) => [c.name, c] as const))('%s', (_, c) => {
        const r = validator.validate(c.text);
        expect([r.isValid, r.matchType, r.unmatchedWords ?? [], r.missingWords ?? []]).toEqual([false, 'multi_verse', c.unmatched, c.missing]);
    });
});
