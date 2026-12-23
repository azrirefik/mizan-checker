import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { checkHadith, wordingView, type HadithResult } from './check';
import { PARTIAL_MEANING, sourceName } from './grade';
import { HadithIndex } from './index';
import type { Hadith } from './types';
import { words } from './words';

// Well known sayings, checked on the real data the way people paste them.
const DIR = process.env.HADITH_DATA ?? 'docs/hadith-data/v1';
const NAMES = ['hadeethenc', 'bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'];
const missing = NAMES.filter((n) => !existsSync(join(DIR, `${n}.json`)));
if (missing.length) console.warn(`SKIPPED: famous hadiths. No data for ${missing.join(', ')} in ${DIR}. Build the hadith data first.`);

const FAMOUS = `لا ضرر ولا ضرار|من غشنا فليس منا|العلماء ورثة الأنبياء|من حسن إسلام المرء تركه ما لا يعنيه|طلب العلم فريضة على كل مسلم|الدعاء هو العبادة|من كذب علي متعمدا فليتبوأ مقعده من النار|إنما الأعمال بالنيات|ثلاثة لا ترد دعوتهم|أبغض الحلال إلى الله الطلاق|يد الله مع الجماعة|كل مسكر حرام|الحلال بين والحرام بين|المؤمن مرآة المؤمن|إن الله جميل يحب الجمال|من صام رمضان إيمانا واحتسابا غفر له ما تقدم من ذنبه|خيركم خيركم لأهله|الراحمون يرحمهم الرحمن|من لا يشكر الناس لا يشكر الله|اتق الله حيثما كنت|الكلمة الطيبة صدقة|ما نقصت صدقة من مال|المرء مع من أحب|لا يشكر الله من لا يشكر الناس|البر حسن الخلق|استفت قلبك|الدال على الخير كفاعله|من دل على خير فله مثل أجر فاعله|زر غبا تزدد حبا|اطلبوا العلم ولو بالصين|ما ملأ آدمي وعاء شرا من بطنه|نعمتان مغبون فيهما كثير من الناس الصحة والفراغ|ليس الشديد بالصرعة|إن من البيان لسحرا|الحرب خدعة|لا يلدغ المؤمن من جحر واحد مرتين|الندم توبة|المستشار مؤتمن|كلكم راع وكلكم مسؤول عن رعيته|تهادوا تحابوا|صلوا كما رأيتموني أصلي|خذوا عني مناسككم|الجنة تحت أقدام الأمهات|إن الله كتب الإحسان على كل شيء|من تشبه بقوم فهو منهم|اللهم بارك لأمتي في بكورها|أفضل الجهاد كلمة عدل عند سلطان جائر|سباب المسلم فسوق وقتاله كفر|الظلم ظلمات يوم القيامة|اتقوا النار ولو بشق تمرة`.split('|');
const INTROS = [
    'قال رسول الله صلى الله عليه وسلم: «Q»',
    'قال النبي ﷺ: «Q» رواه البخاري',
    'قال رسول الله صلى الله عليه وسلم Q',
    'وقد ورد في الحديث الشريف أن النبي صلى الله عليه وسلم قال: “Q” (متفق عليه)',
];
const NAMED = 'عن أبي هريرة رضي الله عنه قال: قال رسول الله صلى الله عليه وسلم: «Q»';
const MADE_UP = ['النظافة من الإيمان', 'حب الوطن من الإيمان', 'الجنة تحت أقدام الأمهات', 'اطلبوا العلم ولو بالصين', 'خير الأمور أوسطها', 'الصبر من الإيمان', 'اختلاف أمتي رحمة', 'من عرف نفسه فقد عرف ربه', 'أصحابي كالنجوم بأيهم اقتديتم اهتديتم'];

