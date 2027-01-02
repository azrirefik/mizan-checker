import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { gzipSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import { MESSAGE_TEXT, NOTE_TEXT, WORDING_TEXT } from './check';
import { HadithIndex } from './index';
import { measure, verseScan, type Counts } from './measure';
import { PAGE_TEXT, type PageView } from './view';

const read = (f: string) => readFileSync(f, 'utf8');
const json = (f: string) => JSON.parse(read(f));
const page = read('docs/hadith.html');
const index = read('docs/index.html');
const manifest = json('docs/hadith-data/v1/manifest.json');
const audit = json('hadith-data/audit.json');
const measured = json('hadith-data/measured.json');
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
    it('says once, under the box, that it is new and not reviewed. The results have the limits and the report link', () => {
        const notice = 'The texts and grades were compared between data sources by computer. A hadith specialist has not reviewed them yet. If you see a mistake, please';
        expect(page.split(notice)).toHaveLength(2);
        expect(page.indexOf(notice)).toBeLessThan(page.indexOf('id="results"'));
        expect(page).toContain("const report = (h) => `If you see a mistake, please ${out(LINKEDIN, 'tell Azri on LinkedIn')} or ${out(issue(h), 'report it on GitHub')}.`");
        expect(page).toContain("${$('limits').innerHTML}<p>${report(");
    });
    it('says that nothing was checked when the data does not load', () => {
        expect(page).toContain('We could not load the hadith collections, so nothing was checked. Check your connection and try again.');
        expect(page).toContain("'Try again'");
    });
    it('keeps the pasted text out of addresses and referrers', () => {
        // An old style ?q= is moved to #q= by the first script, the same one as on the Quran page.
        const first = (html: string) => /<script>[\s\S]*?<\/script>/.exec(html)![0];
        expect(first(page)).toContain("p.delete('q')");
        expect(first(page)).toBe(first(index));
        expect(page.replace(first(page), '')).not.toMatch(/\?q=|searchParams|location\.search/);
        expect(page).toContain("'#q='");
        expect(page).toContain("addEventListener('hashchange'");
        expect(page).toContain('<meta name="referrer" content="no-referrer">');
    });
    it('never calls a hadith fake, and says false only in "does not prove"', () => {
        const words = plain(page) + JSON.stringify([WORDING_TEXT, NOTE_TEXT, MESSAGE_TEXT, PAGE_TEXT]) + PAGE_TEXT.limit(2, 1);
        expect(page).not.toMatch(/fake|fabricated/i);
        expect(words.replace('does not prove it is false', '')).not.toMatch(/fake|false|fabricated/i);
    });
    it('gives the real size of the download', () => {
        // GitHub Pages sends the size of gzip -5: 1,283,573 bytes for quran-verses.min.json, and
        // 7,452,591 for the seven collections. The eighth is gaps.json. Node has another gzip. Its level 4 is within 0.3% of that.
        const files = manifest.files.filter((f: any) => !f.name.startsWith('details'));
        const mb = files.reduce((a: number, f: any) => a + gzipSync(readFileSync(`docs/hadith-data/v1/${f.name}`), { level: 4 }).length, 0) / 1e6;
        const said = Number(/DOWNLOAD = 'about ([\d.]+) MB'/.exec(page)![1]);
        expect(Math.abs(said - mb)).toBeLessThan(0.3);
        expect(read('docs/about.html')).toContain(`about ${said} MB,`);
    });
    it('shows "Source: HadeethEnc.com" with each of its hadiths, as they asked, with no version number', () => {
        const from = page.indexOf('const credit =');
        const credit = runInContext(`${page.slice(from, page.indexOf('const source =', from))}; credit`, createContext({})) as (h: any) => string;
        expect(credit({ c: 'hadeethenc' })).toBe('Source: HadeethEnc.com');
        expect(credit({ c: 'muslim' })).toBe('Text and grades from hadith-api by fawazahmed0');
        // The main hadith, each one under "Also found in", and the copied text.
        expect(page.split('${credit(h)}${source(h)}')).toHaveLength(3);
        expect(page).toContain('${credit(r.hadith)}');
        expect(page).toContain('<h4>English, from HadeethEnc.com</h4>');
    });
    it('shows the line about the named book: amber with a title, small without one, and in the copied text', () => {
        const from = page.indexOf('const esc =');
        const code = page.slice(from, page.indexOf('// The part after #', from)) + /function bookHtml[\s\S]*?\n}\n/.exec(page)![0];
        const draw = runInContext(`${code}; bookHtml`, createContext({})) as (b: any) => string;
        expect(draw(undefined)).toBe('');
        expect(draw({ title: 'Check the book', lines: ['<one>', 'two'] })).toBe('<div class="warning book"><p class="book-title">Check the book</p><p>&lt;one&gt;</p><p>two</p></div>');
        expect(draw({ lines: ['a source: رواه ابن ماجه والدارقطني'] })).toBe('<ul class="notes"><li>a source: <bdi lang="ar" dir="rtl">رواه ابن ماجه والدارقطني</bdi></li></ul>');
        expect(draw({ lines: ['one'] })).toBe('<ul class="notes"><li>one</li></ul>');
        expect(page.split('${bookHtml(r.book)}')).toHaveLength(2);
        expect(page).toContain('...(r.book ? [r.book.title, ...r.book.lines] : []),');
    });
    it('has nothing that shows the English grade of HadeethEnc', () => expect(page).not.toMatch(/en\.grade/));
});

