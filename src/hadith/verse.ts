import { QuranValidator, spellingKey, verseLookupKey } from '../validator';
import { cleanQuranInput } from '../normalizer';

/** Letters looked at from each end of a text. */
const EDGE = 16;

/** Fewer letters than the Quran engine compares. Texts that are equal to the engine are always equal here. */
const rough = (key: string): string => key.replace(/[\s\u0621\u0627]/g, '');

/**
 * Says if a text is a Quran verse, with the same answer as the Quran module.
 * The engine takes up to 160 ms for a text that is not a verse, so a quick look
 * comes first. It is safe because the engine only accepts two things:
 * - an unbroken run of words in one surah. Then its first and last letters are in that surah.
 * - whole verses, one after another. Then the text starts and ends with a verse:
 *   a long one, which holds the first or last letters, or a short one, whole.
 * If neither end fits, the text cannot be a verse and the engine is not asked.
 */
export function verseChecker(quran: QuranValidator = new QuranValidator()): ((text: string) => boolean) & { maybe(text: string): boolean } {
    const keys = [...new Set([...quran['normalizedVerseMap'].keys()].map(rough))];
    const all = [...keys, ...quran['surahLetters'].map((s) => rough(s.letters))].join('|');
    const short = keys.filter((k) => k && k.length < EDGE);
    const known = new Map<string, boolean>();

    const maybe = (text: string): boolean => {
        const clean = cleanQuranInput(text);
        const fits = (edge: string, whole: (k: string) => boolean) => all.includes(edge) || short.some(whole);
        return [verseLookupKey(clean), spellingKey(clean)]
            .map(rough)
            .some((t) => fits(t.slice(0, EDGE), (k) => t.startsWith(k)) && fits(t.slice(-EDGE), (k) => t.endsWith(k)));
    };
    const isVerse = (text: string): boolean => {
        let yes = known.get(text);
        if (yes === undefined) {
            yes = maybe(text) && quran.validate(text).isValid;
            if (known.size > 500) known.clear();
            known.set(text, yes);
        }
        return yes;
    };
    return Object.assign(isVerse, { maybe });
}
