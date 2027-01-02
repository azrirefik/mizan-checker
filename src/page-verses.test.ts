import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Quran text that is typed by hand in a page must be the text of the data file, letter for letter.
const read = (f: string) => readFileSync(f, 'utf8');
const verses: { surah: number; ayah: number; text: string; translation: string }[] = JSON.parse(read('docs/quran-verses.min.json'));
const verse = (surah: number, ayah: number) => verses.find((v) => v.surah === surah && v.ayah === ayah)!;
const between = (html: string, a: string, b: string) => html.slice(html.indexOf(a) + a.length, html.indexOf(b, html.indexOf(a) + a.length));

describe('Quran text in the pages', () => {
    it('About shows 7:8 as the data has it', () => {
        const pull = between(read('docs/about.html'), '<div class="pull">', '</section>');
        const shown = between(pull, '<div class="ar">', '</div>');
        expect(shown.split(' ')).toHaveLength(3);
        expect(verse(7, 8).text.startsWith(`${shown} `)).toBe(true);
        const english = between(pull, '&ldquo;', '&rdquo;');
        expect(english.length).toBeGreaterThan(20);
        expect(verse(7, 8).translation.startsWith(english)).toBe(true);
    });

    it('Methodology shows 1:1 as the data has it', () => {
        const html = read('docs/methodology.html');
        const column = html.slice(html.lastIndexOf('<div class="lab">Uthmani'));
        expect(between(column, '<div class="txt">', '</div>')).toBe(verse(1, 1).text);
    });
});
