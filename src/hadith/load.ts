/// <reference lib="webworker" />
import type { Gaps } from './compare';
import type { Collection, Hadith } from './types';

export const CACHE_NAME = 'mizan-hadith-v1';
export const COLLECTIONS: Collection[] = ['hadeethenc', 'bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'];

/** What another copy of each book has and ours does not. A release from before 2026-12-29 has no such file. */
export const GAPS = 'gaps.json';

export interface DataFile {
    name: string;
    bytes: number;
    sha256: string;
}
export interface Manifest {
    version: string;
    total: number;
    counts: Record<Collection, number>;
    detailsPerFile: number;
    credits: { id: string; name: string; url: string; version: string | { ar: string; en: string } }[];
    files: DataFile[];
}

/** The part of the browser's Cache that is used here. Missing on a page without https. */
export interface Store {
    match(url: string): Promise<Response | undefined>;
    put(url: string, res: Response): Promise<void>;
    delete(url: string): Promise<boolean>;
    keys(): Promise<readonly { url: string }[]>;
}

/**
 * The address of a file holds the start of its hash. So a file from an older
 * release can never be used with a newer manifest, in any cache on the way.
 */
export const fileUrl = (base: string, f: DataFile) => `${base}${f.name}?h=${f.sha256.slice(0, 16)}`;

async function isWhole(body: ArrayBuffer, f: DataFile): Promise<boolean> {
    if (body.byteLength !== f.bytes) return false;
    // crypto.subtle is missing on a page without https, such as a local network address.
    if (!globalThis.crypto?.subtle) return true;
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
    return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('') === f.sha256;
}

async function read(res: Response, onBytes: (n: number) => void): Promise<ArrayBuffer> {
    if (!res.ok) throw new Error(`${res.url}: ${res.status}`);
    if (!res.body) return res.arrayBuffer();
    const parts: Uint8Array[] = [];
    let size = 0;
    const reader = res.body.getReader();
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        size += value.length;
        onBytes(value.length);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out.buffer;
}

/** Keeping a copy is a help, not a need. A full disk must not stop a check. */
const quietly = (p: Promise<unknown> | undefined) => p?.catch(() => undefined);

/** One data file: from the cache, or from the site. Throws if it is not complete and correct. */
export async function loadFile(base: string, f: DataFile, store: Store | undefined, onBytes: (n: number) => void = () => {}): Promise<unknown> {
    const url = fileUrl(base, f);
    let body: ArrayBuffer | undefined;
    const kept = await store?.match(url).catch(() => undefined);
    if (kept) {
        const copy = await kept.arrayBuffer();
        if (await isWhole(copy, f)) {
            body = copy;
            onBytes(copy.byteLength);
        }
    }
    if (!body) {
        body = await read(await fetch(url), onBytes);
        if (!(await isWhole(body, f))) throw new Error(`${f.name} is not complete`);
        // Only a file that passed the check is kept.
        await quietly(store?.put(url, new Response(body, { headers: { 'Content-Type': 'application/json' } })));
    }
    return JSON.parse(new TextDecoder().decode(body));
}

/** The newest manifest. Without a connection, the one that belongs to the kept files. */
async function loadManifest(url: string, store: Store | undefined): Promise<{ manifest: Manifest; body?: string }> {
    let res: Response;
    try {
        res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
    } catch (e) {
        const kept = await store?.match(url).catch(() => undefined);
        if (!kept) throw e;
        return { manifest: (await kept.json()) as Manifest };
    }
    const body = await res.text();
    return { manifest: JSON.parse(body), body };
}

/**
 * Load all collections. Either everything is there and correct, or this throws.
 * The manifest is kept last, when every file it names is kept. Files of an older
 * release are removed only after that.
 */
export async function loadHadiths(
    base: string,
    store: Store | undefined,
    onProgress: (loaded: number, total: number) => void = () => {}
): Promise<{ manifest: Manifest; hadiths: Hadith[]; gaps?: Gaps }> {
    const url = `${base}manifest.json`;
    const { manifest, body } = await loadManifest(url, store);
    const files = COLLECTIONS.map((c) => {
        const f = manifest.files.find((x) => x.name === `${c}.json`);
        if (!f) throw new Error(`The manifest has no ${c}.json`);
        return f;
    });
    const gapFile = manifest.files.find((f) => f.name === GAPS);
    const total = [...files, ...(gapFile ? [gapFile] : [])].reduce((a, f) => a + f.bytes, 0);
    let loaded = 0;
    const get = (f: DataFile) => loadFile(base, f, store, (n) => onProgress((loaded += n), total));
    // The hadiths can be checked without the list of gaps. Then no book is said to lack the words.
    const wanted = gapFile ? (get(gapFile) as Promise<Gaps>).then((g) => (COLLECTIONS.every((c) => c === 'hadeethenc' || typeof g[c] === 'string') ? g : undefined)).catch(() => undefined) : undefined;
    const lists = (await Promise.all(files.map(get))) as Hadith[][];
    const gaps = await wanted;
    COLLECTIONS.forEach((c, i) => {
        if (!Array.isArray(lists[i]) || lists[i].length !== manifest.counts[c]) throw new Error(`${c}.json has the wrong number of hadiths`);
    });
    // Without the list, the manifest is not kept, so the next visit loads it again.
    if (body !== undefined && store && !gapFile === !gaps) await quietly(keep(url, body, files, manifest, base, store));
    return { manifest, hadiths: lists.flat(), ...(gaps && { gaps }) };
}

async function keep(url: string, body: string, files: DataFile[], manifest: Manifest, base: string, store: Store): Promise<void> {
    for (const f of files) if (!(await store.match(fileUrl(base, f)))) return;
    await store.put(url, new Response(body, { headers: { 'Content-Type': 'application/json' } }));
    const current = new Set([url, ...manifest.files.map((f) => fileUrl(base, f))].map((u) => new URL(u, base).href));
    for (const k of await store.keys()) if (!current.has(k.url)) await store.delete(k.url);
}
