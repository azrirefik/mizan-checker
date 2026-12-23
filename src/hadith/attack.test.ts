import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { checkHadith } from './check';
import { HadithIndex } from './index';
import type { Hadith } from './types';
import { words } from './words';

// Runs on the real data. HADITH_DATA can point at another folder.
// Each attack runs 150 times. HADITH_ATTACKS=1000 gives the full run.
const TIMES = Number(process.env.HADITH_ATTACKS ?? 150);
const DIR = process.env.HADITH_DATA ?? 'docs/hadith-data/v1';
const NAMES = ['hadeethenc', 'bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'];
const missing = NAMES.filter((n) => !existsSync(join(DIR, `${n}.json`)));
if (missing.length) console.warn(`SKIPPED: hadith attack tests. No data for ${missing.join(', ')} in ${DIR}. Build the hadith data first.`);

describe.skipIf(missing.length > 0)(`attacks on real hadiths (${DIR})`, () => {
    if (missing.length) return;
    const all: Hadith[] = NAMES.flatMap((n) => JSON.parse(readFileSync(join(DIR, `${n}.json`), 'utf8')));
    const index = new HadithIndex(all);
    const place = new Map(all.map((h, i) => [h, i]));

    // The plain scan: every hadith as one string of words. It shares only words() with the engine.
    const lines = all.map((h) => ` ${words(h.text).map((x) => x.w).join(' ')} `);
    const joined = lines.join('|');
    const scan = (q: string[]) => joined.includes(` ${q.join(' ')} `);
    const scanAll = (q: string[]) => lines.flatMap((l, i) => (l.includes(` ${q.join(' ')} `) ? [i] : []));

    let seed = 20261223;
    const rnd = (n: number) => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return Math.floor((seed / 2 ** 32) * n);
    };
    const NOT = new Set('لا ما لم لن ليس ولا وما ولم ولن وليس فلا فلم فليس غير'.split(' '));
    const NUMBERS = 'واحد اثنين ثلاثه ثلاث اربعه اربع خمسه خمس سته ست سبعه سبع ثمانيه تسعه عشره عشر عشرين ثلاثين اربعين مايه الف'.split(' ');
    const PEOPLE = 'عمر عايشه انس جابر معاذ سفيان شعبه مالك نافع قتاده'.split(' ');
    const LETTERS = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي';

    /** A piece of 8 to 20 words that has a word which passes `want`. `edge` puts that word first. */
    const piece = (want: (w: string) => boolean = () => true, edge = false): { q: string[]; at: number } => {
        for (;;) {
            const t = lines[rnd(lines.length)].trim().split(' ');
            const at = t.map((w, i) => (want(w) ? i : -1)).filter((i) => i >= 0);
            const n = 8 + rnd(13);
            if (!at.length || t.length < n + 1) continue;
            const hit = at[rnd(at.length)];
            const from = edge ? hit : Math.max(0, Math.min(t.length - n, hit - rnd(n)));
            if (from + n > t.length) continue;
            return { q: t.slice(from, from + n), at: hit - from };
        }
    };
    const without = (q: string[], at: number, n = 1) => [...q.slice(0, at), ...q.slice(at + n)];
    const put = (q: string[], at: number, w: string) => [...q.slice(0, at), w, ...q.slice(at + 1)];
    const other = (list: string[], w: string) => {
        for (;;) {
            const x = list[rnd(list.length)];
            if (x !== w) return x;
        }
    };

    const attacks: Record<string, () => string[]> = {
        'removes a negation': () => {
            const { q, at } = piece((w) => NOT.has(w));
            return without(q, at);
        },
        'removes a negation at the start': () => piece((w) => NOT.has(w), true).q.slice(1),
        'swaps two neighbours': () => {
            for (;;) {
                const { q } = piece();
                const i = rnd(q.length - 1);
                if (q[i] !== q[i + 1]) return [...q.slice(0, i), q[i + 1], q[i], ...q.slice(i + 2)];
            }
        },
        'moves the first word to the end': () => {
            for (;;) {
                const { q } = piece();
                if (q[0] !== q[1]) return [...q.slice(1), q[0]];
            }
        },
        'changes a number': () => {
            const { q, at } = piece((w) => NUMBERS.includes(w));
            return put(q, at, other(NUMBERS, q[at]));
        },
        'changes a name': () => {
            const { q, at } = piece((w) => PEOPLE.includes(w));
            return put(q, at, other(PEOPLE, q[at]));
        },
        'joins two hadiths': () => [...piece().q.slice(0, 4 + rnd(6)), ...piece().q.slice(0, 4 + rnd(6))],
        'cuts 2 words from the middle': () => {
            const { q } = piece();
            return without(q, 2 + rnd(q.length - 5), 2);
        },
        'changes one letter': () => {
            const { q, at } = piece((w) => w.length > 2);
            const k = rnd(q[at].length);
            return put(q, at, q[at].slice(0, k) + other([...LETTERS], q[at][k]) + q[at].slice(k + 1));
        },
        'drops one letter': () => {
            const { q, at } = piece((w) => w.length > 3);
            const k = 1 + rnd(q[at].length - 1);
            return put(q, at, q[at].slice(0, k) + q[at].slice(k + 1));
        },
        'turns said into was said': () => {
            const { q, at } = piece((w) => w === 'قال');
            return put(q, at, 'قيل');
        },
        'says a phrase twice': () => {
            const { q } = piece();
            const i = rnd(q.length - 3);
            return [...q.slice(0, i + 3), ...q.slice(i)];
        },
        'adds a word': () => {
            const { q } = piece();
            const i = 1 + rnd(q.length - 1);
            return [...q.slice(0, i), piece().q[0], ...q.slice(i)];
        },
    };

    const report: string[] = [];
    it.each(Object.keys(attacks))(`${TIMES} times: %s`, (name) => {
        const bad: string[] = [];
        let inSource = 0;
        let joins = 0;
        let near = 0;
        let part = 0;
        for (let i = 0; i < TIMES; i++) {
            const q = attacks[name]();
            const text = q.join(' ');
            const found = index.same(text);
            const real = found.length > 0 && scan(q);
            if (real) inSource++;
            else if (found.some((m) => !m.lead) || (found.length && !leadOnly(q))) bad.push(text);
            else if (found.length) joins++;
            if (!found.length && index.close(text)) near++;
            // The same through the front door, with words around it.
            const r = checkHadith(`قال رسول الله: ${text}. رواه البخاري`, index, () => false).results[0];
            if (r.wording === 'same') {
                const got = words(r.quote).map((x) => x.w);
                if (!r.match!.lead && !scan(got)) bad.push(`front: ${text}`);
                // Nothing of the piece may be set aside, except an introduction it starts with.
                if (got.length < q.length && !real) part++;
            }
        }
        report.push(`${name}: wrongly same ${bad.length}, itself in a source ${inSource}, and/so only ${joins}, differs ${near}, matched after an introduction ${part}`);
        expect(bad).toEqual([]);
    });

    /** The first word with "and" or "so" added or removed makes it a real quote. */
    const leadOnly = ([a, ...rest]: string[]) => [`و${a}`, `ف${a}`, a.slice(1)].some((x) => scan([x, ...rest])) && a.length > 1;

    it('never forgives a first letter that belongs to the word', () => {
        const roots = 'وجد وجدت وعد وقع وقعت وضع وضعت ولد ولدت وصل وهب فضل فضلت فرض فتح فقد فقراء فارس واحد واحدا وارث والد والدين وحده وحي وضوء وعيد ورق فجر فتنه فطره'.split(' ');
        // وصلت is not here: in these texts it is mostly "and she prayed". وكل is "and every" when its damma is written.
        const want = new Set(roots.map((r) => words(r)[0].w));
        const bad: string[] = [];
        for (let i = 0; i < TIMES; i++) {
            const { q } = piece((w) => want.has(w), true);
            const cut = [q[0].slice(1), ...q.slice(1)].join(' ');
            // "and read" for "read" is fine. "the poor" for "read" is not.
            for (const m of index.same(cut)) if (m.lead && want.has(words(m.hadith.text)[m.from].w)) bad.push(cut);
        }
        expect(bad).toEqual([]);
    });

    it('sees a number put into the text', () => {
        for (let i = 0; i < TIMES; i++) {
            const { q } = piece();
            const at = 1 + rnd(q.length - 1);
            expect(index.same([...q.slice(0, at), String(2 + rnd(98)), ...q.slice(at)].join(' '))).toEqual([]);
        }
    });

    it("marks every quote that runs into the author's note", () => {
        const start = 'قال ابو عيسي هذا حديث';
        let n = 0;
        for (const [i, l] of lines.entries()) {
            if (all[i].c !== 'tirmidhi' || !l.includes(` ${start} `) || n >= 500) continue;
            const t = l.trim().split(' ');
            const at = l.slice(0, l.indexOf(` ${start} `)).trim().split(' ').length;
            const q = t.slice(Math.max(0, at - 5), at + 6);
            const m = index.same(q.join(' ')).find((x) => x.hadith === all[i]);
            if (!m) continue; // starts just after "not"
            n++;
            expect(m.note).toBe(true);
        }
        expect(n).toBeGreaterThan(400);
    });

    it('finds the same hadiths as a plain scan, for 500 quotes', () => {
        let edge = 0;
        for (let i = 0; i < 500; i++) {
            const { q: long } = piece();
            const q = long.slice(0, 3 + rnd(long.length - 2));
            const got = new Set(index.same(q.join(' ')).filter((m) => !m.lead).map((m) => place.get(m.hadith)!));
            const want = scanAll(q);
            for (const d of got) expect(want).toContain(d);
            // The only ones left out stand between "not" and "except".
            for (const d of want.filter((x) => !got.has(x))) {
                const l = lines[d];
                const p = l.indexOf(` ${q.join(' ')} `);
                const before = l.slice(0, p).trim().split(' ').pop()!;
                const after = l.slice(p + q.join(' ').length + 2).split(' ')[0];
                expect(NOT.has(before) || after === 'الا' || /^[وفا]*(لا|ما|لم|لن|ليس.*|لست|لو|لولا|غير)$/.test(before), `${before} [${q.join(' ')}] ${after}`).toBe(true);
                edge++;
            }
        }
        report.push(`plain scan: left out at "not" or "except" ${edge}`);
    });

    it('is fast', () => {
        const t0 = performance.now();
        const fresh = new HadithIndex(all);
        const t1 = performance.now();
        const ten = Array.from({ length: 10 }, (_, i) => `«${(i % 2 ? attacks['changes one letter']() : piece().q).join(' ')}»`).join(' ثم ');
        const t2 = performance.now();
        checkHadith(ten, fresh, () => false);
        const t3 = performance.now();
        report.push(`index of ${all.length} hadiths ${Math.round(t1 - t0)} ms, 10 quotes ${(t3 - t2).toFixed(1)} ms`);
        console.log(report.join('\n'));
        expect(t3 - t2).toBeLessThan(2000);
    });
}, 300_000);
