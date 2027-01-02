import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import versesData from '../data/quran-verses.min.json';
import hadithRefs from '../test-data/hadith-references.json';
import arabicReplies from '../test-data/arabic-replies.json';
import realVerses from '../test-data/real-verses.json';
import surahNames from '../test-data/surah-names.json';
import changedVerses from '../test-data/changed-verses.json';
import changedWords from '../test-data/changed-words.json';
import { QuranValidator } from './validator';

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

// The page's own engine with the real data. Only the browser around it is a stand-in.
const source = page.slice(page.indexOf('let verseMap = null'), page.indexOf('const examples = ['));
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const results = { innerHTML: '', textContent: '' };
const node = () => ({ set textContent(s: string) { (this as { innerHTML?: string }).innerHTML = escape(s); }, innerHTML: '', addEventListener() {} });
const surahs = JSON.parse(readFileSync('data/quran-surahs.min.json', 'utf8'));
const run = new Function(
    'document', 'fetch', 'window', 'localStorage',
    `${source}; return { loadData, findReferences, checkAnswer, renderAnswer, unchecked: (t) => proseIn(t).unchecked, display: (s, a) => { const v = versesData.find((x) => x.surah === s && x.ayah === a); return v.displayText || v.text; }, show: (t) => { $('#input').value = t; validate(); } };`
)(
    { createElement: node, querySelector: (q: string) => (q === '#input' ? input : node()), getElementById: (id: string) => (id === 'results' ? results : id === 'input' ? input : node()) },
    (file: string) => Promise.resolve({ json: () => (file.includes('surahs') ? surahs : structuredClone(versesData)) }),
    { location: 'https://azri.work/mizan-checker/', history: { replaceState() {} } },
    { getItem: () => null, setItem() {} }
) as {
    loadData(): Promise<void>; findReferences(t: string): { raw: string; hadith: boolean }[]; renderAnswer(q: any[], unchecked?: string[]): string; checkAnswer(t: string): any[]; unchecked(t: string): string[]; display(s: number, a: number): string; show(t: string): void;
};
await run.loadData();

