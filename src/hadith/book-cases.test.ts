import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { namedBooks } from './book';

// 441 short texts written by a reviewer who had not written the reader, to make it
// name a wrong book. Q1 to Q4 stand for quotes. After the text: the books of each
// quote. Reading less is allowed. Reading a book that is not there never is.
const QUOTES = ['إنما الأعمال بالنيات', 'لا ضرر ولا ضرار', 'الدين النصيحة', 'من غشنا فليس منا'];
const cases: [string, ...string[]][] = JSON.parse(readFileSync('test-data/book-cases.json', 'utf8'));

function read(template: string): string[][] {
    let text = '';
    const places: { start: number; end: number }[] = [];
    for (const p of template.split(/(Q[1-4])/)) {
        const quote = /^Q[1-4]$/.test(p) ? QUOTES[Number(p[1]) - 1] : undefined;
        if (quote) places.push({ start: text.length, end: text.length + quote.length });
        text += quote ?? p;
    }
    return namedBooks(text, places).map((n) => (n ? [...n.books, ...n.others.map((o) => `(${o})`)] : []));
}
const books = (s: string) => s.match(/\([^)]*\)|[a-z]+/g) ?? [];

describe('texts that try to get a wrong book', () => {
    it.each(cases)('%s', (text, ...want) => {
        const got = read(text);
        expect(got).toHaveLength(want.length);
        got.forEach((list, i) => list.forEach((b) => expect(books(want[i])).toContain(b)));
    });
    it('reads most of them in full', () => {
        const full = cases.filter(([text, ...want]) => read(text).every((list, i) => list.join() === books(want[i]).join()));
        expect(full.length / cases.length).toBeGreaterThan(0.87);
    });
});
