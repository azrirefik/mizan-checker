import { rank } from './index';
import type { Collection, Grade, GradeClass, Hadith } from './types';

export interface GradeLine {
    by: string;
    /** The grade in the source's own words */
    text: string;
    /** Plain meaning. Empty when we cannot put the grade in one word. */
    meaning: string;
    /** Which hadith this grade belongs to, such as "Sunan Abu Dawud, no. 12" */
    source: string;
    /** Only when several hadiths are listed, where a note must say which grade it is about */
    note?: string;
}

export interface GradeView {
    colour: 'green' | 'amber' | 'red' | 'neutral';
    title: string;
    lines: GradeLine[];
    notes: string[];
}

export const COLLECTION_NAMES: Record<Collection, string> = {
    hadeethenc: 'HadeethEnc',
    bukhari: 'Sahih al-Bukhari',
    muslim: 'Sahih Muslim',
    abudawud: 'Sunan Abu Dawud',
    tirmidhi: "Jami' at-Tirmidhi",
    nasai: "Sunan an-Nasa'i",
    ibnmajah: 'Sunan Ibn Majah',
};

export const GRADE_TEXT = {
    accepted: 'Scholars accept this collection as sound.',
    intro: 'In the introduction of Sahih Muslim. Its hadiths do not have the status of the main book.',
    unconfirmed: 'We could not confirm a grade for this hadith.',
    none: 'We do not have a grade for this hadith.',
    whole: 'Read the whole grade',
    scholars: 'Scholars differ',
    sources: 'Sources differ',
    sourcesNote: 'The same wording is in more than one hadith, and their grades are not the same.',
    more: (n: number) => `${n} more ${n === 1 ? 'grade is' : 'grades are'} not in this list. See them under Also found in.`,
    othersWeak: 'At least one other scholar grades it weak.',
    othersAccept: 'At least one other scholar grades it as accepted, not weak.',
    othersHidden: 'We have only one source for that grade, so we do not show it.',
    alsoDiffer: 'The same words are also in another narration that scholars grade differently. See it under Also found in.',
    alsoPartial: 'The same words are also in another narration with a different kind of grade. See it under Also found in.',
    alsoIn: (grade: string) => `The same words are also in another narration that is graded ${grade}. See it under Also found in.`,
    common: (n: number) => `These words are in ${n.toLocaleString('en')} hadiths, and their grades are not all the same.`,
    commonUngraded: (n: number) => `These words are in ${n.toLocaleString('en')} hadiths, and we could not confirm a grade for all of them.`,
    commonMore: (n: number) => `There ${n === 1 ? 'is' : 'are'} ${n.toLocaleString('en')} more under Also found in.`,
    commonPart: 'If this is only part of a hadith, paste more of it.',
    levelAccepted: "Two separate records of this scholar's grades agree that the hadith is accepted. They do not agree on the level, sahih or hasan.",
    levelWeak: "Two separate records of this scholar's grades agree that the hadith is weak. One of them uses a stronger word.",
    original: 'Grade of the original hadith, not of the text you pasted',
};

const MEANING: Record<GradeClass, string> = {
    sound: 'sound',
    good: 'good',
    weak: 'weak',
    fabricated: 'fabricated',
    partial: 'covers only a part of the hadith or its chain',
    other: '',
};
/**
 * Grades of class "partial" that are about something else than a part of the
 * text or its chain, by their exact words. review-data.test.ts checks this list
 * against every grade in the data.
 */
