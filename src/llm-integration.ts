/**
 * LLM Integration Module
 *
 * Provides tools for integrating Quran validation into LLM pipelines:
 * 1. System prompts that instruct LLMs to tag Quran quotes
 * 2. Post-processors that validate and correct tagged quotes
 * 3. Scanners that detect untagged potential Quran content
 */

import { QuranValidator } from './validator';
import { cleanQuranInput, containsArabic, normalizeArabic } from './normalizer';
import type { AnswerQuote, FabricationAnalysis, QuranVerse } from './types';

/**
 * Result of processing LLM output for Quran validation
 */
export interface ProcessedOutput {
    /** The text with right verses in Uthmani spelling and wrong references fixed. A quote that is not valid stays in it. */
    correctedText: string;
    /**
     * True when every quote in `quotes` is real and has no wrong reference. Also true when
     * there is no quote to check. A quote that only got its spelling corrected is valid.
     */
    allValid: boolean;
    /** Details about each detected quote */
    quotes: QuoteAnalysis[];
    /** Warnings about potential issues */
    warnings: string[];
}

/**
 * Analysis of a single Quran quote
 */
export interface QuoteAnalysis {
    /** Original text from the LLM */
    original: string;
    /** Corrected text (if different) */
    corrected: string;
    /** Whether the words are in the Quran. Look at `referenceCheck` for the reference. */
    isValid: boolean;
    /** Where the words are (e.g., "2:255"). For a quote that is not valid, the reference the text gives. */
    reference?: string;
    /** The surah:ayah the text gives for this quote */
    citedReference?: string;
    /** Whether the quote is in the verse the text gives. See AnswerQuote. */
    referenceCheck: AnswerQuote['referenceCheck'];
    /** The number after a hadith source. The quote is given as a hadith, not as a verse. */
    hadithReference?: string;
    /** How this quote was detected: in a tag or with a reference, after words like "Allah says", or by its letters only */
    detectionMethod: 'tagged' | 'contextual' | 'fuzzy';
    /** Position in original text */
    startIndex: number;
    endIndex: number;
    /** Whether correction was applied */
    wasCorrected: boolean;
    /** Normalized input text for debugging */
    normalizedInput?: string;
    /** Expected normalized text when validation fails */
    expectedNormalized?: string;
    /** Word-level fabrication analysis (only for invalid quotes) */
    fabricationAnalysis?: FabricationAnalysis;
}

/**
 * Options for the LLM processor
 */
export interface LLMProcessorOptions {
    /** Put the Uthmani spelling and the right reference in `correctedText` (default: true) */
    autoCorrect?: boolean;
    /**
     * Also check Arabic text that has no tag, no reference and no words like "Allah says"
     * before it (default: true). Set it to false when your model answers in Arabic, or its
     * own sentences are checked as verses.
     */
    scanUntagged?: boolean;
    /** Tag format to look for (default: 'xml') */
    tagFormat?: 'xml' | 'markdown' | 'bracket';
}