describe('the English, explanation and lessons', () => {
    // The page has its code in one script. These are the parts that draw the details.
    const part = (from: string, to: string) => page.slice(page.indexOf(from), page.indexOf(to, page.indexOf(from)));
    const code = part('const esc =', '// The part after #') + part('const str =', '// ---------- copy, history');
    const draw = runInContext(`${code}; detailsHtml`, createContext({})) as (d: any) => string;
    const all: [string, any][] = manifest.files.filter((f: any) => f.name.startsWith('details')).flatMap((f: any) => Object.entries(json(`docs/hadith-data/v1/${f.name}`)));

    it('are drawn for every HadeethEnc hadith', () => {
        expect(all).toHaveLength(manifest.counts.hadeethenc);
        for (const [id, d] of all) {
            const html = draw(d);
            expect(html, id).toContain('Explanation in Arabic');
            expect(html, id).not.toMatch(/>(null|undefined)<|: (null|undefined)?<\/li>|<li><\/li>/);
            expect(html.includes('English, from HadeethEnc.com'), id).toBe(!!d.en);
        }
    });
    it('are drawn when any field is null, missing or of another kind', () => {
        const d = all.find(([, x]) => x.en?.lessons?.length && x.words.length && x.movedTo)?.[1] ?? all.find(([, x]) => x.en?.lessons?.length && x.words.length)![1];
        const places = (o: any, path: string[] = []): string[][] =>
            o && typeof o === 'object' ? Object.keys(o).flatMap((k) => [[...path, k], ...places(o[k], [...path, k])]) : [];
        expect(places(d).length).toBeGreaterThan(15);
        for (const path of places(d))
            for (const bad of [null, undefined, 5, '', [], {}]) {
                const x = structuredClone(d);
                path.slice(0, -1).reduce((o, k) => o[k], x)[path[path.length - 1]] = bad;
                expect(() => draw(x), `${path.join('.')} = ${JSON.stringify(bad)}`).not.toThrow();
                expect(draw(x)).not.toMatch(/>(null|undefined)</);
            }
    });
    it('say so when something goes wrong, and never load for ever', () => {
        expect(page).toContain('We could not show this part.');
        expect(page).toContain('fillDetails(m.id, safe(() => detailsHtml(m.details)))');
    });
});

describe('a way to report a mistake without a GitHub account', () => {
    it.each(['docs/hadith.html', 'docs/index.html', 'docs/about.html', 'docs/methodology.html'])('%s has both links', (f) => {
        const html = read(f);
        expect(html).toMatch(/mistake, please <a href="https:\/\/www\.linkedin\.com\/in\/azriehsan" target="_blank" rel="noopener noreferrer">tell (?:Azri|me) on LinkedIn<\/a> or <a href="https:\/\/github\.com\/azrirefik\/mizan-checker\/issues\/new[^"]*" target="_blank" rel="noopener noreferrer">report it on GitHub<\/a>\./);
    });
});

