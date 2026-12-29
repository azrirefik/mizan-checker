import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import type { Collection, Hadith } from './types';
import { words } from './words';

const DATA = 'docs/hadith-data/v1';
const CACHE = '.cache/hadith';
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const count = (list: string[]) => {
    const out: Record<string, number> = {};
    for (const k of list) out[k] = (out[k] ?? 0) + 1;
    return out;
};

const COLLECTIONS: Collection[] = ['hadeethenc', 'bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'];
const FOUR: Collection[] = ['abudawud', 'tirmidhi', 'nasai', 'ibnmajah'];
const data = Object.fromEntries(COLLECTIONS.map((c) => [c, json(`${DATA}/${c}.json`)])) as Record<Collection, Hadith[]>;
const all = COLLECTIONS.flatMap((c) => data[c]);
const four = FOUR.flatMap((c) => data[c]);
const manifest = json(`${DATA}/manifest.json`);
const audit = json('hadith-data/audit.json');
const gradeMap: Record<string, string> = json('hadith-data/grade-map.json');
const excluded: { collection: string; id: number; reason: string }[] = json('hadith-data/excluded.json');
const sources = json('hadith-data/sources.json');
const details = Object.assign({}, ...readdirSync(DATA).filter((f) => f.startsWith('details-')).map((f) => json(`${DATA}/${f}`)));

