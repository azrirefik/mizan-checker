import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import versesData from '../data/quran-verses.min.json';
import hadithRefs from '../test-data/hadith-references.json';
import arabicReplies from '../test-data/arabic-replies.json';

const page = readFileSync('docs/index.html', 'utf8');
const input = { value: '' };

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

describe('a hadith number on the Quran page', () => {
    // The page has its own copy of the code that reads an answer. Run that copy.
    const cut = (a: string, b: string) => page.slice(page.indexOf(a), page.indexOf(b, page.indexOf(a)));
    const source = cut('// ---- AI answers', '\nfunction renderMatchResult(');
    const real = new Set(['إن مع العسر يسرا', 'ورضوا عنه', 'قل هو الله أحد']);
    const run = new Function(
        'cleanQuranInput', 'checkQuote', 'surahCounts', 'versesData', 'normKey', 'wholeWordMatch', 'esc', 'hadithLine', 'getSurahName', 'renderShare',
        `${source}; return { findReferences, checkAnswer, renderAnswer };`
    )(
        (s: string) => s.replace(/[^\u0621-\u064A\s]/g, '').replace(/\s+/g, ' ').trim(),
        (s: string) => (real.has(s) ? { valid: true, kind: 'match', refs: ['94:6'] } : { valid: false, kind: 'none', fab: { words: [] } }),
        new Map([[1, 7], [2, 286], [94, 8]]),
        versesData,
        (s: string) => s,
        (a: string, b: string) => a.includes(b),
        (s: string) => s,
        () => '<p>Is this a hadith?</p>',
        () => null,
        () => ''
    ) as { findReferences(t: string): { raw: string; hadith: boolean }[]; checkAnswer(t: string): any[]; renderAnswer(q: any[]): string };

    it.each(hadithRefs.hadith)('%s is a hadith number', (place) => {
        expect(run.findReferences(place.replace('{}', '2:255')).pop()).toMatchObject({ raw: '2:255', hadith: true });
    });
    it.each(hadithRefs.quran)('%s is a surah and ayah', (place) => {
        expect(run.findReferences(place.replace('{}', '2:255')).pop()).toMatchObject({ raw: '2:255', hadith: false });
    });
    it('does not say that Bukhari 1:1 is the Fatihah', () => {
        const html = run.renderAnswer(run.checkAnswer('"إنما الأعمال بالنيات" (Sahih al-Bukhari 1:1)'));
        expect(html).toContain('Not in the Quran');
        expect(html).toContain('Is this a hadith?');
        expect(html).not.toContain('The answer cites');
        expect(html).not.toContain(versesData[0].text);
        expect(html).toContain('<strong>1:1</strong> comes after a hadith source, so Mizan did not read it as a surah and ayah. No verse number was checked for this quote.');
    });
    it.each([
        ['"إن مع العسر يسرا" (Sahih al-Bukhari 65:4; Quran 94:7)', 'Real verse, number not checked'],
        ['"إن مع العسر يسرا" (Bukhari 65:4) "إن مع العسر يسرا" (94:6)', 'All 2 quotes are real verses, but not every number was checked'],
    ])('is not green when a real verse has only a hadith number: %s', (text, badge) => {
        const html = run.renderAnswer(run.checkAnswer(text));
        expect(html).toContain(badge);
        expect(html).toContain('badge warn');
        expect(html).not.toContain('check out');
        expect(html).not.toContain('checks out');
        expect(html).not.toContain('has a problem');
        expect(html).not.toContain('against the reference the answer gives');
    });
    it.each(hadithRefs.wrongQuotes)('a blessing in the place of Quran text is not hidden: %s', (text) => {
        const html = run.renderAnswer(run.checkAnswer(text));
        expect(html).toContain('Not in the Quran');
        expect(html).toMatch(/ha(s|ve) a problem/);
    });
    it.each(hadithRefs.afterName)('a blessing after a name is cut off from the verse: %s', (text) => {
        expect(run.renderAnswer(run.checkAnswer(text))).toContain('The quote checks out');
    });
    it('still says when a real verse has the wrong number', () => {
        expect(run.renderAnswer(run.checkAnswer('"إن مع العسر يسرا" (94:8)'))).toContain('The answer cites <strong>94:8</strong>, but that verse says:');
    });
    it('has the same list of hadith sources as the package', () => {
        const rule = (s: string) => s.slice(s.indexOf('// Hadith sources'), s.indexOf('// End of hadith sources')).replace(/^\s+/gm, '');
        expect(rule(page).length).toBeGreaterThan(500);
        expect(rule(page)).toBe(rule(readFileSync('src/validator.ts', 'utf8')));
    });
});

