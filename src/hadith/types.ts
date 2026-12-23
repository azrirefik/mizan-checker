export type Collection = 'hadeethenc' | 'bukhari' | 'muslim' | 'abudawud' | 'tirmidhi' | 'nasai' | 'ibnmajah';

/** partial: covers only the chain, only a companion's words, or only part of the text */
export type GradeClass = 'sound' | 'good' | 'weak' | 'fabricated' | 'partial' | 'other';

export interface Grade {
    /** Who gave the grade, as the source names them */
    by: string;
    /** The grade in the source's own words. Never shortened. */
    text: string;
    cls: GradeClass;
}

export interface Hadith {
    /** Collection */
    c: Collection;
    /** Number in the collection, as people look it up. For HadeethEnc, its id. */
    n: string;
    /** The source's own text, unchanged */
    text: string;
    /** Grades we may show. Empty unless gradeState is 'source' or 'confirmed'. */
    grades: Grade[];
    /**
     * - source: HadeethEnc's own grade
     * - collection: in Bukhari or Muslim, which scholars accept as sound
     * - intro: in the introduction of Sahih Muslim, which has a lower status
     * - confirmed: two sources agree on the grade
     * - unconfirmed: only one source has the grade, or sources conflict
     * - none: no source has a grade
     */
    gradeState: 'source' | 'collection' | 'intro' | 'confirmed' | 'unconfirmed' | 'none';
    /** Sources agree on weak or not weak, but not on the level (sahih or hasan, weak or fabricated) */
    levelDiffers?: true;
    /**
     * Another scholar in the same source grades this hadith the other way. This says how.
     * We have only one source for that grade, so it is not shown.
     */
    othersDiffer?: 'weak' | 'not weak';
    /** Ranges of words(text) that no other text confirms, as [start, end) */
    unconfirmed: [number, number][];
    /** HadeethEnc's source line, such as "Agreed upon", unchanged */
    attribution?: string;
}
