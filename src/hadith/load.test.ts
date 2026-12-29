import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { COLLECTIONS, fileUrl, loadFile, loadHadiths, type Manifest, type Store } from './load';

const BASE = 'https://example.test/hadith-data/v1/';

/** A small site: name -> body. A missing name gives 404. */
let site: Map<string, string>;
let online: boolean;
let asked: string[];
let kept: Map<string, string>;
let store: Store;
// A new one for each test. After a failure, the other downloads of that load go on for a moment.
const makeStore = (map: Map<string, string>): Store => ({
    match: async (u) => (map.has(u) ? new Response(map.get(u)) : undefined),
    put: async (u, r) => void map.set(u, await r.text()),
    delete: async (u) => map.delete(u),
    keys: async () => [...map.keys()].map((url) => ({ url })),
});

function release(mark: string, gaps?: string): Manifest {
    const files = COLLECTIONS.map((c) => {
        const body = JSON.stringify([{ c, n: '1', text: `نص ${mark}`, grades: [], gradeState: 'none', unconfirmed: [] }]);
        site.set(`${c}.json`, body);
        return { name: `${c}.json`, bytes: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex') };
    });
    if (gaps !== undefined) {
        const body = JSON.stringify(Object.fromEntries(COLLECTIONS.slice(1).map((c) => [c, gaps])));
        site.set('gaps.json', body);
        files.push({ name: 'gaps.json', bytes: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex') });
    }
    const m = { version: 'v1', total: 7, counts: Object.fromEntries(COLLECTIONS.map((c) => [c, 1])), detailsPerFile: 100, files } as Manifest;
    site.set('manifest.json', JSON.stringify(m));
    return m;
}

beforeEach(() => {
    site = new Map();
    kept = new Map();
    store = makeStore(kept);
    asked = [];
    online = true;
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('fetch', async (url: string) => {
        if (!online) throw new TypeError('Failed to fetch');
        asked.push(url);
        const name = url.slice(BASE.length).split('?')[0];
        return site.has(name) ? new Response(site.get(name)) : new Response('', { status: 404 });
    });
});
afterEach(() => void vi.unstubAllGlobals());

const texts = async () => (await loadHadiths(BASE, store)).hadiths.map((h) => h.text);

describe('loading the collections', () => {
    it('loads all of them, tells the progress, and keeps a copy', async () => {
        const m = release('أول');
        const seen: [number, number][] = [];
        const { hadiths, manifest } = await loadHadiths(BASE, store, (a, b) => seen.push([a, b]));
        expect(hadiths.map((h) => h.c)).toEqual(COLLECTIONS);
        expect(manifest.total).toBe(7);
        const total = m.files.reduce((a, f) => a + f.bytes, 0);
        expect(seen[seen.length - 1]).toEqual([total, total]);
        expect(kept.size).toBe(8);
    });

    it('works offline after one full load, and downloads no collection twice', async () => {
        release('أول');
        await texts();
        asked = [];
        await texts();
        expect(asked).toEqual([`${BASE}manifest.json`]);
        online = false;
        expect(await texts()).toHaveLength(7);
    });

    it('fails when one file is blocked, and does not work offline from the half that came', async () => {
        release('أول');
        site.delete('nasai.json');
        await expect(texts()).rejects.toThrow();
        expect(kept.has(`${BASE}manifest.json`)).toBe(false);
        online = false;
        await expect(texts()).rejects.toThrow();
    });

    it.each([
        ['cut short', (s: string) => s.slice(0, -5)],
        ['changed, with the same length', (s: string) => s.replace('أ', 'ب')],
    ])('fails when a file is %s, and never keeps it', async (_, harm) => {
        const m = release('أول');
        site.set('muslim.json', harm(site.get('muslim.json')!));
        await expect(texts()).rejects.toThrow('muslim.json is not complete');
        expect(kept.has(fileUrl(BASE, m.files[2]))).toBe(false);
    });

    it('takes the new files when the data changes, and then removes the old ones', async () => {
        const old = release('أول');
        await texts();
        const now = release('ثان');
        expect(new Set(await texts())).toEqual(new Set(['نص ثان']));
        expect(kept.size).toBe(8);
        expect(kept.has(fileUrl(BASE, old.files[0]))).toBe(false);
        expect(kept.has(fileUrl(BASE, now.files[0]))).toBe(true);
    });

    it('keeps the old release whole when the new one cannot be loaded', async () => {
        release('أول');
        await texts();
        release('ثان');
        site.delete('ibnmajah.json');
        await expect(texts()).rejects.toThrow();
        online = false;
        expect(new Set(await texts())).toEqual(new Set(['نص أول']));
    });

    it('a damaged copy in the cache is loaded again', async () => {
        const m = release('أول');
        await texts();
        kept.set(fileUrl(BASE, m.files[0]), '[]');
        expect(await texts()).toHaveLength(7);
        expect(kept.get(fileUrl(BASE, m.files[0]))).toBe(site.get('hadeethenc.json'));
    });

    it('without https it compares the length, and works without a cache', async () => {
        vi.stubGlobal('crypto', undefined);
        const m = release('أول');
        expect((await loadHadiths(BASE, undefined)).hadiths).toHaveLength(7);
        site.set('bukhari.json', '[]');
        await expect(loadFile(BASE, m.files[1], undefined)).rejects.toThrow('not complete');
    });

    it('loads the list of gaps with the collections, and keeps it', async () => {
        const m = release('أول', 'كلمات');
        const seen: [number, number][] = [];
        expect((await loadHadiths(BASE, store, (a, b) => seen.push([a, b]))).gaps!.muslim).toBe('كلمات');
        const total = m.files.reduce((a, f) => a + f.bytes, 0);
        expect(seen[seen.length - 1]).toEqual([total, total]);
        online = false;
        expect((await loadHadiths(BASE, store)).gaps!.muslim).toBe('كلمات');
    });

    it('has no list of gaps with the files of an older release', async () => {
        release('أول');
        expect((await loadHadiths(BASE, store)).gaps).toBeUndefined();
    });

    it.each([
        ['is missing', undefined],
        ['is damaged', '{}'],
    ])('works without the list of gaps when it %s, and does not keep the manifest', async (_, body) => {
        release('أول', 'كلمات');
        if (body) site.set('gaps.json', body);
        else site.delete('gaps.json');
        const r = await loadHadiths(BASE, store);
        expect([r.hadiths.length, r.gaps]).toEqual([7, undefined]);
        expect(kept.has(`${BASE}manifest.json`)).toBe(false);
    });

    it('works offline when an older page kept the new manifest without the list of gaps', async () => {
        release('أول', 'كلمات');
        await loadHadiths(BASE, store);
        for (const k of [...kept.keys()]) if (k.includes('gaps.json')) kept.delete(k);
        online = false;
        const r = await loadHadiths(BASE, store);
        expect([r.hadiths.length, r.gaps]).toEqual([7, undefined]);
    });

    it('a list of gaps without all six books is not used', async () => {
        const m = release('أول', 'كلمات');
        const body = JSON.stringify({ bukhari: '', muslim: '' });
        site.set('gaps.json', body);
        Object.assign(m.files[7], { bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') });
        site.set('manifest.json', JSON.stringify(m));
        expect((await loadHadiths(BASE, store)).gaps).toBeUndefined();
    });

    it('a full disk does not stop the load', async () => {
        release('أول');
        const full: Store = { ...store, put: async () => Promise.reject(new Error('QuotaExceededError')) };
        expect((await loadHadiths(BASE, full)).hadiths).toHaveLength(7);
    });
});
