import { words } from './words';

// Which companion does a text name? Used to see that "from Aisha" stands before
// a hadith that Umar narrated. When a chain does not make the person clear, such
// as "from his father", nothing is said.

/** ابن, أبو and أبا are other forms of بن and أبي. */
const plain = (list: string[]) => list.map((w) => (w === 'ابن' ? 'بن' : w === 'ابو' || w === 'ابا' ? 'ابي' : w));

/** Names by their usual short form. "!" means: not after بن, so "Umar" is not "son of Umar". */
const PEOPLE: string[] = [
    'ابي هريره', 'عايشه', 'بن عباس', 'بن عمر', '!عمر', '!انس', '!جابر', 'ابي سعيد', 'بن مسعود', 'بن عمرو', 'عثمان بن عفان', 'ابي بكر', 'ابي بكره',
    'ابي ذر', 'ابي الدردا', 'ابي موسي', '!معاذ', 'عباده بن الصامت', 'ام سلمه', 'حفصه', 'ميمونه', 'ام حبيبه', 'ام عطيه', 'ابي ايوب', 'ابي امامه',
    'ابي قتاده', 'ابي مسعود', '!حذيفه', '!البرا', '!النعمان', '!ثوبان', 'عقبه بن عامر', 'زيد بن ثابت', 'زيد بن ارقم', 'زيد بن خالد', '!اسامه', 'سهل بن سعد',
    'سعد بن ابي وقاص', '!المغيره', '!بريده', 'عمران بن حصين', 'تميم الداري', 'العرباض', '!سلمان', '!بلال', 'عدي بن حاتم', 'جرير بن عبد', '!معاويه',
    'سمره بن جندب', 'شداد بن اوس', 'النواس', 'بن الزبير', 'علي بن ابي طالب', 'كعب بن مالك', 'ابي برزه', 'ابي شريح', 'ابي ثعلبه', 'اسما بنت',
];
/** Other ways a hadith can name them. Loose on purpose: a doubt means no note. */
const ALSO: Record<string, string[]> = {
    'علي بن ابي طالب': ['عن علي', 'عليا', 'قال علي', 'علي قال', 'ان علي'],
    'عثمان بن عفان': ['عثمان'],
    'عباده بن الصامت': ['عباده'],
    'عقبه بن عامر': ['عقبه'],
    'زيد بن ثابت': ['زيد'],
    'زيد بن ارقم': ['زيد'],
    'زيد بن خالد': ['زيد'],
    'سهل بن سعد': ['سهل'],
    'سعد بن ابي وقاص': ['!سعد'],
    'عمران بن حصين': ['عمران'],
    'تميم الداري': ['تميم'],
    'عدي بن حاتم': ['عدي'],
    'جرير بن عبد': ['جرير'],
    'سمره بن جندب': ['سمره'],
    'شداد بن اوس': ['شداد'],
    'كعب بن مالك': ['كعب'],
    'اسما بنت': ['اسما'],
    النواس: ['نواس'],
    العرباض: ['عرباض'],
};
/** Often called only "Abdullah" in a chain */
const ABDULLAH = new Set(['بن عباس', 'بن عمر', 'بن مسعود', 'بن عمرو', 'بن الزبير']);

function holds(list: string[], name: string): boolean {
    const alone = name[0] === '!';
    const p = (alone ? name.slice(1) : name).split(' ');
    // "to Anas", "and Anas" are Anas too.
    const first = (w: string | undefined) => w === p[0] || (!!w && /^[ولف]/.test(w) && plain([w.slice(1)])[0] === p[0]);
    return list.some((w, i) => first(w) && p.slice(1).every((x, k) => list[i + 1 + k] === x) && !(alone && list[i - 1] === 'بن'));
}

/** Companions named in an introduction, such as "from Abu Hurayra, who said" */
export function namesIn(introduction: string[]): string[] {
    const list = plain(introduction);
    const all = PEOPLE.filter((p) => holds(list, p));
    if (!all.includes('علي بن ابي طالب') && (holds(list, 'عن علي') || holds(list, 'قال علي'))) all.push('علي بن ابي طالب');
    return all;
}

/** False only when the narration names its people, and none of them is this one. */
export function mayName(text: string, name: string): boolean {
    const list = plain(words(text).map((x) => x.w));
    if (holds(list, name) || (ALSO[name] ?? []).some((x) => holds(list, x))) return true;
    for (let i = 0; i < list.length; i++) {
        // "from his father, who said": the person is not named.
        if (/^(ابيه|جده|جدته|عمه|امه|ابيها|رجل)$/.test(list[i]) && list[i - 1] === 'عن' && list[i + 1] !== 'عن') return true;
        if (ABDULLAH.has(name) && list[i] === 'عبد' && list[i + 1] === 'الله' && list[i + 2] !== 'بن' && list[i - 1] !== 'بن') return true;
    }
    // A text with no narrator at all says nothing about who narrated it.
    return !list.some((w) => w === 'عن' || w === 'حدثنا' || w === 'اخبرنا') && !PEOPLE.some((p) => holds(list, p));
}

/** Does the narration say that God said something, before word `from`? */
export function saysGodSaid(text: string, from: number): boolean {
    const list = words(text)
        .slice(0, from)
        .map((x) => x.w);
    const said = (w?: string) => /^[وف]?(قال|يقول|قول|اوحي)$/.test(w ?? '');
    return list.some((w, i) => {
        if (/^(ربه|ربكم|ربك|ربنا|ربي)$/.test(w)) return true;
        return /^(الله|لله)$/.test(w) && !/^(رسول|نبي|عبد|عبيد)$/.test(list[i - 1] ?? '') && [-2, -1, 1, 2, 3].some((k) => said(list[i + k]));
    });
}