const OPINION = "a named scholar's opinion, quoted by the source";
const COMPANION = 'the words of a companion or a later person, not of the Prophet';
export const PARTIAL_MEANING: Record<string, string> = {
    'صححه الحافظ ابن حجر': OPINION,
    'قال الترمذي: حديث حسن': OPINION,
    'قال النووي: بإسناد حسن': OPINION,
    'قال النووي: حديث حسن': OPINION,
    'قال النووي: حديث صحيح': OPINION,
    'قال الهيثمي في مجمع الزوائد: رجاله رجال الصحيح': OPINION,
    'نقل الألباني تصحيحه عن ابن تيمية ولم يتعقبه': OPINION,
    'صحيح.\nملحوظة: لم نجد له حكما للألباني، ولكن قال ابن حجر: (سنده قوي). وقال سليمان آل الشيخ: (وسنده جيد).\nالعجاب في بيان الأسباب (ص 51)، تيسير العزيز الحميد (ص587)': OPINION,
    'Sahih Muquf': COMPANION,
    'Daif Muquf': COMPANION,
    'Sahih Maqtu': COMPANION,
    'Hasan Maqtu': COMPANION,
    'Daif Maqtu': COMPANION,
    'Sahih Isnaad Maqtu': COMPANION,
    'صحيح موقوفاً على علي -رضي الله عنه': COMPANION,
    'صحيح موقوفًا على أبي بكر الصديق -رضي الله عنه': COMPANION,
    'صحيح موقوفًا على ابن عباس -رضي الله عنهما': COMPANION,
    'صحيح وهو موقوف هلى أنس بن مالك': COMPANION,
    'الآثار صحيحة.\nتنبيه:\nأثر عمر صححه الألباني -رحمه الله-.\nوأما أثر حفصة؛ فصححه الإمام محمد بن عبد الوهاب -رحمه الله-.\nوأما أثر جُنْدُب؛ فصححه الإمام محمد بن عبد الوهاب -رحمه الله-، والألباني': COMPANION,
    // Two hadiths in one grade, one of them a companion's. No short meaning is true for both.
    'صحيحان، والحديث الأول موقوف على أبي هريرة، والثاني مرفوع': '',
};
const meaningOf = (g: Grade) => (g.cls === 'partial' ? PARTIAL_MEANING[g.text.replace(/\r\n?/g, '\n').trim()] : undefined) ?? MEANING[g.cls];

const COLOUR = { sound: 'green', good: 'green', weak: 'amber', fabricated: 'red', partial: 'neutral', other: 'neutral' } as const;

export const sourceName = (h: Hadith) => `${COLLECTION_NAMES[h.c]}, no. ${h.n}`;

const shown = (h: Hadith) => h.gradeState === 'source' || h.gradeState === 'confirmed';
const isOk = (g: Grade) => g.cls === 'sound' || g.cls === 'good';
const isWeak = (g: Grade) => g.cls === 'weak' || g.cls === 'fabricated';
const line = (h: Hadith, g: Grade): GradeLine => ({ by: g.by, text: g.text, meaning: meaningOf(g), source: sourceName(h) });

/** Two copies of the same scholar's grades can agree on weak or not weak, but use another level. */
function levelNote(h: Hadith): string | undefined {
    if (!h.levelDiffers || !h.grades.length) return undefined;
    return h.grades.some(isWeak) ? GRADE_TEXT.levelWeak : GRADE_TEXT.levelAccepted;
}

/** Another scholar grades it the other way. We cannot show that grade, but we must say so. */
function othersNote(h: Hadith): string[] {
    if (!h.othersDiffer || !shown(h) || !h.grades.length) return [];
    return [h.othersDiffer === 'weak' ? GRADE_TEXT.othersWeak : GRADE_TEXT.othersAccept, GRADE_TEXT.othersHidden];
}

function one(h: Hadith): GradeView {
    if (h.gradeState === 'collection')
        return { colour: 'green', title: `In ${COLLECTION_NAMES[h.c]}. ${GRADE_TEXT.accepted}`, lines: [], notes: [] };
    if (h.gradeState === 'intro') return { colour: 'neutral', title: GRADE_TEXT.intro, lines: [], notes: [] };
    if (h.gradeState === 'unconfirmed') return { colour: 'neutral', title: GRADE_TEXT.unconfirmed, lines: [], notes: [] };
    if (!shown(h) || !h.grades.length) return { colour: 'neutral', title: GRADE_TEXT.none, lines: [], notes: [] };

    const lines = h.grades.map((g) => line(h, g));
    const level = levelNote(h);
    const others = othersNote(h);
    const notes = [...(level ? [level] : []), ...others];
    if (others.length || (h.grades.some(isOk) && h.grades.some(isWeak))) return { colour: 'amber', title: GRADE_TEXT.scholars, lines, notes };
    if (h.grades.some((g) => g.cls === 'partial' || g.cls === 'other')) return { colour: 'neutral', title: GRADE_TEXT.whole, lines, notes };
    // All on the same side. Name the lower grade, so nothing is oversold.
    const order: GradeClass[] = ['fabricated', 'weak', 'good', 'sound'];
    const cls = order.find((c) => h.grades.some((g) => g.cls === c))!;
    return { colour: COLOUR[cls], title: `Graded ${MEANING[cls]} by ${[...new Set(h.grades.map((g) => g.by))].join(' and ')}`, lines, notes };
}

