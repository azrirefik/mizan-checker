import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// Pasted text must stay on the device. A query string reaches the host, a fragment does not.
const read = (f: string) => readFileSync(`docs/${f}`, 'utf8');
const page = read('index.html');

describe('pasted text stays out of the page address', () => {
    it('never writes pasted text to the query string', () => {
        expect(page).not.toContain("searchParams.set('q'");
        expect(page).toContain('#q=');
    });

    it('converts an old ?q= link before the page requests anything else', () => {
        const convert = page.indexOf('history.replaceState');
        expect(convert).toBeGreaterThan(-1);
        expect(convert).toBeLessThan(page.indexOf('<link '));
    });

    it('checks a #q= link pasted into an open tab', () => {
        expect(page).toContain("addEventListener('hashchange'");
    });

    it.each(['index.html', 'about.html', 'methodology.html'])('%s sends no referrer', (file) => {
        expect(read(file)).toContain('<meta name="referrer" content="no-referrer">');
    });
});
