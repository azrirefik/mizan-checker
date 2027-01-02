import { normalize, type NormalizeOptions } from 'arabic-text-normalizer';

// Re-export the library's options type
export type { NormalizeOptions };

// Bidi / zero-width control characters often present in pasted text
const BIDI_CONTROLS = /[\u200c\u200d\u200e\u200f\u061c]/g;

// Zero-width and direction marks: deleted outright so they never split a word.
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u061c]/g;

// Everything that can appear in Quran text: Arabic letters, harakat, dagger
// alef, alef wasla, extended letters and Quranic annotation marks. Anything
// else (digits in any script, ayah brackets, the end-of-ayah sign, rub el
// hizb, sajdah sign, punctuation, quotes, Latin text) becomes a space.
const NON_QURAN_CHARS =
    /[^\u0621-\u063A\u0640-\u065F\u066E\u066F\u0670-\u06D3\u06D5-\u06DC\u06DF-\u06E8\u06EA-\u06EF\u06FA-\u06FC\u0750-\u077F\u08A0-\u08FF\s]/g;

/**
 * Clean pasted input before any lookup: drops ayah numbers (١٢٣, ۱۲۳, 123),
 * ayah brackets ﴿ ﴾, the ۝ end-of-ayah sign, punctuation, quotes and any
 * non-Arabic text, and maps Persian ی and ک to Arabic ي and ك.
 *
 * The Quran text itself never contains any of these, so removing them cannot
 * turn a fabricated passage into a match.
 *
 * @example
 * cleanQuranInput('«قُلْ هُوَ ٱللَّهُ أَحَدٌ ﴿١﴾»') // 'قُلْ هُوَ ٱللَّهُ أَحَدٌ'
 */
export function cleanQuranInput(text: string): string {
    return text
        .normalize('NFKC')
        .replace(INVISIBLE, '')
        .replace(/\u06CC/g, '\u064A')
        .replace(/\u06A9/g, '\u0643')
        .replace(NON_QURAN_CHARS, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Normalize Arabic text for comparison
 *
 * Uses arabic-text-normalizer for core normalization, with additional
 * NFKC decomposition and bidi control stripping.
 *
 * @param text - The Arabic text to normalize
 * @param options - Normalization options (passed to arabic-text-normalizer)
 * @returns Normalized text
 *
 * @example
 * ```ts
 * normalizeArabic("بِسْمِ اللَّهِ") // returns "بسم الله"
 * normalizeArabic("الرَّحْمَٰنِ") // returns "الرحمان"
 * ```
 */
export function normalizeArabic(
    text: string,
    options?: NormalizeOptions
): string {
    // NFKC decomposes presentation forms (e.g., ﷲ → الله) before normalization
    let result = text.normalize('NFKC');

    // Strip bidi and zero-width controls that affect equality but not content
    result = result.replace(BIDI_CONTROLS, '');

    return normalize(result, options);
}

/**
 * Remove only diacritics (tashkeel) from Arabic text
 *
 * This preserves the base letters but removes vowel marks,
 * shadda, sukun, and other diacritical marks.
 *
 * @param text - The Arabic text
 * @returns Text without diacritics
 *
 * @example
 * ```ts
 * removeDiacritics("السَّلَامُ عَلَيْكُمُ") // returns "السلام عليكم"
 * ```
 */
export function removeDiacritics(text: string): string {
    return normalize(text, {
        diacritics: true,
        markers: false,
        verseNumbers: false,
        tatweel: false,
        smallLetters: false,
        punctuation: false,
        collapseWhitespace: false,
    });
}

/**
 * Check if text contains Arabic characters
 *
 * @param text - The text to check
 * @returns True if text contains Arabic characters
 */
export function containsArabic(text: string): boolean {
    return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(
        text
    );
}

/**
 * Extract Arabic text segments from mixed text
 *
 * @param text - Text that may contain Arabic and non-Arabic content
 * @returns Array of Arabic text segments with their positions
 */
export function extractArabicSegments(
    text: string
): { text: string; startIndex: number; endIndex: number }[] {
    const segments: { text: string; startIndex: number; endIndex: number }[] = [];

    const arabicPattern =
        /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF][\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\s]*/g;

    let match;
    while ((match = arabicPattern.exec(text)) !== null) {
        const segment = match[0].trim();
        if (segment.length > 0) {
            segments.push({
                text: segment,
                startIndex: match.index,
                endIndex: match.index + match[0].length,
            });
        }
    }

    return segments;
}

/**
 * Calculate similarity between two strings using Levenshtein distance
 *
 * @param str1 - First string
 * @param str2 - Second string
 * @returns Similarity score between 0 and 1 (1 = identical)
 */
export function calculateSimilarity(str1: string, str2: string): number {
    if (str1 === str2) return 1;
    if (str1.length === 0 || str2.length === 0) return 0;

    const distance = levenshteinDistance(str1, str2);
    const maxLength = Math.max(str1.length, str2.length);

    return 1 - distance / maxLength;
}

function levenshteinDistance(str1: string, str2: string): number {
    const m = str1.length;
    const n = str2.length;

    const dp: number[][] = Array(m + 1)
        .fill(null)
        .map(() => Array(n + 1).fill(0));

    for (let i = 0; i <= m; i++) {
        dp[i][0] = i;
    }

    for (let j = 0; j <= n; j++) {
        dp[0][j] = j;
    }

    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            if (str1[i - 1] === str2[j - 1]) {
                dp[i][j] = dp[i - 1][j - 1];
            } else {
                dp[i][j] = Math.min(
                    dp[i - 1][j] + 1,
                    dp[i][j - 1] + 1,
                    dp[i - 1][j - 1] + 1
                );
            }
        }
    }

    return dp[m][n];
}