describe('a hadith number on the Quran page', () => {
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
        expect(html).not.toContain('with the surah and verse number next to it');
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

describe('a reply that is written in Arabic, on the Quran page', () => {
    const html = async (text: string) => {
        input.value = text;
        run.show(text);
        await new Promise((r) => setTimeout(r));
        return results.innerHTML;
    };

    it.each(arabicReplies)('$name', ({ text, quotes, unchecked }) => {
        const got = run.checkAnswer(text);
        const clean = (s: string) => s.replace(/\u06CC/g, '\u064A').replace(/[^\u0621-\u064A\s]/g, ' ').replace(/\s+/g, ' ').trim();
        expect(got.map((q) => ({ text: clean(q.quote), valid: q.check.valid, cited: q.cited ?? null, check: q.referenceCheck }))).toEqual(quotes.map((q) => ({ ...q, text: clean(q.text) })));
        expect(run.unchecked(text)).toEqual(unchecked);
    });
    // The package has its own tests for these texts, so here the page only has to give the same answer.
    const validator = new QuranValidator();
    const texts = [...realVerses, ...surahNames.one, ...surahNames.more, ...surahNames.verse, ...changedVerses.changed, ...changedVerses.right].map((c) => c.text);
    it.each(texts)('gives the same answer as the package: %s', (text) => {
        const same = validator.validateAnswer(text);
        const clean = (s: string) => s.replace(/\u06CC/g, '\u064A').replace(/[^\u0621-\u064A\s]/g, ' ').replace(/\s+/g, ' ').trim();
        expect(run.checkAnswer(text).map((q) => [clean(q.quote), q.check.valid, q.check.valid ? q.check.refs[0] : null, q.cited ?? null, q.referenceCheck])).toEqual(
            same.quotes.map((q) => [clean(q.text), q.validation.isValid, q.validation.isValid ? q.validation.reference : null, q.citedReference ?? null, q.referenceCheck])
        );
        expect(run.unchecked(text)).toEqual(same.unchecked);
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

describe('what the Quran page says about a quote', () => {
    const answer = (text: string) => run.renderAnswer(run.checkAnswer(text), run.unchecked(text));
    const show = async (text: string) => {
        run.show(text);
        await new Promise((r) => setTimeout(r));
        return results.innerHTML;
    };
    const full = (ref: string) => run.display(...(ref.split(':').map(Number) as [number, number]));

    // A part of a verse can say the opposite of the whole verse, so it is never green, and the whole verse is shown.
    it.each([
        ['"إن الله ثالث ثلاثة" (5:73)', '5:73'],
        ['"لا تقربوا الصلاة" (4:43)', '4:43'],
        ['"إن الله فقير ونحن أغنياء" (3:181)', '3:181'],
        ['قال تعالى: ﴿فويل للمصلين الذين﴾ (107:4-5)', '107:4-5'],
    ])('a part of a verse: %s', (text, ref) => {
        const html = answer(text);
        expect(html).toContain(`Part of ${ref}`);
        expect(html).toContain('Part of a verse');
        expect(html).not.toContain('badge ok');
        expect(html).not.toContain('checks out');
        for (const a of ref.split(':')[1].split('-')) expect(html).toContain(full(`${ref.split(':')[0]}:${a}`));
    });
    it('a part of a verse next to a whole verse', () => {
        const html = answer('"إن مع العسر يسرا" (94:6) "لا يكلف الله نفسا إلا وسعها" (2:286)');
        expect(html).toContain('1 of 2 quotes is only part of a verse');
        expect(html).toContain(full('2:286'));
        expect(html).not.toContain(full('94:5'));
    });
    it('shows the verse that the answer cites when the words are in more verses', () => {
        const html = answer('"إن الله مع الصابرين" (8:46)');
        expect(html).toContain('Part of 8:46');
        expect(html).toContain(full('8:46'));
        expect(html).not.toContain(full('2:153'));
    });
    it('says that the words are in more verses when there is no number', () => {
        const html = answer('قال الله: "إن الله مع الصابرين". وهذا يعني أن الفرج قريب');
        expect(html).toMatch(/These words are in \d verses/);
        expect(html).toContain(full('2:153'));
    });
    it('a part of a verse with the wrong number is still a problem', () => {
        const html = answer('"إن الله ثالث ثلاثة" (5:72)');
        expect(html).toContain('Real verse, wrong reference');
        expect(html).toContain('1 of 1 quote has a problem');
        expect(html).toContain('only a part of');
    });
    it('a whole verse is green', () => {
        expect(answer('"إن مع العسر يسرا" (94:6)')).toContain('badge ok');
        expect(answer('"قل هو الله أحد الله الصمد" (112:1-2)')).toContain('badge ok');
        expect(answer('"بسم الله الرحمن الرحيم قل هو الله أحد" (112:1)')).toContain('badge ok');
    });
    it('says when no number was found next to a quote', () => {
        const text = 'No surah and verse number was found next to this quote';
        expect(answer('"إن مع العسر يسرا" (94:6) and also "قل هو الله أحد"')).toContain(text);
        expect(answer('"إن مع العسر يسرا" (94:6)')).not.toContain(text);
        expect(answer('"إن مع العسر يسرا" (Bukhari 65:4)')).not.toContain(text);
    });
    it('says that vowel marks are not compared', async () => {
        expect(answer('"إن مع العسر يسرا" (94:6)')).toContain('Vowel marks are not compared');
        expect(await show('إِنَّ مَعَ العُسرِ يُسرَا')).toContain('vowel marks');
    });
    it('one text over the end of a verse: says which verses are not complete', async () => {
        const html = await show('فويل للمصلين الذين هم عن صلاتهم');
        expect(html).toContain('Part of a passage');
        expect(html).not.toContain('badge ok');
        expect(html).toContain('2 consecutive verses');
        expect(html).toMatch(/107:5<\/div>\s*<div class="mv-part">a part<\/div>/);
        expect(html).not.toMatch(/107:4<\/div>\s*<div class="mv-part">/);
    });
    it.each(changedWords)('is red and names the changed word: $name', async ({ text, unmatched, missing }) => {
        const html = await show(text);
        const words = [...html.matchAll(/<div class="w">([^<]*)<\/div><div class="tag danger">([^<]*)/g)].map((m) => [m[1], m[2]]);
        expect(html).toContain('<span class="badge danger"><span class="dot"></span>Not the same as the Quran</span>');
        expect(words).toEqual([...unmatched.map((w) => [w, 'No match']), ...missing.map((w) => [w, 'Left out'])]);
        const quote = await show(`Allah says: "${text}" (1:1)`);
        expect(quote).toContain('Not in the Quran');
        for (const w of [...unmatched, ...missing]) expect(quote).toMatch(new RegExp(`(?:at this place|Left out): <span[^>]*>[^<]*${w}`));
    });
    it('does not count the Basmala as one of the verses', async () => {
        const html = await show('بسم الله الرحمن الرحيم قل هو الله أحد الله الصمد');
        expect(html).toContain('2 consecutive verses');
        expect(html).toContain('badge ok');
        expect(html).toContain('The Basmala before');
    });
    it('does not put the words of the Basmala next to the words of the verse', async () => {
        const html = await show('بسم الله الرحمن الرحيم قل هو الله أحد');
        expect(html).toContain('Authentic');
        expect(html).not.toContain('Spelling correction');
    });
    it('lists only the words with another spelling', async () => {
        const html = await show('ذلك الكتاب لا ريب فيه هدى للمتقين');
        expect(html.match(/corr-row/g)!.length).toBeLessThan(7);
        expect(html).toContain('<div class="txt">الكتاب</div>');
        expect(html).not.toContain('<div class="txt">ريب</div>');
    });
});