describe('a reply that is written in Arabic, on the Quran page', async () => {
    // The page's own engine with the real data. Only the browser around it is a stand-in.
    const source = page.slice(page.indexOf('let verseMap = null'), page.indexOf('const examples = ['));
    const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const results = { innerHTML: '', textContent: '' };
    const node = () => ({ set textContent(s: string) { (this as { innerHTML?: string }).innerHTML = escape(s); }, innerHTML: '', addEventListener() {} });
    const surahs = JSON.parse(readFileSync('data/quran-surahs.min.json', 'utf8'));
    const run = new Function(
        'document', 'fetch', 'window', 'localStorage',
        `${source}; return { loadData, checkAnswer, unchecked: (t) => findProse(t).unchecked, display: (s, a) => { const v = versesData.find((x) => x.surah === s && x.ayah === a); return v.displayText || v.text; }, show: (t) => { $('#input').value = t; validate(); } };`
    )(
        { createElement: node, querySelector: (q: string) => (q === '#input' ? input : node()), getElementById: (id: string) => (id === 'results' ? results : id === 'input' ? input : node()) },
        (file: string) => Promise.resolve({ json: () => (file.includes('surahs') ? surahs : structuredClone(versesData)) }),
        { location: 'https://azri.work/mizan-checker/', history: { replaceState() {} } },
        { getItem: () => null, setItem() {} }
    ) as { loadData(): Promise<void>; checkAnswer(t: string): any[]; unchecked(t: string): string[]; display(s: number, a: number): string; show(t: string): void };
    const html = async (text: string) => {
        input.value = text;
        run.show(text);
        await new Promise((r) => setTimeout(r));
        return results.innerHTML;
    };
    await run.loadData();

    it.each(arabicReplies)('$name', ({ text, quotes, unchecked }) => {
        const got = run.checkAnswer(text);
        const clean = (s: string) => s.replace(/[^\u0621-\u064A\s]/g, ' ').replace(/\s+/g, ' ').trim();
        expect(got.map((q) => ({ text: clean(q.quote), valid: q.check.valid, cited: q.cited ?? null, check: q.referenceCheck }))).toEqual(quotes.map((q) => ({ ...q, text: clean(q.text) })));
        expect(run.unchecked(text)).toEqual(unchecked);
    });
    it('shows the sentences that were not checked', async () => {
        const page = await html('قال الله تعالى: "إن مع العسر يسرا" (94:6) وهذا يعني أن الفرج قريب.');
        expect(page).toContain('The quote checks out');
        expect(page).toContain('وهذا يعني أن الفرج قريب');
        expect(page).toContain('Not checked');
        expect(page).not.toContain('Not in the Quran');
    });
    it('a changed verse in an Arabic reply is not green', async () => {
        const page = await html('قال الله تعالى: "إن مع الصبر يسرا" (94:6) وهذا يعني أن الفرج قريب.');
        expect(page).toContain('1 of 1 quote has a problem');
        expect(page).toContain('Not in the Quran');
    });
    it('a reply with everything checked has no such part', async () => {
        expect(await html('Allah berfirman: "إن مع العسر يسرا" (94:6). Setiap kesulitan ada kemudahan.')).not.toContain('Not checked');
    });
    it.each([[95, 1], [97, 1], [112, 1]])('%i:%i has no Basmala', (s, a) => {
        const text = versesData.find((v) => v.surah === s && v.ayah === a)!.text;
        expect(run.display(s, a)).toBe(text.split(' ').slice(4).join(' '));
    });
});
