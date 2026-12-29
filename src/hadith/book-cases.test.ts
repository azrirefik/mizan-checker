import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { namedBooks } from './book';

// About 1,000 short texts written by a reviewer who had not written the reader, to
// make it name a wrong book. Q1 to Q4 stand for quotes. After the text: the books of each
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
        expect(full.length / cases.length).toBeGreaterThan(0.75);
    });
});

// ---------- whole answers in one layout ----------

const BOOKS = ['bukhari', 'muslim', 'tirmidhi', 'ibnmajah'];
/** For each language: the source as a note, and as a name only */
const SOURCES: Record<string, string[][]> = {
    en: [['Sahih al-Bukhari 1', 'Sahih Muslim 55', 'Sunan at-Tirmidhi 1987', 'Sunan Ibn Majah 2340'], ['Bukhari', 'Muslim', 'Tirmidhi', 'Ibn Majah']],
    ms: [['HR. Bukhari no. 1', 'HR. Muslim no. 55', 'HR. Tirmidzi', 'HR. Ibnu Majah'], ['Riwayat al-Bukhari', 'Riwayat Muslim', 'Riwayat al-Tirmizi', 'Riwayat Ibnu Majah']],
    ar: [['صحيح البخاري', 'صحيح مسلم', 'سنن الترمذي', 'سنن ابن ماجه'], ['رواه البخاري', 'رواه مسلم', 'رواه الترمذي', 'رواه ابن ماجه']],
};
const LABEL: Record<string, string> = { en: 'Source', ms: 'Sumber', ar: 'المصدر' };
const TRANSLATION: Record<string, string> = { en: '"Actions are by intentions."', ms: 'Maksudnya: "Amalan dengan niat."', ar: '' };
const NOTE = [(s: string) => s, (s: string) => `(${s})`, (s: string) => `[${s}]`, (s: string) => `**${s}**`, (s: string, l: string) => `${LABEL[l]}: ${s}`, (s: string, l: string) => `**${LABEL[l]}:** ${s}`, (s: string) => `- ${s}`, (s: string) => `\u2014 ${s}`];
const NARRATOR: Record<string, string> = { en: 'Narrator: Anas ibn Malik', ms: 'Perawi: Anas bin Malik', ar: 'الراوي: أنس بن مالك' };
const QUOTED = [(q: string) => q, (q: string) => `«${q}»`, (q: string) => `"${q}"`, (q: string) => `> ${q}`, (q: string) => `**${q}**`, (q: string) => `- ${q}`];

describe('answers with several quotes in one layout', () => {
    it.each(['above', 'below', 'table'])('source %s the quote: never the book of another quote', (layout) => {
        let seed = 7;
        const pick = <T>(a: T[]): T => a[(seed = (seed * 48271) % 2147483647) % a.length];
        let read = 0;
        let all = 0;
        for (let i = 0; i < 4000; i++) {
            const lang = pick(['en', 'ms', 'ar']);
            const [names, note, quoted, near, far] = [pick(SOURCES[lang]), pick(NOTE), pick(QUOTED), pick(['\n', '\n\n']), pick(['\n', '\n\n', '\n\n---\n\n'])];
            const [translated, numbered, narrated, gaps] = [pick([true, false]), pick([true, false, false]), pick([true, false]), pick([true, false, false])];
            // Not clear for a person either
            if ((near === '\n\n' && far === '\n') || (gaps && near === far)) continue;
            let text = layout === 'table' ? '| Hadith | Source | Note |\n|---|---|---|\n' : '';
            const places: { start: number; end: number }[] = [];
            const want: string[] = [];
            for (let k = 0; k < 2 + (i % 3); k++) {
                const b = pick([0, 1, 2, 3]);
                // Some quotes have no source.
                const named = !gaps || layout === 'table' || pick([true, true, false]);
                want.push(named ? BOOKS[b] : '');
                const narrator = narrated ? NARRATOR[lang] + near : '';
                const [above, below] = named ? [note(names[b], lang) + near + narrator, near + narrator + note(names[b], lang)] : ['', ''];
                const meaning = translated && TRANSLATION[lang] ? near + TRANSLATION[lang] : '';
                const part = layout === 'table' ? `| ${QUOTES[k]} | ${names[b]} | ok |\n` : (k ? far : '') + (numbered ? `${k + 1}. ` : '') + (layout === 'above' ? above + quoted(QUOTES[k]) + meaning : quoted(QUOTES[k]) + meaning + below);
                const start = text.length + part.indexOf(QUOTES[k]);
                places.push({ start, end: start + QUOTES[k].length });
                text += part;
            }
            namedBooks(text, places).forEach((n, k) => {
                if (want[k]) all++;
                if (!n) return;
                read++;
                expect([text, k, n.books.join()]).toEqual([text, k, want[k]]);
            });
        }
        expect(read / all).toBeGreaterThan(0.9);
    });
});
