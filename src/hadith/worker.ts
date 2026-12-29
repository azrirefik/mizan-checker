/// <reference lib="webworker" />
// Runs the hadith check away from the page, so the page stays responsive.
// Built to docs/mizan-hadith.js by scripts/build-hadith-worker.mjs.
//
// In:  { type: 'load' }, { type: 'check', id, text }, { type: 'details', id }
// Out: progress, ready, load_failed, result, check_failed, details, details_failed
import surahs from '../../data/quran-surahs.min.json';
import verses from '../../data/quran-verses.min.json';
import { checkHadith } from './check';
import { HadithIndex } from './index';
import { CACHE_NAME, loadFile, loadHadiths, type Manifest, type Store } from './load';
import { verseChecker } from './verse';
import { GRADE_MEANING, pageView } from './view';

export type ToWorker = { type: 'load' } | { type: 'check'; id: number; text: string } | { type: 'details'; id: string };
type Details = Record<string, any>;

const VERSES = 6236;
const SURAHS = 114;

/**
 * In the built worker the two Quran files above are empty lists. They are filled
 * from the files the site already has, so visitors do not download them twice.
 */
async function loadQuran(site: string): Promise<void> {
    if (verses.length) return;
    const get = async (name: string): Promise<unknown[]> => {
        const res = await fetch(site + name);
        if (!res.ok) throw new Error(`${name}: ${res.status}`);
        return (await res.json()) as unknown[];
    };
    const [v, s] = await Promise.all([get('quran-verses.min.json'), get('quran-surahs.min.json')]);
    if (v.length !== VERSES || s.length !== SURAHS) throw new Error('The Quran files are not complete');
    for (const x of v) (verses as unknown[]).push(x);
    for (const x of s) (surahs as unknown[]).push(x);
}

export function startWorker(site: string, post: (message: unknown) => void): (message: ToWorker) => Promise<void> {
    const base = `${site}hadith-data/v1/`;
    interface Ready {
        check: (text: string) => object;
        manifest: Manifest;
        /** Place of each HadeethEnc hadith in its file, which gives its details file */
        place: Map<string, number>;
        store: Store | undefined;
    }
    let ready: Promise<Ready> | undefined;
    const files = new Map<string, Promise<Details>>();

    async function load(): Promise<Ready> {
        // No cache on a page without https, and none in some private windows.
        const store = (await globalThis.caches?.open(CACHE_NAME).catch(() => undefined)) as Store | undefined;
        let shown = -1;
        const onProgress = (loaded: number, total: number) => {
            const percent = Math.floor((loaded / total) * 100);
            if (percent !== shown) post({ type: 'progress', loaded, total });
            shown = percent;
        };
        const [{ manifest, hadiths, gaps }] = await Promise.all([loadHadiths(base, store, onProgress), loadQuran(site)]);
        const index = new HadithIndex(hadiths);
        const isVerse = verseChecker();
        const place = new Map(hadiths.filter((h) => h.c === 'hadeethenc').map((h, i) => [h.n, i]));
        post({ type: 'ready', total: manifest.total, credits: manifest.credits, meanings: GRADE_MEANING });
        return { check: (text) => pageView(text, checkHadith(text, index, isVerse, gaps)), manifest, place, store };
    }

    async function details({ manifest, place, store }: Ready, id: string): Promise<Details> {
        if (!place.has(id)) throw new Error(`No details for ${id}`);
        const name = `details-${Math.floor(place.get(id)! / manifest.detailsPerFile)}.json`;
        const f = manifest.files.find((x) => x.name === name);
        if (!f) throw new Error(`No details for ${id}`);
        if (!files.has(name)) files.set(name, loadFile(base, f, store) as Promise<Details>);
        try {
            const { en, movedTo, ...rest } = (await files.get(name)!)[id];
            // The English grade can differ from the Arabic one, so it never reaches the page.
            const { grade: _, ...english } = en ?? {};
            return { ...rest, ...(en && { en: english }), ...(movedTo && rest.url && { movedTo: rest.url.replace(/\d+$/, movedTo) }) };
        } catch (e) {
            files.delete(name);
            throw e;
        }
    }

    return async (m) => {
        let r: Ready;
        try {
            r = await (ready ??= load());
        } catch (e) {
            console.warn('Mizan: the hadith collections did not load.', e);
            // The page starts a new worker to try again.
            return post({ type: 'load_failed' });
        }
        if (m.type === 'check') {
            try {
                post({ type: 'result', id: m.id, ...r.check(m.text) });
            } catch (e) {
                console.error(e);
                post({ type: 'check_failed', id: m.id });
            }
        } else if (m.type === 'details') {
            try {
                post({ type: 'details', id: m.id, details: await details(r, m.id) });
            } catch (e) {
                console.warn(e);
                post({ type: 'details_failed', id: m.id });
            }
        }
    };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
    const handle = startWorker(new URL('.', self.location.href).href, (m) => self.postMessage(m));
    self.onmessage = (e: MessageEvent<ToWorker>) => void handle(e.data);
}
