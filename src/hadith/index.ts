import { bestShare, stem, type Weights } from './stem';
import type { Collection, Hadith } from './types';
import { words, type Word } from './words';

/** Fewest words for "same wording". */
export const MIN_SAME = 3;
/** Fewest words for "wording differs". */
export const MIN_CLOSE = 6;
/** Smallest share of words that must line up for "wording differs". */
export const MIN_SCORE = 0.75;

export interface Match {
    hadith: Hadith;
    /** Matched words of words(hadith.text), as [from, to) */
    from: number;
    to: number;
    /** The matched part in hadith.text, as [start, end) characters */
    start: number;
    end: number;
    /** False when only one source has this wording */
    wordingConfirmed: boolean;
    /**
     * Set when the first word differs only by a leading "and" or "so":
     * extra = the quote has it, missing = the hadith has it.
     */
    lead?: 'extra' | 'missing';
    /** The matched part is, or runs into, a note by the author of the book */
    note: boolean;
}

export interface Op {
    /**
     * added: only in the quote. missing: only in the hadith.
     * changed: one word of each, in the same place.
     */
    op: 'same' | 'changed' | 'added' | 'missing';
    /** Word index in words(quote). Not set for a number or a foreign word. */
    q?: number;
    /** Word index in words(hadith.text) */
    h?: number;
    /** Characters of the quote, as [start, end) */
    quoteRange?: [number, number];
    /** Characters of hadith.text, as [start, end) */
    textRange?: [number, number];
}

/** In a pattern: one word of any kind */
const ANY_WORD = -2;

export interface Close {
    hadith: Hadith;
    /** 1 - edits / words in the quote */
    score: number;
    ops: Op[];
    /** The part of the hadith that was compared, as [start, end) characters of hadith.text */
    start: number;
    end: number;
}

const gradesAre = (h: Hadith, ok: string[]) => h.grades.length > 0 && h.grades.every((g) => ok.includes(g.cls));
const GOOD = ['sound', 'good'];

/** Lower is better supported. Decides which match leads. */
export function rank(h: Hadith): number {
    if (h.gradeState === 'collection') return 1;
    if (h.gradeState === 'source' || h.gradeState === 'confirmed') {
        if (!h.grades.length) return 7;
        if (!gradesAre(h, GOOD)) return 4;
        // Another scholar calls it weak, so one that nobody disputes goes first.
        if (h.othersDiffer) return 3;
        return h.c === 'hadeethenc' ? 0 : 2;
    }
    return h.gradeState === 'intro' ? 5 : h.gradeState === 'unconfirmed' ? 6 : 7;
}

// ---------- leading "and" / "so" ----------

// Joined forms of common function words, where the first letter can only be
// "and" or "so". Left out on purpose, because they are also other words:
// وكل (entrusted, but see AND_EVERY), فقد (lost), ولي (guardian), وفي (fulfilled), وهن (weakness),
// وهم (mistake), فهم (understood).
const JOINED = new Set(
    ('ومن فمن وما فما ولا فلا وان فان ولم فلم ولن فلن وهو فهو وهي فهي فهن وعن فعن ولو فلو واذ فاذ ففي ' +
        'واني فاني وانه فانه وانها فانها وانهم فانهم وانا فانا وانما فانما واذا فاذا وليس فليس ويقول فيقول').split(' ')
);
// The و here is often an oath ("by Allah"), which is more than "and".
const OATH = new Set(['والله', 'والذي']);
// If a word also occurs behind one of these, its first letter is part of the
// word: "the" + و.. cannot be "the and ..".
const BEFORE_ROOT = ['ال', 'و', 'ف', 'ب', 'ل', 'ك', 'وال', 'فال', 'بال', 'لل', 'كال'];

