import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { describe, it, expect } from 'vitest';
import { MESSAGE_TEXT, NOTE_TEXT, WORDING_TEXT } from './check';
import { PAGE_TEXT, type PageView } from './view';

const read = (f: string) => readFileSync(f, 'utf8');
const json = (f: string) => JSON.parse(read(f));
const page = read('docs/hadith.html');
const index = read('docs/index.html');
const manifest = json('docs/hadith-data/v1/manifest.json');
const audit = json('hadith-data/audit.json');
const sources: Record<string, { name: string; url: string; version: string | { ar: string; en: string }; shipped: boolean }> = json('hadith-data/sources.json');
const n = (x: number) => x.toLocaleString('en');
const plain = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
const FILES = ['docs/hadith.html', 'docs/about.html', 'docs/methodology.html', 'README.md'];

describe('the Hadith page', () => {
    it('has the limits text, with the count of the data', () => {
        expect(plain(page)).toContain(
            `Mizan compares your text with ${n(manifest.total)} hadiths from seven collections and shows grades given by others. It does not hold every hadith. For religious decisions, ask a scholar.`
        );
        expect(plain(page)).toContain('Vowel marks and some spelling differences are not compared.');
    });
    it('says that it is new and not reviewed, under the box and near the results', () => {
        const notice = 'The texts and grades were compared between data sources by computer. A hadith specialist has not reviewed them yet. If you see a mistake, please';
        expect(page.split(notice)).toHaveLength(3);
        expect(page.indexOf(notice)).toBeLessThan(page.indexOf('id="results"'));
    });
    it('says that nothing was checked when the data does not load', () => {
        expect(page).toContain('We could not load the hadith collections, so nothing was checked. Check your connection and try again.');
        expect(page).toContain("'Try again'");
    });
    it('keeps the pasted text out of addresses and referrers', () => {
        expect(page).not.toMatch(/\?q=|searchParams/);
        expect(page).toContain("'#q='");
        expect(page).toContain("addEventListener('hashchange'");
        expect(page).toContain('<meta name="referrer" content="no-referrer">');
    });
    it('never calls a hadith fake, and says false only in "does not prove"', () => {
        const words = plain(page) + JSON.stringify([WORDING_TEXT, NOTE_TEXT, MESSAGE_TEXT, PAGE_TEXT]) + PAGE_TEXT.limit(2, 1);
        expect(page).not.toMatch(/fake|fabricated/i);
        expect(words.replace('does not prove it is false', '')).not.toMatch(/fake|false|fabricated/i);
    });
    it('has nothing that shows the English grade of HadeethEnc', () => expect(page).not.toMatch(/en\.grade/));
});

describe('the Quran page', () => {
    it('has the same engine as before the Hadith module, byte for byte', () => {
        const cut = (a: string, b: string) => index.slice(index.indexOf(a), index.indexOf(b, index.indexOf(a)));
        const engine =
            cut('let verseMap = null', 'function renderSingle(') + cut('// ---- AI answers', 'function renderAnswer(') + cut('function analyzeFabrication(', 'function clearAll()');
        expect(createHash('sha256').update(engine).digest('hex')).toBe('198bab3e956256ddca9261672f259b8d8068958f7904b44a6f892d3ced30cdb4');
    });
    it('has the switch and one line to the Hadith module', () => {
        expect(index).toContain('<a href="hadith.html">Hadith</a>');
        expect(index).toContain('Is this a hadith? <a href="hadith.html#q=');
        expect(page).toContain('<a href="index.html">Quran</a>');
    });
});