describe('a text with no Arabic', () => {
    // People often have only the English or Malay. They need to know what to ask for.
    it('gives a question to copy on the Hadith page', () => {
        const start = page.indexOf('function askHtml(');
        const html = new Function('esc', `${page.slice(start, page.indexOf('\n}', start) + 2)}; return askHtml;`)((s: string) => s.replace(/</g, '&lt;'))(PAGE_TEXT.askForArabic);
        expect(html).toContain(PAGE_TEXT.askForArabic);
        expect(html).toContain('data-do="ask"');
        expect(page).toContain("if (b.dataset.do === 'ask') copy(shown.ask, 'Question copied');");
    });
    it('gives a question to copy on the Quran page', () => {
        const ask = 'Give me the Arabic text of this verse, with the surah and ayah number.';
        expect(index).toContain(`const ASK_FOR_ARABIC = '${ask}';`);
        const start = index.indexOf('function renderNoArabic(');
        const out = { innerHTML: '' };
        new Function('document', 'ASK_FOR_ARABIC', `${index.slice(start, index.indexOf('\n}', start) + 2)}; renderNoArabic();`)({ getElementById: () => out }, ask);
        expect(out.innerHTML).toContain('No Arabic text');
        expect(out.innerHTML).toContain(ask);
        expect(out.innerHTML).toContain('onclick="copyQuestion()"');
        expect(index).toContain("function copyQuestion() { navigator.clipboard.writeText(ASK_FOR_ARABIC).then(() => showToast('Question copied')); }");
    });
});

describe('the picture of a shared link', () => {
    it.each([['docs/hadith.html', 'share-hadith.png', 'https://azri.work/mizan-checker/hadith.html'], ['docs/index.html', 'share-quran.png', 'https://azri.work/mizan-checker/']])('%s has %s', (f, file, url) => {
        const tag = (name: string) => new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)">`).exec(read(f))?.[1];
        expect(tag('og:image')).toBe(`https://azri.work/mizan-checker/${file}`);
        expect(tag('og:url')).toBe(url);
        expect(tag('og:type')).toBe('website');
        expect(tag('og:image:alt')).toBeTruthy();
        expect(tag('twitter:card')).toBe('summary_large_image');
        const png = readFileSync(`docs/${file}`);
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
        expect([tag('og:image:width'), tag('og:image:height')]).toEqual(['1200', '630']);
        // WhatsApp may leave out a large picture.
        expect(png.length).toBeLessThan(300_000);
    });
});