// Verbs and nouns whose own first letter is و or ف, with their usual endings.
// "He missed it" (فاتته) must not match "it came to him" (أتته). Forms that are
// far more often "and" or "so" are left out, such as وصلت (and she prayed).
const ROOTS = new RegExp(
    '^(?:(?:فات|وعد|وصل|وجد|وضع|وقع|ورث|وهب|وزن|وقف|وجب|وثق|وسع|وصف|وعظ|ولغ|وجه|وفد|ولد|ورق|وحد|وكل|وطي|' +
        'فعل|فتح|فرض|فقد|فرغ|فرق|فزع|فسد|فطر|فهم|فرح|فرج|فجر|فتن|فضل|فقه|فسر|فسق)' +
        '(?:ا|ت|تا|ته|تها|تهم|تني|تنا|تك|تم|ن|نا|ناه|ناها|وه|وها|ه|ها|هم|هما|هن|ك|كم|ني|نه)|وصلوه|وصلوها|وحدي)$'
);
// These are "so" when hamza shows it: فأتت (so she came) is not فاتت (she missed).
const SO_HAMZA = /^[^\u0621-\u064A]*[وف][^\u0621-\u064A]*[أإآ]/;
/** "every", written with its damma. Then وكل can only be "and every", not "entrusted". */
const EVERY = /ك\u064F/;

// ---------- negation at the edge of a quote ----------

// Leaving one of these out just before the quote can turn its meaning around.
// (الا and اما are not here: they are usually "indeed", not "not".)
const NEGATION = new Set(
    'لا ما لم لن ليس ليست لست ليسوا لسنا غير لولا لو'.split(' ').flatMap((w) => [w, 'و' + w, 'ف' + w]).concat('الم افلم اولم اليس افليس اوليس افلا اولا'.split(' '))
);
// Leaving one of these out just after the quote drops the exception.
// ألا ("indeed") starts a new sentence, so it is not one of them.
const EXCEPTION = 'الا';
const PAUSE = /[.،,:؛;!?؟"«»“”\n\r()[\]{}﴿﴾-]/;
const FULL_STOP = /[.؛;!?؟\n\r]/;

// ---------- author's notes ----------

const NOTE: Partial<Record<Hadith['c'], string[]>> = {
    bukhari: ['قال ابو عبد الله'],
    abudawud: ['قال ابو داود'],
    tirmidhi: ['قال ابو عيسي', 'قال هذا حديث', 'ويروي عن', 'وروي عن', 'وقد روي عن'],
    nasai: ['قال ابو عبد الرحمن'],
    ibnmajah: ['قال ابو عبد الله', 'قال ابو الحسن'],
};
const NEW_CHAIN = new Set(['حدثنا', 'وحدثنا', 'اخبرنا', 'واخبرنا', 'حدثني', 'وحدثني', 'اخبرني', 'واخبرني']);

const NAME_BEFORE = new Set('بن ابن بنت ابي ابو ابا عبد عن حدثنا حدثني اخبرنا اخبرني انبانا وابن وابي وابو وعن'.split(' '));

const SAID = new Set('قال قالت قالا قالوا يقول تقول فقال فقالت وقال'.split(' '));

// What the original spelling says about a word. Worked out once, when the index is built.
const CUT_BEFORE = 1; // "not" stands just before it, in the same sentence
const CUT_AFTER = 2; // it is "except", and goes on from the word before it
const OWN_LETTER = 4; // its first letter و or ف is not "and" or "so"
const NEW_SPEAKER = 16; // it is "said", after a full stop
const AND_EVERY = 8; // "every" or "and every" (كل، وكل، فكل), with its damma written

function flagsOf(text: string, list: Word[], i: number): number {
    const { w, start, end } = list[i];
    let f = 0;
    if (i > 0) {
        // "No, by Allah, ..." is not a negation of what follows.
        if (NEGATION.has(list[i - 1].w) && !OATH.has(w) && !PAUSE.test(text.slice(list[i - 1].end, start))) f |= CUT_BEFORE;
        if (w === EXCEPTION && !/^[^\u0621-\u064A]*أ/.test(text.slice(start, end)) && !FULL_STOP.test(text.slice(list[i - 1].end, start))) f |= CUT_AFTER;
    }
    if (i > 0 && SAID.has(w) && FULL_STOP.test(text.slice(list[i - 1].end, start))) f |= NEW_SPEAKER;
    if ((w[0] === 'و' || w[0] === 'ف') && ownLetter(w, text.slice(start, end))) f |= OWN_LETTER;
    if (/^[وف]?كل$/.test(w) && EVERY.test(text.slice(start, end))) f |= AND_EVERY;
    return f;
}

/**
 * "and" and "so" always carry a fatha, so another vowel means the letter is part
 * of the word. And ولاء (loyalty) must not be read as ولا.
 */
function ownLetter(w: string, raw: string): boolean {
    return /^[^\u0621-\u064A]*[وف]\u0640*[\u064B-\u064D\u064F-\u0652]/.test(raw) || (JOINED.has(w) && /ء/.test(raw)) || (ROOTS.test(w) && !SO_HAMZA.test(raw));
}

/** A number or a foreign word that words() leaves out. */
interface Extra {
    /** How many words come before it */
    at: number;
    text: string;
    start: number;
    end: number;
}

/**
 * Find letters and numbers inside a text that words() does not read. Without
 * this, "5" added in the middle of a hadith would go unseen. Footnote and verse
 * numbers in brackets, raised numbers, and <tags>, are not part of the wording.
 */
function extras(text: string, list: Word[]): Extra[] {
    const out: Extra[] = [];
    const scan = (from: number, to: number, at: number) => {
        if (from >= to) return;
        const blank = (s: string) => ' '.repeat(s.length);
        const gap = text
            .slice(from, to)
            .replace(/<[^<>]*>/g, blank)
            .replace(/[⁰¹²³⁴-⁹]+/g, blank)
            .replace(/\p{Nd}+(?:\s*[-–,،:]\s*\p{Nd}+)*\s*[\])}﴾]/gu, blank)
            .replace(/[\u0621-\u064A\uFB50-\uFDFF\uFE70-\uFEFFیکہھٱ]/g, ' ');
        for (const m of gap.matchAll(/(?:\p{L}|\p{N})+/gu))
            out.push({ at, text: m[0].normalize('NFKC'), start: from + m.index!, end: from + m.index! + m[0].length });
    };
    for (let i = 1; i < list.length; i++) scan(list[i - 1].end, list[i].start, i);
    // A foreign letter or a number stuck to the first or last word is not left unseen.
    if (list.length) {
        const a = /(?:\p{L}|\p{N})+$/u.exec(text.slice(0, list[0].start));
        if (a) scan(a.index, list[0].start, 0);
        const z = /^(?:\p{L}|\p{N})+/u.exec(text.slice(list[list.length - 1].end));
        const end = list[list.length - 1].end;
        if (z) scan(end, end + z[0].length, list.length);
    }
    return out;
}