/** Words right before a quote that say it is from the Quran */
const QURAN_CONTEXT =
    /(?:Allah\s+says?|God\s+says?|the\s+Quran\s+says?|in\s+the\s+Quran|Quranic\s+verse|verse\s+states?|ayah|ayat|surah|قال\s+الله(?:\s+تعالى)?|قال\s+تعالى|يقول\s+الله(?:\s+تعالى)?|في\s+القرآن(?:\s+الكريم)?|الآية|سورة)[\s:\-"\u201C\u201D\u00AB\uFD3E\uFD3F(]*$/i;

/**
 * System prompts for LLMs to properly format Quran quotes
 */
export const SYSTEM_PROMPTS = {
    /**
     * XML-style tagging (recommended)
     */
    xml: `When quoting verses from the Quran, you MUST use this exact format:
<quran ref="SURAH:AYAH">ARABIC_TEXT</quran>

For multiple consecutive verses, use a range:
<quran ref="SURAH:START-END">ARABIC_TEXT</quran>

Examples:
<quran ref="1:1">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</quran>
<quran ref="112:1-4">قُلْ هُوَ ٱللَّهُ أَحَدٌ ٱللَّهُ ٱلصَّمَدُ لَمْ يَلِدْ وَلَمْ يُولَدْ وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌۢ</quran>

Rules:
- Always include the reference (surah:ayah or surah:start-end for ranges)
- Use the exact Arabic text with full diacritics if possible
- Never paraphrase or partially quote without indication
- If unsure of exact wording, say "approximately" before the quote`,

    /**
     * Markdown-style tagging
     */
    markdown: `When quoting verses from the Quran, use this format:
\`\`\`quran ref="SURAH:AYAH"
ARABIC_TEXT
\`\`\`

For verse ranges, use:
\`\`\`quran ref="SURAH:START-END"
ARABIC_TEXT
\`\`\`

Example:
\`\`\`quran ref="112:1-4"
قُلْ هُوَ ٱللَّهُ أَحَدٌ ٱللَّهُ ٱلصَّمَدُ لَمْ يَلِدْ وَلَمْ يُولَدْ وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌۢ
\`\`\``,

    /**
     * Bracket-style tagging (simpler)
     */
    bracket: `When quoting Quran verses, use: [[Q:SURAH:AYAH|ARABIC_TEXT]]
For verse ranges: [[Q:SURAH:START-END|ARABIC_TEXT]]

Example: [[Q:1:1|بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ]]
Example range: [[Q:112:1-4|قُلْ هُوَ ٱللَّهُ أَحَدٌ ٱللَّهُ ٱلصَّمَدُ لَمْ يَلِدْ وَلَمْ يُولَدْ وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌۢ]]`,

    /**
     * Minimal instruction (for models that don't follow complex formats)
     */
    minimal: `Always cite Quran verses with their reference number in parentheses immediately after, like: "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ (1:1)" or for ranges "... (112:1-4)"`,
};

/** Group 1 has the reference, group 2 has the quote */
const TAG_PATTERNS = {
    xml: /<quran\b([^>]*)>([\s\S]*?)<\/quran>/gi,
    markdown: /```quran\b([^\n]*)\n([\s\S]*?)\n```/gi,
    bracket: /\[\[Q:([^|\]]*)\|([\s\S]*?)\]\]/gi,
};

const REFERENCE = /\d+\s*:\s*\d+(?:\s*-\s*\d+)?/g;
const MARKS = '"\\u201C\\u201D\\u00AB\\u00BB\\uFD3E\\uFD3F';
/** Arabic text in quotation marks or ornate brackets, on one line */
const MARKED = new RegExp(`[${MARKS}]([^${MARKS}\\n\\p{Script=Latin}]*)[${MARKS}]`, 'gu');
/** Where the sentence around a marked quote stops: another alphabet, a number, a new line or another mark */
const STOP = new RegExp(`(?!\\p{Script=Arabic})\\p{L}|\\p{N}|[\\n${MARKS}]`, 'u');
/** "Allah said:" in Arabic. The colon is needed, because verses have these words too (5:119). */
const LEAD_IN = new RegExp(
    `(?<![\\p{L}\\p{M}])[وف]?(?:قال|يقول|قوله|قول)(?:\\s+(?:الله|تعالى|عز وجل|سبحانه|وتعالى|في كتابه|الكريم|العزيز))+\\s*:`.replace(
        /[\u0621-\u064A](?![^[]*\])/g,
        '$&\\p{M}*'
    ),
    'gu'
);

const words = (text: string) => text.split(/\s+/).filter((w) => containsArabic(w));
const short = (text: string) => (text.length > 50 ? `${text.slice(0, 50)}...` : text);
/** Hide a part of the text and keep the length, so that positions stay the same */
const hide = (text: string, start: number, end: number) =>
    text.slice(0, start) + 'x'.repeat(end - start) + text.slice(end);

const BASMALA = normalizeArabic('بسم الله الرحمن الرحيم');
/** The Uthmani spelling of the third word normalizes to a longer form, so make both the same */
const startsWithBasmala = (text: string) => normalizeArabic(cleanQuranInput(text)).replace('الرحمان', 'الرحمن').startsWith(BASMALA);

/** Take the small letters (U+06E5, U+06E6) at the end of a verse into the quote. validateAnswer stops before them. */
const withSmallLetters = (quote: AnswerQuote, source: string): AnswerQuote => {
    const tail = source.slice(quote.endIndex).match(/^[\u06E5\u06E6][\u06E5\u06E6\p{M}]*/u)?.[0] ?? '';
    return { ...quote, text: quote.text + tail, endIndex: quote.endIndex + tail.length };
};

interface Edit {
    start: number;
    end: number;
    text: string;
}

