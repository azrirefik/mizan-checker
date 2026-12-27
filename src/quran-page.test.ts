import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const page = readFileSync('docs/index.html', 'utf8');

/** Runs the page's own loadHistory with a small stand-in for the drawer list. */
function drawHistory(items: Array<{ text: string; time: number }>) {
    const start = page.indexOf('function loadHistory()');
    const source = page.slice(start, page.indexOf('\nfunction loadFromHistory', start));
    const list = { className: 'drawer-body', textContent: '', innerHTML: '' };
    new Function('localStorage', '$', 'esc', `${source}; loadHistory();`)(
        { getItem: () => JSON.stringify(items) },
        () => list,
        (s: string) => s
    );
    return list;
}

describe('recent checks on the Quran page', () => {
    // Only .drawer-body scrolls. Without it a long list pushes "Clear history" off the screen.
    it('keeps the class that makes the list scroll', () => {
        expect(page).toMatch(/\.drawer-body\{[^}]*overflow:auto/);
        const full = drawHistory(Array.from({ length: 20 }, () => ({ text: 'قل هو الله أحد', time: 0 })));
        expect(full.innerHTML.match(/class="h-item"/g)).toHaveLength(20);
        expect(full.className.split(' ')).toContain('drawer-body');
        expect(drawHistory([]).className.split(' ')).toContain('drawer-body');
    });
});