describe('grades', () => {
    it('shows a four-books grade only when confirmed', () => {
        for (const h of four) {
            expect(['confirmed', 'unconfirmed', 'none']).toContain(h.gradeState);
            if (h.gradeState === 'confirmed') expect(h.grades).toHaveLength(1);
            else expect(h.grades).toEqual([]);
        }
    });

    it('shows only the audited scholar for each book', () => {
        for (const h of four) for (const g of h.grades) expect(g.by).toBe(h.c === 'abudawud' ? 'Al-Albani' : 'Zubair Ali Zai');
    });

    it('holds back a grade that the check set limits, or that only our source calls fabricated', () => {
        const state = (n: string) => data.abudawud.find((h) => h.n === n)!;
        const { checkSetLimitsTheGrade: limited, onlyOurSourceSaysFabricated: fabricated } = audit.grades.abudawud.heldBack;
        expect(limited).toEqual(['2378', '2950', '3047', '3065', '4432', '4887']);
        expect(fabricated).toEqual(['2489']);
        for (const n of [...limited, ...fabricated]) {
            expect(state(n).gradeState, n).toBe('unconfirmed');
            expect(state(n).grades, n).toEqual([]);
            expect(state(n).levelDiffers, n).toBeUndefined();
        }
        for (const c of FOUR) {
            const { heldBack } = audit.grades[c];
            for (const [reason, list] of Object.entries<string[]>(heldBack)) {
                expect(audit.grades[c][reason] ?? 0, `${c} ${reason}`).toBe(list.length);
                for (const n of list) expect(data[c].find((h) => h.n === n)?.gradeState).toBe('unconfirmed');
            }
        }
    });

    it('flags each confirmed grade whose level differs, and no other', () => {
        for (const h of all) {
            expect([undefined, true]).toContain(h.levelDiffers);
            if (h.levelDiffers) expect(h.gradeState, `${h.c} ${h.n}`).toBe('confirmed');
        }
        for (const c of FOUR) {
            const { soundAgainstGood, weakAgainstFabricated } = audit.grades[c].levelDiffers;
            const total = Object.values<number>(soundAgainstGood).reduce((a, b) => a + b, 0) + weakAgainstFabricated.length;
            expect(data[c].filter((h) => h.levelDiffers).length, c).toBe(total);
            for (const n of weakAgainstFabricated) {
                const h = data[c].find((x) => x.n === n)!;
                expect([h.levelDiffers, h.grades[0].cls], `${c} ${n}`).toEqual([true, 'weak']);
            }
        }
        expect(data.nasai.find((h) => h.n === '5439')?.levelDiffers).toBe(true);
    });

    it('flags a shown grade that another scholar in the same source disputes', () => {
        const get = (c: Collection, n: string) => data[c].find((h) => h.n === n)!;
        // Zubair Ali Zai: not weak. Al-Albani, Al Arnaut and Abd al-Baqi: weak.
        expect(get('ibnmajah', '2018').othersDiffer).toBe('weak');
        // Every scholar in the entry says it is not weak.
        expect(get('ibnmajah', '1067').gradeState).toBe('confirmed');
        expect(get('ibnmajah', '1067')).not.toHaveProperty('othersDiffer');
        for (const h of all) {
            if (h.othersDiffer === undefined) continue;
            expect(h.gradeState, `${h.c} ${h.n}`).toBe('confirmed');
            if (h.grades[0].cls === 'weak' || h.grades[0].cls === 'fabricated') expect(h.othersDiffer).toBe('not weak');
            if (h.grades[0].cls === 'sound' || h.grades[0].cls === 'good') expect(h.othersDiffer).toBe('weak');
        }
        for (const c of FOUR)
            expect(count(data[c].flatMap((h) => h.othersDiffer ?? [])), c).toEqual(audit.grades[c].othersDiffer.all);
    });

    it('gives Bukhari and Muslim a collection status and no grade', () => {
        for (const h of [...data.bukhari, ...data.muslim]) expect(h.grades).toEqual([]);
        expect(new Set(data.bukhari.map((h) => h.gradeState))).toEqual(new Set(['collection']));
        expect(new Set(data.muslim.map((h) => h.gradeState))).toEqual(new Set(['collection', 'intro']));
    });

    // The introduction is hadiths 1 to 92 in the source. Only 3 of them have text.
    // The other 145 entries with book 0 have the reference 0:0. That is a gap in
    // the source's index: they are in the main book, such as Muslim 1247.
    it('marks the introduction of Muslim, and nothing else, as the introduction', () => {
        expect(data.muslim.filter((h) => h.gradeState === 'intro').map((h) => h.n)).toEqual(['2', '3', '6']);
        for (const n of ['546b', '928a', '1247', '1280', '2273', '2827'])
            expect(data.muslim.find((h) => h.n === n)?.gradeState, n).toBe('collection');
    });

    it('gives every HadeethEnc hadith its own grade and source line', () => {
        for (const h of data.hadeethenc) {
            expect(h.gradeState).toBe('source');
            expect(h.grades).toHaveLength(1);
            expect(h.grades[0].by).toBe('HadeethEnc');
            expect(h.attribution?.trim()).toBeTruthy();
        }
    });

    it('maps every grade text by hand', () => {
        for (const h of all) for (const g of h.grades) expect(g.cls, g.text).toBe(gradeMap[g.text]);
        for (const cls of Object.values(gradeMap)) expect(['sound', 'good', 'weak', 'fabricated', 'partial', 'other']).toContain(cls);
    });

    it.each([
        ['صحيح', 'sound'], ['حسن', 'good'], ['ضعيف', 'weak'], ['إسناده حسن', 'partial'],
        ['صحيح، دون الجملة الأخيرة (فإن الزانية...)', 'partial'],
        ['حديث أبي ذر ضعيف، وحديث معيقيب صحيح', 'partial'],
        ['صحيح بشواهده', 'sound'], ['صحيح لغيره', 'sound'], ['صحيح بمجموع طرقه', 'sound'], ['حسن لغيره', 'good'],
        ['صحيح موقوفاً على علي -رضي الله عنه', 'partial'], ['نقل الألباني تصحيحه عن ابن تيمية ولم يتعقبه', 'partial'],
        ['Sahih', 'sound'], ['Hasan', 'good'],
        ['Daif', 'weak'], ['Shadh', 'weak'], ['Munkar', 'weak'], ['Mawdu', 'fabricated'],
        ['Isnaad Sahih', 'partial'], ['Sahih Muquf', 'partial'],
    ])('%s is %s', (text, cls) => expect(gradeMap[text]).toBe(cls));

    it('never calls a grade sound or good when its words limit it or say weak', () => {
        const limits = /isnaad|maqtu|mu?a?quf|mursal|daif|munkar|shadh|mawdu|إسناد|سنده|موقوف|دون|إلا|لكن|ضعيف|قال/i;
        for (const [text, cls] of Object.entries(gradeMap)) if (limits.test(text)) expect(['sound', 'good'], text).not.toContain(cls);
        for (const [text, cls] of Object.entries(gradeMap)) if (cls === 'weak' || cls === 'fabricated') expect(text).toMatch(/daif|munkar|shadh|mawdu|ضعيف/i);
    });
});

