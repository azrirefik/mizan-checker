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

describe('the Quran page on a phone', () => {
    // Safari on iPhone pads buttons. With no size of their own the icons shrink to nothing.
    it('gives the header icons a fixed size', () => {
        expect(page).toMatch(/\.nav \.icon-btn\{[^}]*padding:0[;}]/);
        expect(page).toMatch(/\.icon-btn svg\{[^}]*width:18px;height:18px;flex:none/);
    });

    // The results sit below the examples, so on a phone they are off the screen.
    async function check(text: string, { loaded = true, calm = false } = {}) {
        const start = page.indexOf('function checkInput()');
        expect(start).toBeGreaterThan(-1);
        const source = page.slice(start, page.indexOf('\n}', start) + 2);
        const calls: unknown[] = [];
        new Function('$', 'validate', 'loadData', 'verseMap', 'matchMedia', `${source}; checkInput();`)(
            () => ({ value: text, scrollIntoView: (o: unknown) => calls.push(o) }),
            () => calls.push('validate'),
            () => Promise.resolve(),
            loaded ? new Map() : null,
            () => ({ matches: calm })
        );
        await Promise.resolve();
        return calls;
    }
    it('moves to the result after a check', async () => {
        expect(await check('قل هو الله أحد')).toEqual(['validate', { behavior: 'smooth', block: 'start' }]);
        expect(await check('قل هو الله أحد', { calm: true })).toEqual(['validate', { behavior: 'auto', block: 'start' }]);
        expect(page).toMatch(/\.results\{[^}]*scroll-margin-top:84px/);
    });
    it('stays where it is when there is no result', async () => {
        expect(await check('  ')).toEqual([]);
        expect(await check('قل هو الله أحد', { loaded: false })).toEqual(['validate']);
    });
    it('uses the same check for the button, the examples, the history and links', () => {
        expect(page.match(/(?<!function )\bvalidate\(\)/g)).toHaveLength(1);
        expect(page.match(/(?<!function )\bcheckInput\(\)/g)).toHaveLength(5);
    });
});