/** Most grades listed when there is more than one hadith. */
export const MAX_LINES = 6;
/** A quote of fewer words than this, in more hadiths than COMMON_IN, is a common phrase. */
const COMMON_WORDS = 6;
const COMMON_IN = 5;

const accepted = (h: Hadith) => h.gradeState === 'collection' || (shown(h) && h.grades.length > 0 && h.grades.every(isOk) && !h.othersDiffer);
const hasWeak = (h: Hadith) => shown(h) && h.grades.some(isWeak);

/** One line for each hadith that has a grade or is in Bukhari or Muslim, at most MAX_LINES. */
function listGrades(all: Hadith[]): { lines: GradeLine[]; total: number } {
    const lines = all.flatMap((x) => {
        if (x.gradeState === 'collection')
            return [{ weak: false, l: { by: COLLECTION_NAMES[x.c], text: GRADE_TEXT.accepted, meaning: '', source: sourceName(x) } as GradeLine }];
        const note = [levelNote(x), ...othersNote(x)].filter(Boolean).join(' ');
        return shown(x) ? x.grades.map((g) => ({ weak: isWeak(g), l: { ...line(x, g), ...(note ? { note } : {}) } })) : [];
    });
    const list = lines.slice(0, MAX_LINES);
    // A weak grade is never hidden by the limit.
    const weak = lines.find((x) => x.weak);
    if (weak && !list.some((x) => x.weak)) list[MAX_LINES - 1] = weak;
    return { lines: list.map((x) => x.l), total: lines.length };
}

/** A short phrase in many hadiths. No single grade can stand for all of them. */
function commonView(all: Hadith[]): GradeView {
    const { lines } = listGrades(all);
    const classes = new Set(all.flatMap((x) => (x.gradeState === 'collection' ? ['sound'] : shown(x) ? [...x.grades.map((g) => g.cls), ...(x.othersDiffer ? ['differ'] : [])] : [])));
    const more = all.length - lines.length;
    return {
        colour: 'neutral',
        title: classes.size > 1 ? GRADE_TEXT.common(all.length) : GRADE_TEXT.commonUngraded(all.length),
        lines,
        notes: [...(more ? [GRADE_TEXT.commonMore(more)] : []), GRADE_TEXT.commonPart],
    };
}

/**
 * What to show for a match. `others` are the other hadiths with the same
 * wording, and `words` is how many words matched.
 *
 * - A short phrase in many hadiths gets a list, unless all of them are accepted.
 * - A sound hadith of HadeethEnc, or one in Bukhari or Muslim, keeps its grade.
 *   A note says so when another narration of the same words is graded weak.
 * - Otherwise, if one is graded weak and another is not, sources differ.
 * - A hadith that another scholar grades the other way is "Scholars differ".
 */
export function gradeView(h: Hadith, others: Hadith[] = [], words = Infinity): GradeView {
    const all = [h, ...others];
    if (words < COMMON_WORDS && all.length > COMMON_IN && !all.every(accepted)) return commonView(all);

    const view = one(h);
    const weak = others.filter(hasWeak);
    if (rank(h) <= 1) {
        if (!weak.length) return view;
        const lowest = weak.some((x) => x.grades.some((g) => g.cls === 'fabricated')) ? 'fabricated' : 'weak';
        return { ...view, notes: [...view.notes, GRADE_TEXT.alsoIn(lowest)] };
    }
    const ok = (x: Hadith) => x.gradeState === 'collection' || (shown(x) && x.grades.some(isOk));
    if (!all.some((x) => ok(x) && all.some((y) => y !== x && hasWeak(y)))) {
        // Nothing here conflicts outright, but the title of the first one is not the whole story.
        const partial = (x: Hadith) => shown(x) && x.grades.some((g) => g.cls === 'partial');
        const more: string[] = [];
        if (!hasWeak(h) && weak.length) more.push(GRADE_TEXT.alsoIn('weak'));
        if (hasWeak(h) && others.some(partial)) more.push(GRADE_TEXT.alsoPartial);
        if (!h.othersDiffer && others.some((x) => x.othersDiffer)) more.push(GRADE_TEXT.alsoDiffer);
        return { ...view, notes: [...view.notes, ...more] };
    }

    const { lines, total } = listGrades(all);
    const more = total - lines.length;
    return { colour: 'amber', title: GRADE_TEXT.sources, lines, notes: [GRADE_TEXT.sourcesNote, ...(more ? [GRADE_TEXT.more(more)] : [])] };
}
