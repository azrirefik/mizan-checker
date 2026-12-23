import { QuranValidator } from '../validator';
import { cleanQuranInput } from '../normalizer';

/** Letters looked at from each end of a text. */
const EDGE = 16;

/**
 * A rough form of a text: fewer letters than the Quran engine compares, no
 * spaces, no marks. Texts that are equal to the engine are always equal here.
 */
const rough = (text: string): string =>
    cleanQuranInput(text)
        .replace(/[\s\u0621-\u0623\u0625\u0627\u0640\u064B-\u065F\u0670\u0671\u06D6-\u06ED]/g, '')
        .replace(/[\u0649\u0626]/g, '\u064A')
        .replace(/\u0629/g, '\u0647')
        .replace(/\u0624/g, '\u0648');

/**
 * Says if a text is a Quran verse, with the same answer as the Quran module.
 * The engine takes up to 160 ms for a text that is not a verse, so a quick look
 * comes first. It is safe because the engine only accepts two things:
 * - a part of one verse. Then every piece of the text is in that verse.
 * - whole verses, one after another. Then the text starts and ends with a verse:
 *   a long one, which holds the first or last letters, or a short one, whole.
 * If neither end fits, the text cannot be a verse and the engine is not asked.
 */
export function verseChecker(quran: QuranValidator = new QuranValidator()): ((text: string) => boolean) & { maybe(text: string): boolean } {
    const keys = [...new Set([...quran['normalizedVerseMap'].keys()].map(rough))];
    const all = keys.join('|');
    const short = keys.filter((k) => k && k.length < EDGE);
    const known = new Map<string, boolean>();

    const maybe = (text: string): boolean => {
        const t = rough(text);
        const fits = (edge: string, whole: (k: string) => boolean) => all.includes(edge) || short.some(whole);
        return fits(t.slice(0, EDGE), (k) => t.startsWith(k)) && fits(t.slice(-EDGE), (k) => t.endsWith(k));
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