/**
 * LLM Output Processor
 *
 * Processes LLM-generated text to validate and correct Quran quotes.
 *
 * @example
 * ```ts
 * const processor = new LLMProcessor();
 *
 * // Add system prompt to your LLM call
 * const systemPrompt = processor.getSystemPrompt();
 *
 * // Process the LLM response
 * const result = processor.process(llmResponse);
 *
 * if (result.allValid) {
 *   show(result.correctedText);
 * } else {
 *   // A quote is not in the Quran, or has a wrong reference. Do not show it as a verse.
 *   const wrong = ['mismatch', 'not_found'];
 *   console.log(result.quotes.filter(q => !q.isValid || wrong.includes(q.referenceCheck)));
 * }
 * ```
 */
export class LLMProcessor {
    private validator: QuranValidator;
    private options: Required<LLMProcessorOptions>;

    constructor(options: LLMProcessorOptions = {}) {
        this.validator = new QuranValidator();
        this.options = {
            autoCorrect: options.autoCorrect ?? true,
            scanUntagged: options.scanUntagged ?? true,
            tagFormat: options.tagFormat ?? 'xml',
        };
    }

    /**
     * Get the recommended system prompt for the configured tag format
     */
    getSystemPrompt(): string {
        return SYSTEM_PROMPTS[this.options.tagFormat];
    }

    /**
     * Process LLM output to validate and optionally correct Quran quotes.
     *
     * Each quote gets the same check as `QuranValidator.validateAnswer`. A quote that
     * fails is in `quotes`, and it makes `allValid` false. Arabic text that was not
     * checked is in `warnings`.
     *
     * @param text - The LLM-generated text
     * @returns Processed output with validation results
     */
    process(text: string): ProcessedOutput {
        const quotes: QuoteAnalysis[] = [];
        const warnings: string[] = [];
        const edits: Edit[] = [];
        const add = (quote: AnswerQuote, start: number, method: QuoteAnalysis['detectionMethod'], ref?: Edit) => {
            const { analysis, changes } = this.analyze(quote, start, method, ref);
            quotes.push(analysis);
            edits.push(...changes);
            const wrongRef = analysis.referenceCheck === 'mismatch' || analysis.referenceCheck === 'not_found';
            if (analysis.isValid && method === 'fuzzy') {
                warnings.push(`Untagged Quran quote detected: "${short(quote.text)}" (${analysis.reference})`);
            } else if (analysis.isValid && wrongRef && !changes.some((c) => c.text === analysis.reference)) {
                warnings.push(`"${short(quote.text)}" is in the Quran, but not at ${analysis.citedReference}. One place is ${analysis.reference}.`);
            }
        };

        // Step 1: quotes in tags. Then hide the tags, so that the rest is checked alone.
        let rest = text;
        for (const m of text.matchAll(TAG_PATTERNS[this.options.tagFormat])) {
            const end = m.index! + m[0].length;
            const textStart = m.index! + m[0].lastIndexOf(m[2], m[0].length - 1);
            const refMatch = [...m[1].matchAll(REFERENCE)][0];
            const ref = refMatch?.[0].replace(/\s/g, '');
            const found = this.check(m[2], ref).map((q) => withSmallLetters(q, m[2]));
            if (found.length === 0) {
                add({ text: m[2].trim(), startIndex: 0, endIndex: m[2].length, validation: { isValid: false, matchType: 'none' }, citedReference: ref, referenceCheck: 'none' }, textStart, 'tagged');
            }
            const refStart = refMatch ? text.indexOf(m[1], m.index!) + refMatch.index! : 0;
            const place = refMatch && found.length === 1 ? { start: refStart, end: refStart + refMatch[0].length, text: '' } : undefined;
            for (const q of found) add(q, textStart, 'tagged', place);
            rest = hide(rest, m.index!, end);
        }

        // Step 2: all other Arabic quotes.
        for (const m of rest.matchAll(LEAD_IN)) rest = hide(rest, m.index!, m.index! + m[0].length);
        const prose = this.findProse(rest);
        for (const [start, end] of prose) rest = hide(rest, start, end);
        const found = this.validator.validateAnswer(rest).quotes.map((q) => withSmallLetters(q, rest));
        const refs = [...rest.matchAll(REFERENCE)];
        const before = found.length > 0 && refs.length > 0 && refs[0].index! < found[0].startIndex;
        found.forEach((q, i) => {
            const context = QURAN_CONTEXT.test(text.slice(Math.max(0, q.startIndex - 60), q.startIndex));
            const method = q.citedReference ? 'tagged' : context ? 'contextual' : 'fuzzy';
            // One word with no reference is a term ("sabr means patience"), not a quote.
            if (method === 'fuzzy' && (!this.options.scanUntagged || words(q.text).length < 2)) return;
            // The reference is between this quote and its neighbour, on the side validateAnswer used.
            const lo = before ? (found[i - 1]?.endIndex ?? 0) : q.endIndex;
            const hi = before ? q.startIndex : (found[i + 1]?.startIndex ?? rest.length);
            const near = refs.filter((r) => r.index! >= lo && r.index! < hi && r[0].replace(/\s/g, '') === q.citedReference);
            const r = before ? near[near.length - 1] : near[0];
            add(q, 0, method, r && { start: r.index!, end: r.index! + r[0].length, text: '' });
        });
        if (this.options.scanUntagged) {
            for (const [start, end] of prose) {
                const part = text.slice(start, end).trim();
                if (words(part).length >= 3) warnings.push(`Arabic text outside the quotation marks was not checked as a verse: "${short(part)}"`);
            }
        }

        quotes.sort((a, b) => a.startIndex - b.startIndex);
        let correctedText = text;
        if (this.options.autoCorrect) {
            for (const e of edits.sort((a, b) => b.start - a.start)) {
                correctedText = correctedText.slice(0, e.start) + e.text + correctedText.slice(e.end);
            }
        }

        return {
            correctedText,
            allValid: quotes.every((q) => q.isValid && !q.hadithReference && (q.referenceCheck === 'matches' || q.referenceCheck === 'none')),
            quotes,
            warnings,
        };
    }