/** How alike two words look, 0 to 1. Only used to line up changed words well. */
function alike(a: string, b: string): number {
    const n = Math.min(a.length, b.length);
    let p = 0;
    while (p < n && a[p] === b[p]) p++;
    let s = 0;
    while (s < n - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
    return (p + s) / Math.max(a.length, b.length);
}

export class HadithIndex {
    readonly size: number;
    private readonly all: Hadith[];
    private readonly ids = new Map<string, number>();
    private readonly vocab: string[] = [];
    /** Word ids of every hadith, one after another */
    private readonly tok: Int32Array;
    /** One of the flags above for every word in tok */
    private readonly flag: Uint8Array;
    /** Hadith i holds tok[off[i]] to tok[off[i + 1]] */
    private readonly off: Int32Array;
    /** Positions in tok of word w: post[at[w]] to post[at[w + 1]] */
    private readonly post: Int32Array;
    private readonly at: Int32Array;
    private readonly docOf: Int32Array;
    private readonly noteFrom = new Map<number, [number, number][]>();
    private readonly cache = new Map<number, Word[]>();
    private readonly joinable = new Map<string, boolean>();
    private readonly names = new Map<string, boolean>();
    /** Word ids of each stem. Made when it is first needed. */
    private stems: Map<string, number[]> | undefined;
    /** The last quote that was weighed. It is asked for once per book. */
    private weighed: { quote: string; w: Weights } | undefined;

    constructor(hadiths: Hadith[]) {
        this.all = hadiths;
        this.size = hadiths.length;
        this.off = new Int32Array(hadiths.length + 1);
        let tok = new Int32Array(1 << 16);
        let flag = new Uint8Array(1 << 16);
        let n = 0;
        hadiths.forEach((h, i) => {
            const list = words(h.text);
            if (n + list.length > tok.length) {
                const bigger = new Int32Array(Math.max(tok.length * 2, n + list.length));
                bigger.set(tok);
                tok = bigger;
                const flags = new Uint8Array(bigger.length);
                flags.set(flag);
                flag = flags;
            }
            for (const [k, x] of list.entries()) {
                let id = this.ids.get(x.w);
                if (id === undefined) {
                    id = this.vocab.length;
                    this.ids.set(x.w, id);
                    this.vocab.push(x.w);
                }
                flag[n] = flagsOf(h.text, list, k);
                tok[n++] = id;
            }
            this.off[i + 1] = n;
            const notes = this.findNotes(h, list);
            if (notes.length) this.noteFrom.set(i, notes);
        });
        this.tok = tok.slice(0, n);
        this.flag = flag.slice(0, n);
        this.at = new Int32Array(this.vocab.length + 1);
        for (const id of this.tok) this.at[id + 1]++;
        for (let i = 0; i < this.vocab.length; i++) this.at[i + 1] += this.at[i];
        const fill = this.at.slice();
        this.post = new Int32Array(n);
        this.docOf = new Int32Array(n);
        for (let d = 0; d < hadiths.length; d++)
            for (let p = this.off[d]; p < this.off[d + 1]; p++) {
                this.docOf[p] = d;
                this.post[fill[this.tok[p]]++] = p;
            }
    }

    /** Every hadith that has these words, next to each other and in this order. Best supported first. */
    same(quote: string): Match[] {
        const list = words(quote);
        const n = list.length;
        if (n < MIN_SAME) return [];
        const id = list.map((x) => this.ids.get(x.w) ?? -1);
        let key = 1;
        for (let k = 1; k < n; k++) {
            if (id[k] < 0) return [];
            if (this.count(id[k]) < this.count(id[key])) key = k;
        }
        const extra = extras(quote, list);
        const found = new Map<number, { m: Match; clean: boolean; value: number }>();
        for (let i = this.at[id[key]]; i < this.at[id[key] + 1]; i++) {
            const p = this.post[i] - key;
            const d = this.docOf[this.post[i]];
            if (p < this.off[d] || p + n > this.off[d + 1]) continue;
            let k = 1;
            while (k < n && this.tok[p + k] === id[k]) k++;
            if (k < n) continue;
            const from = p - this.off[d];
            const hw = this.vocab[this.tok[p]];
            let lead: Match['lead'];
            if (this.tok[p] !== id[0]) {
                const raw = quote.slice(list[0].start, list[0].end);
                if (!this.onlyJoins(list[0].w, raw, p)) continue;
                lead = list[0].w.length > hw.length ? 'extra' : 'missing';
            }
            if (this.cutBefore(d, from) || this.cutAfter(d, from + n)) continue;
            if (extra.length && !this.hasExtras(d, from, n, extra)) continue;
            const hadith = this.all[d];
            const clean = !hadith.unconfirmed.some(([a, b]) => a < from + n && b > from);
            // A phrase can repeat in one hadith: keep the closest and best confirmed place.
            const value = (lead ? 0 : 2) + (clean ? 1 : 0);
            if (value <= (found.get(d)?.value ?? -1)) continue;
            const hl = this.wordsOf(d);
            const m: Match = {
                hadith,
                from,
                to: from + n,
                start: hl[from].start,
                end: hl[from + n - 1].end,
                wordingConfirmed: clean,
                note: (this.noteFrom.get(d) ?? []).some(([a, b]) => a < from + n && b > from),
            };
            if (lead) m.lead = lead;
            found.set(d, { m, clean, value });
        }
        const out = [...found.entries()].sort((a, b) => rank(this.all[a[0]]) - rank(this.all[b[0]]) || a[0] - b[0]).map((x) => x[1]);
        const cleanIn = new Set(out.filter((x) => x.clean).map((x) => x.m.hadith.c));
        for (const x of out) x.m.wordingConfirmed = x.clean || [...cleanIn].some((c) => c !== x.m.hadith.c);
        return out.map((x) => x.m);
    }

    /**
     * The nearest hadith when the wording is not the same. Null if nothing is near
     * enough. With `only`, it looks in one collection.
     */
    close(quote: string, only?: Collection): Close | null {
        const list = words(quote);
        if (list.length < MIN_CLOSE) return null;
        type Tok = { id: number; w: string; q?: number; start: number; end: number };
        const toks: Tok[] = [];
        const extra = extras(quote, list);
        let e = 0;
        list.forEach((x, i) => {
            for (; e < extra.length && extra[e].at <= i; e++) toks.push({ id: -2, w: '', start: extra[e].start, end: extra[e].end });
            toks.push({ id: this.ids.get(x.w) ?? -1, w: x.w, q: i, start: x.start, end: x.end });
        });
        for (; e < extra.length; e++) toks.push({ id: -2, w: '', start: extra[e].start, end: extra[e].end });
        const n = toks.length;
        const most = Math.floor(n * (1 - MIN_SCORE) + 1e-9);

        // A hadith within `most` edits must share at least n - most words with
        // the quote. The first word may match through "and" or "so", so it is
        // not counted. This filter never drops a hadith that qualifies.
        const times = new Map<number, number>();
        for (let i = 1; i < n; i++) if (toks[i].id >= 0) times.set(toks[i].id, (times.get(toks[i].id) ?? 0) + 1);
        const shared = new Int32Array(this.size);
        for (const [w, t] of times) {
            // A word the quote has t times counts as often as the hadith has it, up to t.
            let last = -1;
            let left = 0;
            for (let i = this.at[w]; i < this.at[w + 1]; i++) {
                const d = this.docOf[this.post[i]];
                if (d !== last) left = t;
                last = d;
                if (left-- > 0) shared[d]++;
            }
        }
        const pool: number[] = [];
        for (let d = 0; d < this.size; d++) if (shared[d] >= n - 1 - most && (!only || this.all[d].c === only)) pool.push(d);
        pool.sort((a, b) => shared[b] - shared[a] || rank(this.all[a]) - rank(this.all[b]) || a - b);

        const id = Int32Array.from(toks, (t) => t.id);
        let best: Close | null = null;
        let bestDoc = -1;
        let bestEdits = most + 1;
        for (const d of pool) {
            const least = n - 1 - shared[d];
            if (least > bestEdits) break;
            const edits = this.edits(id, toks[0], quote, d);
            if (edits > most) continue;
            if (edits < bestEdits || (edits === bestEdits && best && (rank(this.all[d]) - rank(this.all[bestDoc]) || d - bestDoc) < 0)) {
                const c = this.align(toks, quote, d, n);
                if (this.crosses(d, toks, c.ops)) continue;
                best = c;
                bestDoc = d;
                bestEdits = edits;
            }
        }
        return best;
    }

    /** Does one hadith of this collection have these words, side by side? No other rule of same() counts here. */
    hasRun(list: string[], c: Collection): boolean {
        return this.hasPattern(list.map((w) => this.ids.get(w) ?? -1), c);
    }

    /** As hasRun, but one word may be changed, added or left out. For quotes that are too short for close(). */
    hasRunButOne(list: string[], c: Collection): boolean {
        const id = list.map((w) => this.ids.get(w) ?? -1);
        return id.some((_, k) => {
            const [a, b] = [id.slice(0, k), id.slice(k + 1)];
            return this.hasPattern([...a, ANY_WORD, ...b], c) || (k > 0 && this.hasPattern([...a, ANY_WORD, id[k], ...b], c)) || (id.length > 3 && this.hasPattern([...a, ...b], c));
        });
    }

    /** Numbers of words, side by side in one hadith. ANY_WORD stands for one word of any kind. */
    private hasPattern(id: number[], c: Collection): boolean {
        if (id.includes(-1)) return false;
        let key = -1;
        for (let k = 0; k < id.length; k++) if (id[k] !== ANY_WORD && (key < 0 || this.count(id[k]) < this.count(id[key]))) key = k;
        if (key < 0) return false;
        for (let i = this.at[id[key]]; i < this.at[id[key] + 1]; i++) {
            const d = this.docOf[this.post[i]];
            const p = this.post[i] - key;
            if (this.all[d].c === c && p >= this.off[d] && p + id.length <= this.off[d + 1] && id.every((x, k) => x === ANY_WORD || this.tok[p + k] === x)) return true;
        }
        return false;
    }

    /** The stems of a quote, and what each is worth. A stem in few hadiths is worth more. */
    weights(quote: string): Weights {
        if (this.weighed?.quote === quote) return this.weighed.w;
        if (!this.stems) {
            this.stems = new Map();
            for (const [id, w] of this.vocab.entries()) {
                const s = stem(w);
                const list = this.stems.get(s);
                if (list) list.push(id);
                else this.stems.set(s, [id]);
            }
        }
        const list = words(quote);
        const w: Weights = { ids: new Map(), of: new Map(), value: [], total: 0, size: list.length };
        const seen = new Int32Array(this.size);
        for (const x of list) {
            const s = stem(x.w);
            if (w.ids.has(s)) continue;
            const place = w.value.length;
            let docs = 0;
            const forms: number[] = this.stems.get(s) ?? [];
            for (const id of forms) {
                w.of.set(id, place);
                for (let i = this.at[id]; i < this.at[id + 1]; i++) {
                    const d = this.docOf[this.post[i]];
                    if (seen[d] === place + 1) continue;
                    seen[d] = place + 1;
                    docs++;
                }
            }
            w.ids.set(s, place);
            w.value.push(Math.log((this.size + 1) / (docs + 1)));
        }
        w.total = w.value.reduce((a, b) => a + b, 0);
        this.weighed = { quote, w };
        return w;
    }

    /**
     * Does one hadith of this collection have at least this share of the quote, 0 to 1,
     * close together, in any order and any form of the words? Then the book may have the
     * hadith in other words.
     */
    isNear(quote: string, c: Collection, least: number): boolean {
        const w = this.weights(quote);
        const need = w.total * least;
        const sums = new Float64Array(this.size);
        const seen = new Int32Array(this.size);
        for (const [id, k] of w.of)
            for (let i = this.at[id]; i < this.at[id + 1]; i++) {
                const d = this.docOf[this.post[i]];
                if (seen[d] & (1 << (k & 31)) && k < 32) continue;
                if (k < 32) seen[d] |= 1 << k;
                sums[d] += w.value[k];
            }
        // sums is never too low, so no hadith is left out here.
        for (let d = 0; d < this.size; d++)
            if (this.all[d].c === c && sums[d] >= need && bestShare(w, this.off[d + 1] - this.off[d], (i) => w.of.get(this.tok[this.off[d] + i])) >= least) return true;
        return false;
    }

    /**
     * The words "the Messenger of Allah" of the quote stand against "The Messenger of
     * Allah said" of the next sentence. Those are not the same words: "there is no god
     * but Allah, Muhammad is the Messenger of Allah" is not a change of that text.
     */
    private crosses(d: number, toks: { q?: number; w: string }[], ops: Op[]): boolean {
        return ops.some((o, i) => {
            if (o.op === 'same' || o.h === undefined || !(this.flag[this.off[d] + o.h] & NEW_SPEAKER)) return false;
            const next = ops.slice(i + 1).find((x) => x.h !== undefined);
            if (next?.op !== 'same' || !/^(رسول|النبي|نبي)$/.test(this.vocab[this.tok[this.off[d] + next.h!]])) return false;
            // "Then the Prophet said to her": the quote has a new speaker there too.
            return !toks.some((t) => t.q !== undefined && t.q < next.q! && t.q >= next.q! - 2 && SAID.has(t.w.replace(/^[وف](?=ق|ي|ت)/, '')));
        });
    }

    /** True if this word is mostly seen as a narrator's name in the collections. */
    isName(w: string): boolean {
        const known = this.names.get(w);
        if (known !== undefined) return known;
        const id = this.ids.get(w);
        const all = id === undefined ? 0 : this.count(id);
        if (id === undefined || all < 3) return false;
        let named = 0;
        for (let i = this.at[id]; i < this.at[id + 1]; i++) {
            const p = this.post[i];
            if (p > this.off[this.docOf[p]] && NAME_BEFORE.has(this.vocab[this.tok[p - 1]])) named++;
        }
        const yes = named / all >= 0.3;
        this.names.set(w, yes);
        return yes;
    }

    private count(id: number): number {
        return this.at[id + 1] - this.at[id];
    }

    private wordsOf(d: number): Word[] {
        let list = this.cache.get(d);
        if (!list) {
            if (this.cache.size > 2000) this.cache.clear();
            list = words(this.all[d].text);
            this.cache.set(d, list);
        }
        return list;
    }

    /**
     * True if two first words differ only by a leading "and" (و) or "so" (ف).
     * Never true when that letter belongs to the word, as in وجد or فقراء.
     */
    private onlyJoins(a: string, rawA: string, p: number): boolean {
        const b = this.vocab[this.tok[p]];
        const [long, short] = a.length > b.length ? [a, b] : [b, a];
        if (long.length !== short.length + 1 || long.slice(1) !== short || short.length < 2) return false;
        if (short === 'كل') return (this.flag[p] & AND_EVERY) !== 0;
        if ((long[0] !== 'و' && long[0] !== 'ف') || OATH.has(long)) return false;
        let ok = this.joinable.get(long);
        if (ok === undefined) {
            ok = JOINED.has(long) || (short.length >= 3 && this.ids.has(short) && !BEFORE_ROOT.some((x) => this.ids.has(x + long)));
            this.joinable.set(long, ok);
        }
        return ok && !(long === a ? ownLetter(a, rawA) : this.flag[p] & OWN_LETTER);
    }

    /** The hadith has "not" just before word i. */
    private cutBefore(d: number, i: number): boolean {
        return i > 0 && (this.flag[this.off[d] + i] & CUT_BEFORE) !== 0;
    }

    /** The hadith goes on with "except" at word i, just after the quote. */
    private cutAfter(d: number, i: number): boolean {
        const p = this.off[d] + i;
        return i > 0 && p < this.off[d + 1] && (this.flag[p] & CUT_AFTER) !== 0;
    }

    private hasExtras(d: number, from: number, n: number, extra: Extra[]): boolean {
        const list = this.wordsOf(d).slice(from, from + n);
        const own = extras(this.all[d].text, list);
        return extra.every((x) => own.some((y) => y.at === x.at && y.text === x.text));
    }

    private findNotes(h: Hadith, list: Word[]): [number, number][] {
        const marks = NOTE[h.c];
        if (!marks) return [];
        const out: [number, number][] = [];
        for (let i = 0; i < list.length; i++) {
            const hit = marks.some((m) => m.split(' ').every((w, k) => list[i + k]?.w === w || (k === 0 && list[i].w === 'و' + w)));
            if (!hit) continue;
            let end = i + 1;
            while (end < list.length && !NEW_CHAIN.has(list[end].w)) end++;
            out.push([i, end]);
            i = end - 1;
        }
        return out;
    }

    /** Does the first word of the quote fit word j of hadith d? */
    private firstFits(first: { id: number; w: string; start: number; end: number }, quote: string, d: number) {
        const raw = quote.slice(first.start, first.end);
        const o = this.off[d];
        return (j: number): boolean =>
            this.tok[o + j] === first.id || (Math.abs(this.vocab[this.tok[o + j]].length - first.w.length) === 1 && this.onlyJoins(first.w, raw, o + j));
    }

    /** Fewest word edits between the whole quote and any part of hadith d. */
    private edits(id: Int32Array, first: { id: number; w: string; start: number; end: number }, quote: string, d: number): number {
        const o = this.off[d];
        const L = this.off[d + 1] - o;
        const fits = this.firstFits(first, quote, d);
        const row = new Int32Array(L + 1);
        for (let j = 0; j <= L; j++) row[j] = j < L && this.cutBefore(d, j) ? 1 : 0;
        for (let i = 0; i < id.length; i++) {
            let diag = row[0];
            row[0] = i + 1;
            const w = id[i];
            for (let j = 0; j < L; j++) {
                const up = row[j + 1];
                const eq = i === 0 ? fits(j) : this.tok[o + j] === w;
                let v = diag + (eq ? 0 : 1);
                if (up + 1 < v) v = up + 1;
                if (row[j] + 1 < v) v = row[j] + 1;
                row[j + 1] = v;
                diag = up;
            }
        }
        let min = id.length;
        for (let j = 0; j <= L; j++) {
            const v = row[j] + (j < L && this.cutAfter(d, j) ? 1 : 0);
            if (v < min) min = v;
        }
        return min;
    }

    /** Same edit count as edits(), with the steps. Ties go to pairs of words that look alike. */
    private align(toks: { id: number; w: string; q?: number; start: number; end: number }[], quote: string, d: number, n: number): Close {
        const EDIT = 1e6;
        const GAP = EDIT + 101;
        const o = this.off[d];
        const L = this.off[d + 1] - o;
        const fits = this.firstFits(toks[0], quote, d);
        const same = (i: number, j: number) => (i === 0 ? fits(j) : this.tok[o + j] === toks[i].id);
        const swap = (i: number, j: number) => EDIT + Math.round(100 * (1 - alike(toks[i].w, this.vocab[this.tok[o + j]])));
        const W = L + 1;
        const c = new Float64Array((n + 1) * W);
        for (let j = 0; j <= L; j++) c[j] = j < L && this.cutBefore(d, j) ? GAP : 0;
        for (let i = 1; i <= n; i++) {
            c[i * W] = c[(i - 1) * W] + GAP;
            for (let j = 1; j <= L; j++) {
                const v = c[(i - 1) * W + j - 1] + (same(i - 1, j - 1) ? 0 : toks[i - 1].w ? swap(i - 1, j - 1) : GAP);
                c[i * W + j] = Math.min(v, c[(i - 1) * W + j] + GAP, c[i * W + j - 1] + GAP);
            }
        }
        const tail = (j: number) => (j < L && this.cutAfter(d, j) ? GAP : 0);
        let j = 0;
        for (let k = 1; k <= L; k++) if (c[n * W + k] + tail(k) < c[n * W + j] + tail(j)) j = k;
        const edits = Math.floor((c[n * W + j] + tail(j)) / EDIT);

        const hl = this.wordsOf(d);
        const ops: Op[] = [];
        const qr = (i: number): Partial<Op> => ({ ...(toks[i].q === undefined ? {} : { q: toks[i].q }), quoteRange: [toks[i].start, toks[i].end] });
        const hr = (k: number): Partial<Op> => ({ h: k, textRange: [hl[k].start, hl[k].end] });
        if (tail(j)) ops.push({ op: 'missing', ...hr(j) });
        let i = n;
        while (i > 0) {
            const v = c[i * W + j];
            if (j > 0) {
                const s = same(i - 1, j - 1);
                if (v === c[(i - 1) * W + j - 1] + (s ? 0 : toks[i - 1].w ? swap(i - 1, j - 1) : GAP)) {
                    i--;
                    j--;
                    // At the start, "said" before the hadith is not a changed word.
                    if (!s && !ops.some((x) => x.op === 'same' && x.q! < i) && i === 0 && SAID.has(this.vocab[this.tok[o + j]])) ops.push({ op: 'added', ...qr(i) });
                    else ops.push({ op: s ? 'same' : 'changed', ...qr(i), ...hr(j) });
                    continue;
                }
                if (v === c[i * W + j - 1] + GAP) {
                    j--;
                    ops.push({ op: 'missing', ...hr(j) });
                    continue;
                }
            }
            i--;
            ops.push({ op: 'added', ...qr(i) });
        }
        if (j < L && this.cutBefore(d, j)) ops.push({ op: 'missing', ...hr(j - 1) });
        ops.reverse();
        const used = ops.filter((x) => x.textRange).map((x) => x.textRange!);
        return {
            hadith: this.all[d],
            score: 1 - edits / n,
            ops,
            start: used.length ? used[0][0] : 0,
            end: used.length ? used[used.length - 1][1] : 0,
        };
    }
}
