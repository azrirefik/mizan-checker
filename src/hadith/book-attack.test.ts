import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import type { Book } from './book';
import { checkHadith } from './check';
import type { Gaps } from './compare';
import { HadithIndex } from './index';
import type { Hadith } from './types';
import { pageView } from './view';
import { words } from './words';

// Real hadiths, with their own book and with other books named beside them.
const json = (f: string) => JSON.parse(readFileSync(`docs/hadith-data/v1/${f}.json`, 'utf8'));
const BOOKS: Book[] = ['bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'];
const AR: Record<Book, string> = { bukhari: 'البخاري', muslim: 'مسلم', abudawud: 'أبو داود', tirmidhi: 'الترمذي', nasai: 'النسائي', ibnmajah: 'ابن ماجه' };
const EN: Record<Book, string> = { bukhari: 'Sahih al-Bukhari', muslim: 'Sahih Muslim', abudawud: 'Sunan Abi Dawud', tirmidhi: "Jami' at-Tirmidhi", nasai: "Sunan an-Nasa'i", ibnmajah: 'Sunan Ibn Majah' };
const data = Object.fromEntries(BOOKS.map((b) => [b, json(b)])) as Record<Book, Hadith[]>;
const gaps: Gaps = json('gaps');
const index = new HadithIndex([...json('hadeethenc'), ...BOOKS.flatMap((b) => data[b])]);
const see = (t: string) => {
    const c = checkHadith(t, index, () => false, gaps);
    // The words that were compared: without the names of narrators before them.
    return pageView(t, c).results.map((r, i) => ({ ...r, compared: c.results[i].core ?? c.results[i].quote }));
};

let seed = 20261229;
const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

/** A piece of 8 to 15 words from the middle of a real hadith */
function piece(): { book: Book; text: string } {
    for (;;) {
        const book = BOOKS[next(BOOKS.length)];
        const h = data[book][next(data[book].length)];
        const w = words(h.text);
        const size = 8 + next(8);
        if (w.length < size + 4) continue;
        // From the second half, because the first often holds only names of narrators.
        const half = Math.floor((w.length - size) / 2);
        const i = half + next(half);
        const text = h.text.slice(w[i].start, w[i + size - 1].end);
        if (/[«»"“”\n()[\]{}:]/.test(text)) continue;
        return { book, text };
    }
}
/** Written again here on purpose: the words side by side, with or without "and" or "so" before the first. */
const plain = Object.fromEntries(BOOKS.map((b) => [b, data[b].map((h) => ` ${words(h.text).map((x) => x.w).join(' ')} `).join('\n')])) as Record<Book, string>;
const holds = (b: Book, text: string) => {
    const w = words(text).map((x) => x.w).join(' ');
    return ['', 'و', 'ف'].some((p) => plain[b].includes(` ${p}${w} `)) || (/^[وف]/.test(w) && plain[b].includes(` ${w.slice(1)} `));
};

it('a hadith that our copy of Muslim lacks, and another copy has (667), gets no line', () => {
    const [r] = see('«أرأيتم لو أن نهرا بباب أحدكم يغتسل منه كل يوم خمس مرات» رواه مسلم');
    expect([r.wording, r.book]).toEqual(['same', undefined]);
});

describe('1,000 pieces of real hadiths', () => {
    const list = Array.from({ length: 1000 }, piece);
    it('with their own book never get an amber line, and never "not in it"', () => {
        let same = 0;
        list.forEach(({ book, text }, i) => {
            const t = i % 2 ? `«${text}» رواه ${AR[book]}` : `«${text}» (${EN[book]} 12)`;
            const [r] = see(t);
            if (r.wording !== 'same') return;
            same++;
            expect(r.book?.title, t).toBeUndefined();
            expect(r.book?.lines[0], t).toMatch(/ These words are in it\.$/);
        });
        expect(same).toBeGreaterThan(850);
    }, 300_000);
    it('with a book that does not have them never get "These words are in it"', () => {
        let amber = 0;
        for (const { book, text } of list) {
            const other = BOOKS.filter((b) => b !== book && !holds(b, text));
            if (!other.length) continue;
            const b = other[next(other.length)];
            const [r] = see(`«${text}» رواه ${AR[b]}`);
            if (holds(b, r.compared)) continue;
            expect(r.book?.lines.join(' ') ?? '', `${b}: ${text}`).not.toContain('These words are in it');
            if (r.book?.title) amber++;
        }
        expect(amber).toBeGreaterThan(300);
    }, 300_000);
    it('two books, one true: never amber. In a list, each has its own book', () => {
        for (let i = 0; i + 1 < 300; i += 2) {
            const [a, b] = [list[i], list[i + 1]];
            const wrong = BOOKS.find((x) => x !== a.book && !holds(x, a.text));
            if (wrong) for (const r of see(`«${a.text}» رواه ${AR[wrong]} و${AR[a.book]}`)) expect(r.book?.title, a.text).toBeUndefined();
            const both = see(`1. «${a.text}» رواه ${AR[a.book]}\n2. «${b.text}» رواه ${AR[b.book]}`);
            for (const r of both) expect(r.book?.title, `${a.text} / ${b.text}`).toBeUndefined();
        }
    }, 300_000);
    it('names that do not say "it is in this book" give no line', () => {
        for (const { text } of list.slice(0, 60))
            for (const note of ['على شرط مسلم', 'رجاله رجال البخاري', 'صححه مسلم', 'every Muslim should know this', 'لم يروه البخاري', '(on the conditions of al-Bukhari and Muslim)', 'رواه مسلم بن يسار', 'هذا واجب على كل مسلم'])
                expect(see(`«${text}» ${note}`)[0].book, `${text} ${note}`).toBeUndefined();
    }, 300_000);
});