    /**
     * Validate a single quote without full processing
     */
    validateQuote(
        text: string,
        expectedRef?: string
    ): { isValid: boolean; correctText?: string; actualRef?: string } {
        const found = this.check(text, expectedRef);
        if (found.length !== 1 || !found[0].validation.isValid) return { isValid: false };
        const { analysis } = this.analyze(withSmallLetters(found[0], text), 0, 'tagged');
        const isValid = analysis.referenceCheck === 'matches' || analysis.referenceCheck === 'none';
        return {
            isValid,
            correctText: analysis.corrected !== analysis.original ? analysis.corrected : undefined,
            actualRef: analysis.reference,
        };
    }

    // Private methods

    /** Check the Arabic in one tag as one quote, against one reference. */
    private check(text: string, ref?: string): AnswerQuote[] {
        const cite = ref ? ` (${ref})` : '';
        const found = this.validator.validateAnswer(text.replace(/[\r\n]/g, ' ') + cite).quotes;
        if (found.length < 2) return found;
        // Arabic, a translation, and more Arabic: each part must be in the cited verse.
        return found.map((q) => ({ ...this.validator.validateAnswer(q.text + cite).quotes[0], startIndex: q.startIndex, endIndex: q.endIndex }));
    }

    /**
     * Arabic sentences around a quote that is in quotation marks. They are the
     * words of the model, so they are not a part of the verse.
     */
    private findProse(text: string): Array<[number, number]> {
        const out: Array<[number, number]> = [];
        const addPart = (start: number, end: number) => {
            if (containsArabic(text.slice(start, end))) out.push([start, end]);
        };
        for (const m of text.matchAll(MARKED)) {
            if (words(m[1]).length < 2) continue;
            let start = m.index!;
            while (start > 0 && !STOP.test(text[start - 1])) start--;
            addPart(start, m.index!);
            const after = m.index! + m[0].length;
            let end = after;
            while (end < text.length && !STOP.test(text[end])) end++;
            addPart(after, end);
        }
        return out;
    }