describe('the words around it', () => {
    it.each(FILES)('%s names each shipped source with its version', (f) => {
        for (const s of Object.values(sources).filter((x) => x.shipped)) {
            expect(read(f)).toContain(s.name);
            expect(read(f)).toContain(s.url);
            // The version of hadith-api is a commit. It is on the pages that explain the data.
            const versions = typeof s.version !== 'string' ? [s.version.ar, s.version.en] : f === 'docs/hadith.html' ? [] : [s.version.slice(0, 7)];
            for (const v of versions) expect(read(f)).toContain(v);
        }
    });
    it.each(FILES)('%s says that no hadith specialist has reviewed it', (f) => expect(plain(read(f))).toMatch(/hadith specialist has not reviewed/));
    it.each([...FILES, 'docs/index.html', 'docs/sw.js'])('%s has no em dash', (f) => expect(read(f)).not.toContain('\u2014'));
    it.each(FILES)('%s has nothing left to fill in', (f) => expect(read(f)).not.toContain('TODO'));

    it('methodology has the numbers of the audit', () => {
        const html = read('docs/methodology.html');
        const text = plain(html);
        const all = Object.values<any>(audit.collections);
        for (const x of all) expect(html).toContain(`<td class="n">${n(x.shipped)}</td>`);
        let confirmed = 0;
        let level = 0;
        for (const [book, g] of Object.entries<any>(audit.grades)) {
            confirmed += g.confirmed;
            level += Object.values<number>(g.levelDiffers.soundAgainstGood).reduce((a, b) => a + b, 0) + g.levelDiffers.weakAgainstFabricated.length;
            const rest = audit.collections[book].shipped - g.confirmed - g.conflict;
            expect(html, book).toContain(`<td class="n">${n(g.confirmed)}</td><td class="n">${g.conflict}</td><td class="n">${rest}</td>`);
        }
        expect(text).toContain(n(confirmed));
        expect(read('README.md')).toContain(n(confirmed));
        expect(text).toContain(`For ${n(level)} of the shown grades`);
        expect(text).toContain(`${n(all.reduce((a, x) => a + x.withUnconfirmedWords, 0))} of the ${n(manifest.total)} texts`);
        expect(text).toContain(`${all.reduce((a, x) => a + x.excluded, 0)} entries of the source are left out`);
    });
    it('README says what does not check hadiths', () =>
        expect(read('README.md')).toContain('The npm package, the REST API and the Chrome extension do not check hadiths.'));
});

describe('the built worker', () => {
    const built = read('docs/mizan-hadith.js');
    const hash = createHash('sha256').update(built).digest('hex').slice(0, 12);

    it('is the one that the page and the service worker name', () => {
        expect(page).toContain(`mizan-hadith.js?v=${hash}`);
        expect(read('docs/sw.js')).toContain(`'mizan-hadith.js?v=${hash}'`);
    });
    it('does not carry the Quran data a second time', () => expect(built.length).toBeLessThan(200_000));
    it('the service worker keeps the hadith cache', () => {
        const sw = read('docs/sw.js');
        expect(sw).toContain("const HADITH_CACHE = 'mizan-hadith-v1'");
        expect(sw).toContain('k !== HADITH_CACHE');
    });

    const examples = [...page.matchAll(/\{ text: '([^']+)', note: '([^']+)' \}/g)].map((m) => ({ text: m[1], note: m[2] }));
    const site = 'https://example.test/mizan-checker/';

    /** Runs docs/mizan-hadith.js as a browser would, with docs/ as the site. */
    function run() {
        const sent: any[] = [];
        let wake = () => {};
        const self: any = createContext({
            console,
            URL,
            TextDecoder,
            Response,
            crypto: webcrypto,
            WorkerGlobalScope: { [Symbol.hasInstance]: () => true },
            location: { href: `${site}mizan-hadith.js?v=${hash}` },
            postMessage: (m: unknown) => (sent.push(m), wake()),
            fetch: async (url: string) => new Response(readFileSync('docs/' + url.slice(site.length).split('?')[0])),
        });
        self.self = self;
        runInContext(built, self);
        return async (m: object, type: string): Promise<any> => {
            const from = sent.length;
            self.onmessage({ data: m });
            for (;;) {
                const hit = sent.slice(from).find((x) => x.type === type);
                if (hit) return hit;
                await new Promise<void>((r) => (wake = r));
            }
        };
    }

    it('gives what each example on the page says, and details without the English grade', async () => {
        const ask = run();
        const seen: PageView['results'] = [];
        for (const { text } of examples) seen.push(...((await ask({ type: 'check', id: 1, text }, 'result')) as PageView).results);
        expect(seen.map((r) => [r.wording, r.grade?.colour])).toEqual([['same', 'green'], ['differs', 'green'], ['same', 'amber'], ['verse', undefined]]);
        const [sound, altered, weak] = seen;
        const flat = (r: PageView['results'][0]) => r.hadith!.text!.map((s) => s.t).join('').normalize();
        // Taken from the data, letter for letter. normalize(): two marks on one letter can be stored in either order.
        expect(flat(sound)).toContain(examples[0].text.normalize());
        expect(flat(weak)).toContain(examples[2].text.normalize());
        expect(examples[1].note).toContain('changed one word on purpose');
        expect(altered.differences).toHaveLength(1);

        const { details } = await ask({ type: 'details', id: sound.hadith!.n }, 'details');
        expect(details.en.hadeeth).toContain('intention');
        expect(details.en.grade).toBeUndefined();
        expect((await ask({ type: 'details', id: '4197' }, 'details')).details.movedTo).toMatch(/\/hadith\/6399$/);
    }, 60_000);
});
