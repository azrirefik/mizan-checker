/**
 * A rough root form: without joined "and", "the", "with", and common endings. Only
 * used to ask if a book has a hadith in other words. It never proves a match.
 */
export function stem(w: string): string {
    let s = w
        .replace(/^[وف](?=.{2})/, '')
        .replace(/^(?:بال|كال|لل|ال)(?=.{2})/, '')
        .replace(/^[بلك](?=.{3})/, '');
    s = s.replace(/(?:هما|هم|ها|نا|كم|ون|ين|ات|وا|ه|ي|ا|ك)$/, (m) => (s.length - m.length >= 3 ? '' : m));
    return s.replace(/^[يتنا](?=.{3})/, '');
}

/** What the words of a quote are worth. Rare words count more. */
export interface Weights {
    /** Stem to its place in `value` */
    ids: Map<string, number>;
    /** The same for the number of a word in the index */
    of: Map<number, number>;
    value: number[];
    total: number;
    /** Words in the quote */
    size: number;
}

/**
 * The largest share of the quote, 0 to 1, that stands in one stretch of about
 * twice its length. `at` gives the place in weights.value of word i, or undefined.
 */
export function bestShare(w: Weights, n: number, at: (i: number) => number | undefined): number {
    const span = w.size * 2 + 6;
    const seen = new Int32Array(w.value.length);
    let sum = 0;
    let best = 0;
    for (let i = 0; i < n; i++) {
        const a = at(i);
        if (a !== undefined && ++seen[a] === 1) sum += w.value[a];
        const b = i >= span ? at(i - span) : undefined;
        if (b !== undefined && --seen[b] === 0) sum -= w.value[b];
        if (sum > best) best = sum;
    }
    return w.total ? best / w.total : 0;
}