describe('the Quran page', () => {
    // The engine as it was before the Hadith module, plus these rules: "Bukhari 1:1" is not a verse number, a blessing after a name is not a quote,
    // the sentences of an Arabic reply are not verses (test-data/arabic-replies.json), and 95:1 and 97:1 do not have the Basmala in them.
    it('has the engine that was checked, byte for byte', () => {
        const cut = (a: string, b: string) => index.slice(index.indexOf(a), index.indexOf(b, index.indexOf(a)));
        const engine =
            cut('let verseMap = null', 'function renderSingle(') + cut('// ---- AI answers', 'function renderAnswer(') + cut('function analyzeFabrication(', 'function clearAll()');
        expect(createHash('sha256').update(engine).digest('hex')).toBe('4828d19969f1e0418ca849216560248bd5131ea6f3f5d0a1d52a7757306f779d');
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
    it.each(FILES)('%s has nothing left to fill in', (f) => expect(read(f).includes('TODO')).toBe(false));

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
    it('methodology has the grades that other scholars dispute', () => {
        const text = plain(read('docs/methodology.html'));
        const sum = { all: { weak: 0, 'not weak': 0 }, whole: 0 };
        for (const { othersDiffer: o } of Object.values<any>(audit.grades)) {
            sum.all.weak += o.all.weak;
            sum.all['not weak'] += o.all['not weak'];
            sum.whole += o.withoutGradesOfOnlyAPart.weak + o.withoutGradesOfOnlyAPart['not weak'];
        }
        const total = sum.all.weak + sum.all['not weak'];
        expect(text).toContain(`For ${n(total)} of the `);
        expect(read('README.md')).toContain(`For ${n(total)} of these grades`);
        expect(text).toContain(`For ${n(sum.all.weak)} of them, the grade we show is not weak, and another scholar says weak. For ${n(sum.all['not weak'])} it is the opposite.`);
        expect(text).toContain(`For ${n(total - sum.whole)} of the ${n(total)}, one side is about only a part`);
    });
    it('the measured numbers are those of hadith-data/measured.json', () => {
        const rows = { 'Same wording': 'same', 'Wording differs': 'differs', 'Not found': 'not_found', 'Quran verse': 'verse' };
        const pct = (x: any, k: string) => {
            const v = (100 * x[k]) / x.total;
            return ['same', 'differs', 'not_found'].includes(k) ? ` (${v.toFixed(v < 5 ? 1 : 0)}%)` : '';
        };
        const [a, b] = [measured.islamicEval2026, measured.islamicEval2025];
        const html = read('docs/methodology.html');
        const md = read('README.md');
        for (const set of [a, b]) {
            expect(html).toContain(`${n(set.correct.total)} quotes labelled correct</th><th class="n">${n(set.incorrect.total)} quotes labelled incorrect`);
            for (const x of [set.correct, set.incorrect]) expect(x.same + x.differs + x.not_found + x.verse + x.too_short).toBe(x.total);
        }
        for (const [name, k] of Object.entries(rows)) {
            const first = [a.correct, a.incorrect].map((x) => n(x[k]) + pct(x, k));
            const second = [b.correct, b.incorrect].map((x) => n(x[k]));
            for (const pair of [first, second]) expect(html).toContain(`<td>${name}</td><td class="n">${pair[0]}</td><td class="n">${pair[1]}</td>`);
            expect(md).toContain(`| ${name} | ${[...first, ...second].join(' | ')} |`);
        }
        const found = (x: any) => Math.round((100 * (x.same + x.differs)) / x.total);
        for (const t of [plain(html), md]) {
            expect(t).toContain(`${found(b.correct)}% of the correct quotes were found`);
            expect(t).toContain(`${found(a.correct)}%`);
            const { wordsInSource, unclear, clearError } = a.incorrect.readByUs;
            expect(t).toContain(`We read these ${a.incorrect.same} against the source text. In ${wordsInSource} the words`);
            expect(t).toContain(`${unclear} are unclear and ${clearError} is a clear error. No hadith specialist has checked this.`);
            expect(t).toContain(`${n(measured.altered.total)}`);
            expect(t).toMatch(new RegExp(`In ${measured.altered.sameAfterIntroduction} cases,? the change was in the introduction`));
            expect(t).toMatch(new RegExp(`For ${a.correct.samePart} of the ${n(a.correct.same)},? and ${a.incorrect.samePart} of the ${a.incorrect.same}, only a part`));
        }
        expect(measured.altered.same).toBe(0);
        const book = measured.namedBook;
        const { notInOurCopy, otherWords, notAHadith } = book.readByUs;
        expect(notInOurCopy + otherWords + notAHadith).toBe(book.checkTheBook);
        for (const part of [
            `we used ${n(book.answers)} AI answers`,
            `read a book for ${n(book.read)} of the quotes. In ${n(book.sameBooks)} of them (${Math.round((100 * book.sameBooks) / book.read)}%)`,
            `It missed ${book.missed} more`,
            `came up ${book.checkTheBook} times. We looked up each one. In ${notInOurCopy}, we did not find`,
            `In ${otherWords}, the book has the hadith in other words. In ${notAHadith}, the quote was a note`,
        ]) expect(plain(html)).toContain(part);
    });
    // A published number must be what the engine does now. When this fails, update
    // measured.json, methodology.html and README.md.
    it('measured.json is what the engine gives today', () => {
        const all = manifest.files.filter((f: any) => !/^(details|gaps)/.test(f.name)).flatMap((f: any) => json(`docs/hadith-data/v1/${f.name}`));
        const now = measure(json('test-data/hadith-quotes.json').quotes, new HadithIndex(all), verseScan(json('data/quran-verses.min.json')));
        const { readByUs, ...incorrect } = measured.islamicEval2026.incorrect;
        expect(readByUs.wordsInSource + readByUs.unclear + readByUs.clearError).toBe(incorrect.same);
        const flat = ({ total, seen: s }: Counts) => ({
            total, same: s.same + s.same_part, samePart: s.same_part, differs: s.differs, not_found: s.not_found, verse: s.verse, too_short: s.too_short,
        });
        expect({ correct: flat(now.correct), incorrect: flat(now.incorrect) }).toEqual({ correct: measured.islamicEval2026.correct, incorrect });
    }, 300_000);
    it('never says that two scholars or independent sources agree', () => {
        for (const f of FILES) expect(plain(read(f))).not.toMatch(/two scholars|independent sources/i);
        for (const f of ['docs/methodology.html', 'README.md']) expect(plain(read(f))).toMatch(/two separate records of this scholar(&rsquo;|')s grade agree on weak or not weak/);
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

    // The worker runs in a context of its own, where ArrayBuffer is another class. Older
    // Node versions refuse that in digest(), so it gets a copy. The hash itself is real.
    const crypto = { subtle: { digest: (name: string, data: ArrayBuffer) => webcrypto.subtle.digest(name, new Uint8Array(data).slice()) } };

    /** Runs docs/mizan-hadith.js as a browser would, with docs/ as the site. `change` can damage a file. */
    function run(change: (name: string, body: Buffer) => Buffer = (_, body) => body) {
        const sent: any[] = [];
        let wake = () => {};
        const self: any = createContext({
            console,
            URL,
            TextDecoder,
            Response,
            crypto,
            WorkerGlobalScope: { [Symbol.hasInstance]: () => true },
            location: { href: `${site}mizan-hadith.js?v=${hash}` },
            postMessage: (m: unknown) => (sent.push(m), wake()),
            fetch: async (url: string) => {
                const name = url.slice(site.length).split('?')[0];
                return new Response(new Uint8Array(change(name, readFileSync('docs/' + name))));
            },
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
        expect(seen.map((r) => [r.wording, r.grade?.colour])).toEqual([['same', 'green'], ['differs', 'neutral'], ['same', 'amber'], ['verse', undefined]]);
        const [sound, altered, weak] = seen;
        const flat = (r: PageView['results'][0]) => r.hadith!.text!.map((s) => s.t).join('').normalize();
        // Taken from the data, letter for letter. normalize(): two marks on one letter can be stored in either order.
        expect(flat(sound)).toContain(examples[0].text.normalize());
        expect(flat(weak)).toContain(examples[2].text.normalize());
        expect(examples[1].note).toContain('changed one word on purpose');
        expect(altered.differences).toHaveLength(1);

        // The gap list came with the data, so a named book is compared too.
        const named = async (by: string) => ((await ask({ type: 'check', id: ++checks, text: `«${examples[0].text}» ${by}` }, 'result')) as PageView).results[0].book;
        let checks = 1;
        expect((await named('رواه البخاري'))!.lines[0]).toBe('Your text names Sahih al-Bukhari. These words are in it.');
        expect((await named('رواه أحمد'))!.lines[0]).toContain('Mizan does not have it');

        const { details } = await ask({ type: 'details', id: sound.hadith!.n }, 'details');
        expect(details.en.hadeeth).toContain('intention');
        expect(details.en.grade).toBeUndefined();
        expect((await ask({ type: 'details', id: '4197' }, 'details')).details.movedTo).toMatch(/\/hadith\/6399$/);
    }, 300_000);

    it('refuses a file with one changed bit', async () => {
        const ask = run((name, body) => {
            if (name.endsWith('nasai.json')) body[body.length >> 1] ^= 1;
            return body;
        });
        expect(await ask({ type: 'load' }, 'load_failed')).toEqual({ type: 'load_failed' });
    }, 300_000);
});