    private analyze(
        quote: AnswerQuote,
        offset: number,
        detectionMethod: QuoteAnalysis['detectionMethod'],
        refPlace?: Edit
    ): { analysis: QuoteAnalysis; changes: Edit[] } {
        const { validation: v, citedReference, citedText } = quote;
        // The Basmala comes before the first verse of other surahs, but it is not that verse.
        const onlyBasmala = v.isValid && v.matchType !== 'partial' && v.reference === '1:1';
        const referenceCheck = onlyBasmala && quote.referenceCheck === 'matches' && !citedReference!.startsWith('1:') ? 'mismatch' : quote.referenceCheck;
        const startIndex = quote.startIndex + offset;
        const endIndex = quote.endIndex + offset;
        const corrected = this.uthmaniText(quote) ?? quote.text;
        const changes: Edit[] = [];
        if (corrected !== quote.text) changes.push({ start: startIndex, end: endIndex, text: corrected });

        // A wrong reference is only replaced when the words are in one place.
        const places = Math.max(v.suggestions?.length ?? 0, v.partialCount ?? 0, v.muqattaatSurahs?.length ?? 0);
        const wrongRef = referenceCheck === 'mismatch' || referenceCheck === 'not_found';
        if (v.isValid && wrongRef && places < 2 && v.reference && refPlace) {
            changes.push({ ...refPlace, text: v.reference });
        }

        const analysis: QuoteAnalysis = {
            original: quote.text,
            corrected,
            isValid: v.isValid,
            reference: v.isValid && referenceCheck !== 'matches' ? v.reference : citedReference,
            citedReference,
            referenceCheck,
            hadithReference: quote.hadithReference,
            detectionMethod,
            startIndex,
            endIndex,
            wasCorrected: changes.length > 0,
            normalizedInput: v.normalizedInput,
        };
        if (!v.isValid) {
            analysis.expectedNormalized = citedText && normalizeArabic(citedText);
            analysis.fabricationAnalysis = this.validator.analyzeFabrication(quote.text);
        }
        return { analysis, changes };
    }

    /** The Uthmani text for a quote that is one whole verse in another spelling. The Basmala stays when the quote has it, and is never added. */
    private uthmaniText({ text, validation: v, referenceCheck, citedText }: AnswerQuote): string | undefined {
        if (!v.isValid || !v.matchedVerse || (v.matchType !== 'exact' && v.matchType !== 'normalized')) return undefined;
        const verse = v.matchedVerse as QuranVerse & { displayText?: string };
        // The data has the Basmala before the first verse of a surah. In 95:1 and 97:1 it has one more mark,
        // so the validator does not take it off. The Basmala is four words.
        const body = (t: string) => (`${verse.surah}:${verse.ayah}` !== '1:1' && startsWithBasmala(t) ? t.split(' ').slice(4).join(' ') : t);
        const own = body(verse.displayText || verse.text);
        const cited = citedText && body(citedText);
        const basmala = startsWithBasmala(text) && !startsWithBasmala(own) ? `${this.validator.getVerse(1, 1)!.text} ` : '';
        // Verses that repeat can have small differences in their marks, so use the cited one.
        const best = referenceCheck === 'matches' && cited && normalizeArabic(cited) === normalizeArabic(own) ? cited : own;
        // The signs for a section (U+06DE) and a prostration (U+06E9) are outside the quote, so they would be doubled.
        const uthmani = basmala + best.replace(/^[\u06DE\s]+|[\u06E9\s]+$/g, '');
        // The same marks in another order look the same, so that is not a correction.
        // That one more mark in the Basmala (a shadda on the first letter) is fine too.
        const same = (t: string) => t.normalize('NFC').replace(/^\u0628\u0650\u0651/, '\u0628\u0650');
        return same(uthmani) === same(text) ? undefined : uthmani;
    }
}

/**
 * Create an LLM processor instance
 */
export function createLLMProcessor(
    options?: LLMProcessorOptions
): LLMProcessor {
    return new LLMProcessor(options);
}

/**
 * Quick validation of a complete LLM response
 *
 * @param text - LLM output to validate
 * @returns Simple validation result
 */
export function quickValidate(text: string): {
    hasQuranContent: boolean;
    allValid: boolean;
    issues: string[];
} {
    const processor = new LLMProcessor({ autoCorrect: false });
    const result = processor.process(text);

    const problem = (q: QuoteAnalysis) => {
        if (!q.isValid) return 'is not in the Quran';
        if (q.referenceCheck === 'mismatch' || q.referenceCheck === 'not_found') return `is not at ${q.citedReference} (should be ${q.reference})`;
        return q.wasCorrected ? `is imprecise (should be ${q.reference})` : undefined;
    };

    return {
        // Arabic text that is not in the Quran, and that nothing calls a verse, is not Quran content.
        hasQuranContent: result.quotes.some((q) => q.isValid || q.detectionMethod !== 'fuzzy'),
        allValid: result.allValid,
        issues: [
            ...result.quotes.flatMap((q) => (problem(q) ? [`Quote "${short(q.original)}" ${problem(q)}`] : [])),
            ...result.warnings,
        ],
    };
}
