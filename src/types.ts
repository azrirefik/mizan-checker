/**
 * Represents a single verse (ayah) from the Quran
 */
export interface QuranVerse {
    /** Sequential verse number (1-6236) */
    id: number;
    /** Surah (chapter) number (1-114) */
    surah: number;
    /** Ayah (verse) number within the surah */
    ayah: number;
    /** Full Arabic text with diacritics (Uthmani script) */
    text: string;
    /** Simplified Arabic text without diacritics */
    textSimple: string;
    /**
     * The same verse in standard modern (imla'i) spelling, as AI models and
     * keyboards write it (Tanzil simple-clean text). Used for matching only.
     */
    textImlaei?: string;
    /** Page number in standard Uthmani mushaf */
    page: number;
    /** Juz (part) number (1-30) */
    juz: number;
    /** English translation (Saheeh International, via QuranEnc.com), word for word */
    translation?: string;
    /** The translation's own footnotes. Show them wherever you show `translation`. */
    translationNotes?: string;
}

/**
 * Represents a Surah (chapter) of the Quran
 */
export interface QuranSurah {
    /** Surah number (1-114) */
    number: number;
    /** Arabic name of the surah */
    name: string;
    /** English name of the surah */
    englishName: string;
    /** Number of verses in this surah */
    versesCount: number;
    /** Revelation type: 'Meccan' or 'Medinan' */
    revelationType: 'Meccan' | 'Medinan';
}

/**
 * Type of match found during validation
 */
export type MatchType =
    | 'exact'       // Perfect character-by-character match with diacritics
    | 'normalized'  // Match after removing diacritics
    | 'partial'     // Input is a substring of one or more verses
    | 'multi_verse' // Input covers multiple consecutive verses
    | 'muqattaat'   // Disjointed letters (al-huroof al-muqatta'at) opening surah(s)
    | 'none';       // No match found

/**
 * Segment of a multi-verse match
 */
export interface VerseSegment {
    /** Reference like "2:255" */
    reference: string;
    /** Surah number */
    surah: number;
    /** Ayah number */
    ayah: number;
    /** Display text of the matched verse */
    matchedText: string;
    /** True when the input has only a part of this verse */
    partial?: boolean;
    /** English translation (Saheeh International, via QuranEnc.com), word for word */
    translation?: string;
}

/**
 * Result of validating a potential Quran quote
 */
export interface ValidationResult {
    /** Whether a valid Quran verse was found */
    isValid: boolean;
    /** Type of match found */
    matchType: MatchType;
    /** The matched verse (if found) */
    matchedVerse?: QuranVerse;
    /** Reference string like "2:255" */
    reference?: string;
    /** English translation (Saheeh International, via QuranEnc.com), word for word */
    translation?: string;
    /** The normalized (stripped) input text that was checked */
    normalizedInput?: string;
    /** The expected normalized verse text (for comparison when invalid) */
    expectedNormalized?: string;
    /** Character index where the mismatch starts (-1 if no mismatch or different lengths) */
    mismatchIndex?: number;
    /** Suggestions if multiple possible matches exist */
    suggestions?: {
        verse: QuranVerse;
        reference: string;
    }[];
    /** Partial matches: list of verse references that contain the input as substring */
    partialMatches?: string[];
    /** Total count of partial matches */
    partialCount?: number;
    /** Segments matched in a multi-verse passthrough */
    multiVerse?: VerseSegment[];
    /** For multi_verse: words of the input that are not in the verses */
    unmatchedWords?: string[];
    /** For multi_verse: words of the verses that are left out of the input, or that stand where the input has another word */
    missingWords?: string[];
    /**
     * For multi_verse: true when the verses appear in this order in the Quran.
     * Verses stitched together from different places are never reported valid.
     */
    consecutive?: boolean;
    /** Surah numbers for muqatta'at (disjointed letters) match */
    muqattaatSurahs?: number[];
}

/**
 * Detection result for finding Quran quotes in text
 */
export interface DetectionResult {
    /** Whether potential Quran content was detected */
    detected: boolean;
    /** Extracted segments that appear to be Quran quotes */
    segments: {
        /** The detected text */
        text: string;
        /** Start position in original text */
        startIndex: number;
        /** End position in original text */
        endIndex: number;
        /** Validation result for this segment */
        validation?: ValidationResult;
    }[];
}

/**
 * Options for the validator
 */
export interface ValidatorOptions {
    /** Maximum number of suggestions to return (default: 3) */
    maxSuggestions?: number;
    /** Minimum text length to consider for detection (default: 10) */
    minDetectionLength?: number;
}

/**
 * Analysis of word-level fabrication in text
 */
export interface FabricationAnalysis {
    /** The normalized text that was analyzed */
    normalizedInput: string;
    /** Word-by-word breakdown */
    words: WordAnalysis[];
    /** Summary stats */
    stats: {
        totalWords: number;
        fabricatedWords: number;
        /** Ratio of fabricated words (0-1) */
        fabricatedRatio: number;
    };
}

/**
 * Analysis of a single word
 */
export interface WordAnalysis {
    /** The normalized word */
    word: string;
    /** True if this word doesn't exist anywhere in the Quran */
    isFabricated: boolean;
}

/**
 * One quote found in an AI answer, with its verdict
 */
export interface AnswerQuote {
    /** The quote as it appears in the answer */
    text: string;
    /** Start position in the answer */
    startIndex: number;
    /** End position in the answer */
    endIndex: number;
    /** Whether the quote is real Quran text, and where it is */
    validation: ValidationResult;
    /** The surah:ayah the answer gives for this quote, like "2:255" or "112:1-4" */
    citedReference?: string;
    /** Where that reference starts in the text, when it is only numbers ("2:255", and not "Al-Baqarah 2:255") */
    referenceIndex?: number;
    /**
     * - matches: the quote is in the cited verse(s)
     * - mismatch: the cited verse exists but does not contain this quote
     * - not_found: the cited verse does not exist
     * - none: no surah:ayah given
     */
    referenceCheck: 'matches' | 'mismatch' | 'not_found' | 'none';
    /** The number after a hadith source, like "1:1" in "Sahih al-Bukhari 1:1". It is not a surah:ayah, so no reference was checked for this quote. */
    hadithReference?: string;
    /** Uthmani text of the cited verse(s), when the reference exists */
    citedText?: string;
    /** Translation of the cited verse(s), when available */
    citedTranslation?: string;
    /** Footnotes of the cited translation, when it has any */
    citedTranslationNotes?: string;
}

/**
 * Result of checking a whole AI answer
 */
export interface AnswerCheck {
    /** Each quote found, in order */
    quotes: AnswerQuote[];
    /** Sentences in Arabic letters that are not a quote. They were not checked, and `allValid` says nothing about them. */
    unchecked: string[];
    /** True when there is at least one quote, every quote is real, and no reference is wrong or left unchecked */
    allValid: boolean;
}