describe.skipIf(missing.length > 0)('famous sayings', () => {
    if (missing.length) return;
    const all: Hadith[] = NAMES.flatMap((n) => JSON.parse(readFileSync(join(DIR, `${n}.json`), 'utf8')));
    const index = new HadithIndex(all);
    const check = (t: string): HadithResult[] => checkHadith(t, index, () => false).results;
    const sum = (r: HadithResult) => {
        const h = r.match?.hadith ?? r.close?.hadith;
        return { wording: r.wording, lead: h && sourceName(h), others: r.others.map((m) => sourceName(m.hadith)).sort(), grade: r.grade };
    };

    it.each(FAMOUS)('C2: the same result with and without an introduction: %s', (q) => {
        const [bare] = check(q);
        for (const i of INTROS) {
            const r = check(i.replace('Q', q));
            expect(r).toHaveLength(1);
            expect(sum(r[0]), i).toEqual(sum(bare));
        }
        // With a narrator, another equally good narration may lead. The colour and the set stay.
        const [named] = check(NAMED.replace('Q', q));
        const set = (r: HadithResult) => [sum(r).lead, ...sum(r).others].sort();
        expect(named.wording).toBe(bare.wording);
        expect(named.grade?.colour).toBe(bare.grade?.colour);
        expect(set(named)).toEqual(set(bare));
    });

    it.each(MADE_UP)('C1: a made-up saying is not found behind any introduction: %s', (q) => {
        for (const i of ['Q', ...INTROS, NAMED]) expect(check(i.replace('Q', q)).map((r) => r.wording), i).toEqual(['not_found']);
    });

    it.each([
        ['قال ﷺ: «لا يحل لمسلم أن يهجر أخاه»', 'فوق'],
        ['لا بأس بالرقى', 'ما لم'],
        ['لا تسافر المرأة', 'إلا'],
        ['قال ﷺ: «لا يقبل الله صلاة أحدكم»', 'إذا'],
        ['صلاة في مسجدي هذا خير من ألف صلاة فيما سواه', 'إلا'],
    ])('I4: says that the hadith goes on after %s', (q, word) => {
        const [r] = check(q);
        expect(r.wording).toBe('same');
        expect(r.goesOn, q).toBeDefined();
        expect(r.match!.hadith.text.slice(...r.goesOn!).replace(/[\u064B-\u0652]/g, '')).toContain(word);
    });

    it('I5: shows the spelling of a word that became another word', () => {
        for (const [q, yours] of [['كل أمتي يدخلون الجنة إلا من أبي', 'أبي'], ['يوم القوم أقرؤهم لكتاب الله', 'يوم'], ['أنا دار الحكمة وعلى بابها', 'وعلى']])
            expect(check(q)[0].spelling?.map((s) => s.yours), q).toEqual([yours]);
    });

    it('I7: a wrong narrator, and words that Allah did not say', () => {
        const notes = (t: string) => wordingView(check(t)[0]).notes.join(' ');
        expect(notes('عن عائشة رضي الله عنها قالت: قال رسول الله ﷺ: «إنما الأعمال بالنيات وإنما لكل امرئ ما نوى»')).toContain('The narrator named');
        expect(notes('عن عمر بن الخطاب رضي الله عنه قال: قال رسول الله ﷺ: «إنما الأعمال بالنيات وإنما لكل امرئ ما نوى»')).not.toContain('The narrator named');
        expect(notes('قال الله تعالى: إنما الأعمال بالنيات وإنما لكل امرئ ما نوى')).toContain('Allah said');
        expect(notes('قال الله تعالى: أنا عند ظن عبدي بي')).not.toContain('Allah said');
    });

    describe('review 2, I1: chains of narrators from the six books', () => {
        // The text before the first quotation mark, when each part between two commas
        // starts with a word of a chain and the last part ends at "the Prophet said".
        // So there is no story in it, and the saying comes next.
        const LINK = /^و?(حدثنا|حدثني|اخبرنا|اخبرني|انبانا|حدثه|اخبره|عن|سمعت|سمع|انه|ان|قالا?|قالوا|قالت|يقول|يحدث|يعني|ح|بن|ابن)$/;
        const LAST = /(قال|سمعت|سمع|ان|عن|يقول) (رسول الله|النبي)( (قال|يقول|انه قال))?$/;
        const form = (t: string) => words(t).map((x) => x.w);
        const chains = NAMES.slice(1).map((c) =>
            all.flatMap((h) => {
                const cut = h.c === c ? h.text.search(/["“«]/) : -1;
                if (cut < 0) return [];
                const text = h.text.slice(0, cut).trim();
                const parts = text.split('،').map(form);
                const ok = parts.length > 2 && parts.every((p) => LINK.test(p[0] ?? '') && p.length < 14) && /^و?(حدث|اخبر)/.test(parts[0][0]) && !/[.؟]/.test(text);
                const all = form(text);
                // "He said: we rented our land" is a story. So is "a man asked, and he said".
                const story = all.some((w, i) => /^فقال/.test(w) || (/^و?(قالا?|قالت|قالوا|يقول)$/.test(w) && i + 1 < all.length && !LINK.test(all[i + 1]) && !/^(رسول|النبي)$/.test(all[i + 1])));
                return ok && !story && LAST.test(all.join(' ')) ? [text] : [];
            })
        );
        let seed = Number(process.env.HADITH_SEED ?? 11);
        const pick = <T>(list: T[]): T => list[(seed = (seed * 1103515245 + 12345) & 0x7fffffff) % list.length];
        const texts = Array.from({ length: Number(process.env.HADITH_CHAINS ?? 60) }, (_, i) => pick(chains[i % chains.length]));
        const grey = (r: HadithResult[]) => r.every((x) => !x.match && !x.close && !x.grade);

        it('has enough of them', () => expect(Math.min(...chains.map((x) => x.length))).toBeGreaterThan(100));
        it('chains cut right before the saying: no match and no grade', () => {
            const bad = texts.filter((t) => {
                const r = check(t);
                return !grey(r) || r[0].narratorsOnly !== 'chain';
            });
            expect(bad).toEqual([]);
        });
        it('chains cut at any comma', () => {
            const cut = texts.map((t) => t.split('،').slice(0, 2 + (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % (t.split('،').length - 1)).join('،'));
            expect(cut.filter((t) => !grey(check(t)))).toEqual([]);
        });
        it('a real short hadith with its whole chain is not only a chain', () => {
            for (const [c, n] of [['ibnmajah', '2500'], ['abudawud', '2808'], ['bukhari', '3520'], ['bukhari', '4688'], ['bukhari', '6761']]) {
                const [r] = check(all.find((h) => h.c === c && h.n === n)!.text);
                expect([r.wording, r.narratorsOnly], `${c} ${n}`).toEqual(['same', undefined]);
            }
        });
        it('with an invented saying after them: nothing is found', () => {
            for (const [i, t] of texts.slice(0, 100).entries())
                for (const between of ['\n', '. ', ': ', ' '])
                    for (const r of check(`${t}${between}${MADE_UP[i % MADE_UP.length]}`)) expect([r.match, r.close, r.grade], t + between).toEqual([undefined, undefined, undefined]);
        });
    });

    it('review 2: the inputs of the reviewer', () => {
        const one = (t: string) => check(t)[0];
        expect(wordingView(one('قال الله تعالى في كتابه الكريم: «الطهور شطر الإيمان والحمد لله تملأ الميزان»')).notes.join()).toContain('Allah said');
        expect(wordingView(one('يقول الله عز وجل في محكم كتابه: «من حسن إسلام المرء تركه ما لا يعنيه»')).notes.join()).toContain('Allah said');
        for (const [q, next] of [['نهيتكم عن زيارة القبور', 'فزوروها'], ['ليس منا من لم يتغن', 'بالقرآن'], ['إذا التقى المسلمان بسيفيهما', 'فالقاتل'], ['لا يدخل الجنة من كان في قلبه مثقال ذرة', 'من كبر']]) {
            const r = one(`قال ﷺ: «${q}»`);
            expect(r.wording, q).toBe('same');
            expect(r.match!.hadith.text.slice(...r.next!).replace(/[\u064B-\u0652]/g, ''), q).toContain(next);
        }
        const death = one('قال ﷺ: «لا يحل دم امرئ مسلم»');
        expect(death.next ?? death.goesOn).toBeDefined();
        // Compared with "and that I am the Messenger of Allah", not with the next sentence, "The Messenger of Allah said".
        const near = one('لا إله إلا الله محمد رسول الله').close!;
        expect(near.ops.flatMap((o) => (o.op === 'same' ? [] : [near.hadith.text.slice(...o.textRange!)]))).toEqual(['وأني']);
        expect(one('حاسبوا أنفسكم قبل أن تحاسبوا وتزينوا للعرض الأكبر').match!.note).toBe(true);
        expect(one('«بني الإسلام على خمس ... وصوم رمضان»')).toMatchObject({ wording: 'same', joined: 'cut' });
    });

    it('I8: every partial grade in the data is about a part, or is in the list', () => {
        const grades = new Set(all.flatMap((h) => h.grades.filter((g) => g.cls === 'partial').map((g) => g.text)));
        const known = (t: string) => t.replace(/\r\n?/g, '\n').trim() in PARTIAL_MEANING;
        const part = /isnaad|إسناد|سنده|دون|إلا \(|لكن قوله|حديث .*حديث|وحديث/is;
        const other = /muquf|maqtu|موقوف|أثر|^قال|صححه|تصحيحه/i;
        expect([...grades].filter((t) => !known(t) && (!part.test(t) || other.test(t)))).toEqual([]);
        // No entry of the list is left over from older data.
        const now = new Set([...grades].map((t) => t.replace(/\r\n?/g, '\n').trim()));
        expect(Object.keys(PARTIAL_MEANING).filter((t) => !now.has(t))).toEqual([]);
    });

    it('M14: "every innovation" matches "and every innovation"', () => expect(check('كل بدعة ضلالة وكل ضلالة في النار')[0].wording).toBe('same'));
}, 120_000);
