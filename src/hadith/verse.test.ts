import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import verses from '../../data/quran-verses.min.json';
import { QuranValidator } from '../validator';
import type { Hadith } from './types';
import { verseChecker } from './verse';

// The quick look may only skip texts that the Quran engine also refuses.
const quran = new QuranValidator();
const isVerse = verseChecker(quran);
const engine = (t: string) => quran.validate(t).isValid;

let seed = 20261223;
const rnd = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
};
const pick = <T,>(list: readonly T[]): T => list[rnd(list.length)];
const many = <T,>(n: number, f: () => T): T[] => Array.from({ length: n }, f);
const cut = (t: string, min = 2) => {
    const w = t.split(/\s+/);
    const from = rnd(Math.max(1, w.length - min));
    return w.slice(from, from + min + rnd(12)).join(' ');
};
type Verse = { surah: number; ayah: number; text: string; textImlaei?: string };
const all = verses as Verse[];
const spelling = (v: Verse) => (rnd(2) && v.textImlaei) || v.text;

describe('the verse check gives the answers of the Quran engine', () => {
    it('every verse, in both spellings', () => {
        const missed = all.flatMap((v) => [v.text, v.textImlaei ?? v.text]).filter((t) => !isVerse(t));
        expect(missed.filter(engine)).toEqual([]);
        // The engine accepts a whole verse, so nothing is missed at all.
        expect(missed).toEqual([]);
    }, 300_000);

    it('parts of verses, and verses in a row in mixed spelling', () => {
        const parts = many(120, () => cut(spelling(pick(all))));
        const rows = many(60, () => {
            const at = rnd(all.length - 5);
            return all.slice(at, at + 2 + rnd(3)).map(spelling).join(rnd(2) ? ' ' : ' ﴿١﴾ ');
        });
        const short = many(40, () => {
            const at = 5600 + rnd(600);
            return all.slice(at, at + 2 + rnd(4)).map(spelling).join(' ');
        });
        const list = [...parts, ...rows, ...short];
        const yes = list.filter(engine);
        expect(yes.length).toBeGreaterThan(150);
        expect(yes.filter((t) => !isVerse(t))).toEqual([]);
        expect(list.filter((t) => isVerse(t) !== engine(t))).toEqual([]);
    }, 300_000);

    it('altered verses', () => {
        const list = many(120, () => {
            const w = cut(spelling(pick(all)), 4).split(' ');
            const at = rnd(w.length);
            const how = rnd(4);
            if (how === 0) w.splice(at, 1);
            else if (how === 1) w.splice(at, 1, pick(all).text.split(' ')[0]);
            else if (how === 2) w.splice(at, 0, 'قال');
            else w.push(...cut(spelling(pick(all))).split(' '));
            return w.join(' ');
        });
        expect(list.filter((t) => isVerse(t) !== engine(t))).toEqual([]);
    }, 300_000);

    it('hadith quotes, and it skips most of them', () => {
        const hadiths = ['hadeethenc', 'bukhari', 'tirmidhi'].flatMap((n) => JSON.parse(readFileSync(`docs/hadith-data/v1/${n}.json`, 'utf8')) as Hadith[]);
        const list = many(200, () => cut(pick(hadiths).text, 3));
        expect(list.filter((t) => isVerse(t) !== engine(t))).toEqual([]);
        expect(list.filter((t) => isVerse.maybe(t)).length).toBeLessThan(20);
        // Verses quoted inside hadiths are still seen.
        const quoted = hadiths.flatMap((h) => [...h.text.matchAll(/\{([^{}]{12,200})\}/g)].map((m) => m[1])).slice(0, 60);
        expect(quoted.length).toBeGreaterThan(50);
        expect(quoted.filter((t) => isVerse(t) !== engine(t))).toEqual([]);
    }, 300_000);

    it('marks, spelling and text that is not Arabic', () => {
        const list = ['«إِنَّ اللَّهَ مَعَ الصَّابِرِينَ» (2:153)', 'يا أيها الناس اتقوا ربكم', 'يأيها الناس اتقوا ربكم', 'حم عسق', 'الم', 'حـــم', 'English only', '', '123', 'ۀۀۀ'];
        expect(list.map(isVerse)).toEqual(list.map(engine));
        expect(isVerse('إن الله مع الصابرين')).toBe(true);
    });
});