/**
 * Find differences between two strings
 *
 * @param input - The input string
 * @param correct - The correct string
 * @returns Array of differences with positions
 */
export function findDifferences(
    input: string,
    correct: string
): { input: string; correct: string; position: number }[] {
    const differences: { input: string; correct: string; position: number }[] =
        [];

    const minLength = Math.min(input.length, correct.length);
    let diffStart = -1;
    let inputChunk = '';
    let correctChunk = '';

    for (let i = 0; i < minLength; i++) {
        if (input[i] !== correct[i]) {
            if (diffStart === -1) {
                diffStart = i;
            }
            inputChunk += input[i];
            correctChunk += correct[i];
        } else if (diffStart !== -1) {
            differences.push({
                input: inputChunk,
                correct: correctChunk,
                position: diffStart,
            });
            diffStart = -1;
            inputChunk = '';
            correctChunk = '';
        }
    }

    if (diffStart !== -1 || input.length !== correct.length) {
        if (diffStart === -1) {
            diffStart = minLength;
        }
        inputChunk += input.slice(diffStart !== -1 ? diffStart + inputChunk.length : minLength);
        correctChunk += correct.slice(diffStart !== -1 ? diffStart + correctChunk.length : minLength);

        if (inputChunk || correctChunk) {
            differences.push({
                input: inputChunk || '(missing)',
                correct: correctChunk || '(extra)',
                position: diffStart,
            });
        }
    }

    return differences;
}

// Other languages that use Arabic letters, such as Urdu and Jawi. An answer in Urdu has its translation in the same letters
// as the verse, and that translation is not a quote. Letters that an Urdu or Persian keyboard types in Arabic text do not count.
const NOT_ARABIC = /[\u0679\u067E\u0681\u0685\u0686\u0688\u0689\u0691\u0693\u0696\u0698\u069A\u06A0\u06A4\u06AD\u06AF\u06BA\u06BC\u06BD\u06CB\u06CE\u06CF\u06D0\u06D2\u0762]/;
const COMMON_WORDS = new Set('\u0627\u0633\u062A \u0631\u0627 \u06A9\u0647 \u0627\u0632 \u0628\u0627 \u0628\u0631\u0627\u06CC \u0645\u06CC \u0627\u0648\u0631 \u06A9\u0627 \u06A9\u0648 \u06CC\u06C1 \u0648\u06C1 \u06A9\u06C1 \u0646\u06C1'.split(' '));
// In such a sentence, these words and letters show where it starts and ends. Alone they say nothing, because they are also in Arabic text.
const MAY_BE_OTHER = /[\u06CC\u06A9\u06C1\u06C3]|^(?:\u062F\u0627\u0646|\u0627\u064A\u062A|\u0627\u064A\u0646|\u0645\u0647\u0627|\u0627\u062F|\u062F\u0627\u0644\u0645|\u062A\u064A\u062F\u0642)$/;
const isOtherWord = (w: string): boolean => NOT_ARABIC.test(w) || COMMON_WORDS.has(w);
/** Is this text in another language that uses Arabic letters? */
export function isOtherLanguage(text: string): boolean {
    return mostlyOther(text.split(/[^\p{L}\p{M}]+/u).filter(Boolean));
}
/** A quarter of the words, and 2 words or more. One such word in a verse is a mistake in the verse. */
function mostlyOther(all: string[], least = all.length > 2 ? 2 : 1): boolean {
    const words = all.filter((w) => /[\u0620-\u064A\u066E-\u06D3\u0750-\u077F]/.test(w));
    return words.filter(isOtherWord).length >= Math.max(least, words.length * 0.25) && words.some((w) => NOT_ARABIC.test(w));
}
/** The sentences in another language that uses Arabic letters. A verse right before or after one is not a part of it. */
export function otherLanguages(text: string, isVerse: (part: string) => boolean): Array<{ start: number; end: number }> {
    return [...text.matchAll(/(?:(?!\s[-\u2013\u2014]\s)[^\n"\u201C-\u201E\u00AB\u00BB{}\uFD3E\uFD3F\u06D4.!?\u061F:()[\]])+/g)].flatMap((m) => {
        const list = [...m[0].matchAll(/[\p{L}\p{M}\p{Cf}]+/gu)].map((w) => ({ start: m.index! + w.index!, end: m.index! + w.index! + w[0].length }));
        const all = list.map((w) => text.slice(w.start, w.end));
        // No verse starts with "\u062F\u0627\u0646", which is "and" in Jawi.
        const sure = all.map((w, i) => isOtherWord(w) || (i === 0 && w === '\u062F\u0627\u0646'));
        if (!sure.includes(true)) return [];
        const maybe = all.map((w, i) => sure[i] || MAY_BE_OTHER.test(w));
        const verse = (a: number, b: number) => b > a && isVerse(text.slice(list[a].start, list[b].end));
        // Three words or more with no such letter are also text of their own. That can be a verse with a mistake.
        const first = [sure, maybe].map((x) => x.indexOf(true)).find((n, i) => verse(0, n - 1) || (i > 0 && n > 2)) ?? 0;
        const last = [sure, maybe].map((x) => x.lastIndexOf(true)).find((n, i) => verse(n + 1, list.length - 1) || (i > 0 && list.length - n > 3)) ?? list.length - 1;
        return mostlyOther(all.slice(first, last + 1), all.length > 2 ? 2 : 1) ? [{ start: list[first].start, end: list[last].end }] : [];
    });
}