describe('text and numbers', () => {
    it('keeps source text byte for byte', () => {
        for (const c of COLLECTIONS) expect(sha256(data[c].map((h) => h.text).join('\n')), c).toBe(audit.collections[c].textSha256);
    });

    it('has no empty or broken text', () => {
        for (const h of all) {
            expect(h.text.trim()).toBeTruthy();
            expect(h.text).not.toContain('\uFFFD');
        }
    });

    it('has one entry for each number', () => {
        for (const c of COLLECTIONS) {
            expect(data[c].every((h) => h.c === c && h.n)).toBe(true);
            expect(Object.entries(count(data[c].map((h) => h.n))).filter(([, n]) => n > 1), c).toEqual([]);
        }
    });

    it('lists a reason for every entry it leaves out', () => {
        for (const e of excluded) expect(e.reason.length, `${e.collection} ${e.id}`).toBeGreaterThan(20);
        const left = count(excluded.map((e) => e.collection));
        for (const c of COLLECTIONS) {
            const a = audit.collections[c];
            expect(a.entries - a.empty - (left[c] ?? 0), c).toBe(data[c].length);
        }
    });

    it('keeps unconfirmed ranges inside the words of the text, in order', () => {
        for (const h of all) {
            const total = h.unconfirmed.length ? words(h.text).length : 0;
            let last = -1;
            for (const [start, end] of h.unconfirmed) {
                expect(start).toBeGreaterThan(last);
                expect(end).toBeGreaterThan(start);
                expect(end).toBeLessThanOrEqual(total);
                last = end;
            }
        }
    });
});

describe('details', () => {
    it('has details for each HadeethEnc hadith, in the file the manifest rule gives', () => {
        expect(Object.keys(details)).toHaveLength(data.hadeethenc.length);
        for (const i of [0, 99, 100, 1234, data.hadeethenc.length - 1]) {
            const file = json(`${DATA}/details-${Math.floor(i / manifest.detailsPerFile)}.json`);
            expect(file[data.hadeethenc[i].n]).toBeTruthy();
        }
        for (const [id, d] of Object.entries<any>(details)) {
            expect(d.titleAr).toBeTruthy();
            expect(d.url).toMatch(new RegExp(`^https://hadeethenc\\.com/(en|ar)/browse/hadith/${id}$`));
        }
        expect(Object.values<any>(details).filter((d) => d.en)).toHaveLength(audit.hadeethenc.english);
    });

    // HadeethEnc calls 65065 weak in Arabic and "Authentic hadith" in English.
    it('marks each English grade that leaves out what the Arabic grade says', () => {
        const marked = Object.keys(details).filter((id) => details[id].enGradeDiffers);
        expect(marked.sort()).toEqual([...audit.hadeethenc.englishGradeDiffers].sort());
        for (const h of data.hadeethenc) {
            const en = details[h.n].en?.grade ?? '';
            if (h.grades[0].cls === 'weak' && /authentic|good|hasan|sahih/i.test(en)) expect(marked).toContain(h.n);
            if (h.grades[0].cls === 'partial' && /^(authentic|good) hadith$/i.test(en)) expect(marked).toContain(h.n);
        }
        expect(marked).toContain('65065');
    });

    it('marks each page that now opens another version', () => {
        const { ids } = json('hadith-data/moved.json');
        expect(Object.fromEntries(Object.entries<any>(details).filter(([, d]) => d.movedTo).map(([id, d]) => [id, d.movedTo]))).toEqual(ids);
    });
});

describe('files', () => {
    it('matches the manifest', () => {
        expect(manifest.version).toBe('v1');
        expect(manifest.files.map((f: { name: string }) => f.name).sort()).toEqual(readdirSync(DATA).filter((f) => f !== 'manifest.json').sort());
        for (const f of manifest.files) {
            const body = readFileSync(`${DATA}/${f.name}`);
            expect([f.name, body.length, sha256(body)]).toEqual([f.name, f.bytes, f.sha256]);
        }
    });

    it('has the counts of audit.json', () => {
        expect(manifest.total).toBe(all.length);
        for (const c of COLLECTIONS) {
            expect(manifest.counts[c]).toBe(data[c].length);
            expect(audit.collections[c].shipped).toBe(data[c].length);
            expect(count(data[c].map((h) => h.gradeState)), c).toEqual(audit.collections[c].gradeStates);
            expect(data[c].filter((h) => h.unconfirmed.length).length, c).toBe(audit.collections[c].withUnconfirmedWords);
        }
    });

    it('gaps.json has every book, only plain words, and no run that ours has', () => {
        const gaps = json('docs/hadith-data/v1/gaps.json');
        expect(Object.keys(gaps)).toEqual(COLLECTIONS.slice(1));
        for (const c of COLLECTIONS.slice(1)) {
            expect(gaps[c].length, c).toBeGreaterThan(50_000);
            expect(/[^\u0621-\u064A \n]/.exec(gaps[c])?.[0], c).toBeUndefined();
            const ours = ` ${data[c].map((h) => words(h.text).map((x) => x.w).join(' ')).join(' | ')} `;
            for (const part of gaps[c].split('\n').filter((_: string, i: number) => i % 200 === 0)) expect(ours.includes(` ${part} `), `${c}: ${part}`).toBe(false);
        }
    });

    it('credits only shipped sources, with a version', () => {
        const shipped = Object.keys(sources).filter((id) => sources[id].shipped);
        expect(shipped).toEqual(['hadeethenc', 'hadith-api', 'islamiceval']);
        expect(manifest.credits.map((c: { id: string }) => c.id)).toEqual(shipped);
        for (const c of manifest.credits) expect(c.version).toEqual(sources[c.id].version);
    });
});

// Needs the downloads: npm run hadith:fetch. The number rule is written again
// here on purpose, so a mistake in the build script cannot hide.
describe.skipIf(!existsSync(`${CACHE}/hadith-api/info.json`))('against the raw files', () => {
    const random = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const letters = 'abcdefghijklmnopqrstuvwxyz';

    it('has the text and grade of 25 hadiths from each collection, found by number', () => {
        const next = random(20261223);
        for (const c of COLLECTIONS.slice(1)) {
            const raw = readFileSync(`${CACHE}/hadith-api/${c}.json`, 'utf8').replace(/"arabicnumber":([\d.]+)/g, '"arabicnumber":"$1"');
            const left = new Set(excluded.filter((e) => e.collection === c).map((e) => e.id));
            const list = JSON.parse(raw).hadiths.filter((h: any) => h.text.trim() && h.arabicnumber && !left.has(h.hadithnumber));
            const byNumber = new Map(data[c].map((h) => [h.n, h]));
            for (let i = 0; i < 25; i++) {
                const h = list[Math.floor(next() * list.length)];
                const [whole, part] = h.arabicnumber.split('.');
                const n = part ? whole + letters[Number(part) - 1] : whole;
                const built = byNumber.get(n);
                expect(built?.text, `${c} ${n}`).toBe(h.text);
                if (built!.gradeState !== 'confirmed') continue;
                const own = h.grades.filter((g: any) => g.name === built!.grades[0].by);
                expect(built!.grades.map((g) => g.text)).toEqual(own.map((g: any) => g.grade));
            }
        }
        const raw = json(`${CACHE}/hadeethenc/ar.json`);
        const byId = new Map(data.hadeethenc.map((h) => [h.n, h]));
        for (let i = 0; i < 25; i++) {
            const h = raw[Math.floor(next() * raw.length)];
            const built = byId.get(h.id)!;
            expect([built.text, built.grades[0].text, built.attribution]).toEqual([h.hadeeth, h.grade, h.attribution]);
        }
    });

    it('flags exactly the hadiths where the raw entry has a grade on the other side', () => {
        const weak = (g: string) => /daif|munkar|shadh|mawdu|batil/i.test(g);
        const notWeak = (g: string) => /sahih|hasan/i.test(g) && !weak(g);
        for (const c of FOUR) {
            const raw = new Map<string, any[]>();
            for (const h of json(`${CACHE}/hadith-api/${c}.json`).hadiths) raw.set(h.text, [...(raw.get(h.text) ?? []), h]);
            for (const h of data[c]) {
                if (h.gradeState !== 'confirmed') continue;
                const others = raw.get(h.text)![0].grades.filter((g: any) => g.name !== h.grades[0].by).map((g: any) => g.grade);
                const want = weak(h.grades[0].text) ? (others.some(notWeak) ? 'not weak' : undefined) : others.some(weak) ? 'weak' : undefined;
                if (h.othersDiffer !== want) expect(h.othersDiffer, `${c} ${h.n}: ${others}`).toBe(want);
            }
        }
    });

    it('keeps the HadeethEnc details unchanged', () => {
        for (const h of json(`${CACHE}/hadeethenc/ar.json`)) {
            const d = details[h.id];
            expect([d.titleAr, d.explanation, d.lessons, d.words, d.reference]).toEqual([h.title, h.explanation, h.hints, h.words_meanings, h.reference]);
        }
        for (const h of json(`${CACHE}/hadeethenc/en.json`)) {
            const { title, hadeeth, grade, attribution, explanation, hints: lessons } = h;
            expect(details[h.id].en).toEqual({ title, hadeeth, grade, attribution, explanation, lessons });
        }
    });
});
