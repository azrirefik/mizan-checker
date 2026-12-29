import { describe, it, expect } from 'vitest';
import { namedBooks, readBooks } from './book';

// Which book does the text name for a quote? A wrong reading leads to a wrong
// statement about a hadith, so when it is not clear, nothing is read.

const Q = 'إنما الأعمال بالنيات';
const P = 'لا ضرر ولا ضرار';
/** Books read for each quote in the text, in order. */
function read(text: string, ...quotes: string[]): string[] {
    const places: { start: number; end: number }[] = [];
    let at = 0;
    for (const q of quotes.length ? quotes : [Q]) {
        const start = text.indexOf(q, at);
        if (start < 0) throw new Error(`No ${q} in the text`);
        places.push({ start, end: (at = start + q.length) });
    }
    return namedBooks(text, places).map((n) => (n ? [...n.books, ...n.others.map((o) => `(${o})`)].join(' ') : ''));
}
const one = (text: string) => read(text)[0];

describe('names in a source note', () => {
    it.each([
        ['رواه البخاري', 'bukhari'],
        ['رواه **البخاري** و**مسلم**', 'bukhari muslim'],
        ['رَوَاهُ الْبُخَارِيُّ وَمُسْلِمٌ', 'bukhari muslim'],
        ['متفق عليه', 'bukhari muslim'],
        ['متفق عليه، واللفظ للبخاري', 'bukhari muslim'],
        ['أخرجه الشيخان', 'bukhari muslim'],
        ['في الصحيحين', 'bukhari muslim'],
        ['رواه أبو داود والترمذي وابن ماجه', 'abudawud tirmidhi ibnmajah'],
        ['سنن أبي داود، وسنن النسائي', 'abudawud nasai'],
        ['البخاري، مسلم', 'bukhari muslim'],
        ['مسلم', 'muslim'],
        ['مسلم (2564)', 'muslim'],
        ['صحيح مسلم، كتاب الإيمان، رقم 55', 'muslim'],
        ['رواه الإمام مسلم في صحيحه', 'muslim'],
        ['رواه الترمذي وقال: حديث حسن صحيح', 'tirmidhi'],
        ['رواه الترمذي وصححه الألباني', 'tirmidhi'],
        ['Sahih al-Bukhari 1', 'bukhari'],
        ['Sahih Muslim', 'muslim'],
        ['Narrated by Muslim', 'muslim'],
        ['reported by al-Bukhari and Muslim', 'bukhari muslim'],
        ['Bukhari & Muslim', 'bukhari muslim'],
        ['Riwayat Muslim', 'muslim'],
        ['Hadis riwayat al-Bukhari dan Muslim', 'bukhari muslim'],
        ['HR. Muslim', 'muslim'],
        ['HR Bukhari no. 1 dan Muslim no. 1907', 'bukhari muslim'],
        ['Riwayat at-Tirmizi, Abu Daud dan Ibnu Majah', 'tirmidhi abudawud ibnmajah'],
        ["Sunan an-Nasa'i", 'nasai'],
        ['Sunan an-Nasā’ī 75', 'nasai'],
        ['Sunan Abi Dawood 2201', 'abudawud'],
        ['Jāmiʿ at-Tirmidhī', 'tirmidhi'],
        ['Muttafaqun ‘alaih', 'bukhari muslim'],
        ['Agreed upon', 'bukhari muslim'],
    ])('%s', (note, want) => expect(readBooks(note).books.join(' ')).toBe(want));

    it.each([
        ['رواه أحمد', 'Musnad Ahmad'],
        ['رواه الإمام أحمد في مسنده', 'Musnad Ahmad'],
        ['رواه مالك في الموطأ', "Malik's Muwatta"],
        ['رواه الطبراني', 'at-Tabarani'],
        ['رواه البيهقي في السنن الكبرى', 'al-Bayhaqi'],
        ['Musnad Ahmad 1234', 'Musnad Ahmad'],
        ['رواه البخاري في الأدب المفرد', 'al-Adab al-Mufrad'],
        ['رواه النسائي في الكبرى', "an-Nasa'i's as-Sunan al-Kubra"],
    ])('%s is not one of the six', (note, want) => expect(readBooks(note)).toMatchObject({ books: [], others: [want] }));

    it('reads some of the six beside another book', () => {
        expect(readBooks('رواه أحمد وأبو داود والترمذي')).toMatchObject({ books: ['abudawud', 'tirmidhi'], others: ['Musnad Ahmad'] });
    });

    it.each([
        'صحيح على شرط مسلم',
        'إسناده صحيح على شرط الشيخين',
        'رجاله رجال مسلم',
        'رجاله رجال الصحيحين',
        'لم يروه البخاري',
        'ليس في صحيح البخاري ولا في صحيح مسلم',
        'لم أجده في صحيح البخاري',
        'صححه الترمذي',
        'صححه الألباني في صحيح الترمذي',
        'رواه أبو داود الطيالسي',
        'رواه الحكيم الترمذي',
        'رواه الترمذي في الشمائل',
        'على كل مسلم',
        'حديث مسلم بن مسكين',
        'المسلم أخو المسلم',
        'every Muslim must learn',
        'a Muslim said',
        'not found in Sahih al-Bukhari',
        'sahih on the conditions of Muslim',
        'graded sahih by at-Tirmidhi',
        'tidak ada dalam Sahih Bukhari',
        'setiap Muslim',
        'orang Muslim dan orang kafir',
    ])('%s names no book of the six', (note) => expect(readBooks(note).books).toEqual([]));

    it('knows when only the meaning is claimed', () => {
        for (const t of ['رواه مسلم بنحوه', 'رواه البخاري بمعناه', 'أصله في صحيح مسلم', 'similar in Sahih Muslim']) expect([t, readBooks(t).meaning]).toEqual([t, true]);
        expect(readBooks('رواه مسلم').meaning).toBe(false);
    });
});

describe('which quote a name belongs to', () => {
    it.each([
        [`قال رسول الله ﷺ: «${Q}» رواه البخاري.`, 'bukhari'],
        [`«${Q}» (رواه البخاري ومسلم)`, 'bukhari muslim'],
        [`«${Q}» [متفق عليه]`, 'bukhari muslim'],
        [`«${Q}»\nرواه مسلم`, 'muslim'],
        [`«${Q}»\n\n**المصدر:** صحيح البخاري`, 'bukhari'],
        [`${Q} رواه البخاري`, 'bukhari'],
        [`${Q} - الترمذي`, 'tirmidhi'],
        [`«${Q}»، وهو حديث صحيح رواه مسلم`, 'muslim'],
        [`«${Q}» وهو الحديث الذي رواه أبو داود`, 'abudawud'],
        [`روى مسلم عن عمر أن النبي ﷺ قال: «${Q}»`, 'muslim'],
        [`وفي صحيح البخاري: «${Q}»`, 'bukhari'],
        [`- **البخاري، كتاب الإيمان:** «${Q}»`, 'bukhari'],
        [`البخاري (4/176): "قال رسول الله ﷺ: '${Q}'"`, 'bukhari'],
        [`جاء في الحديث الذي رواه الترمذي:\n«${Q}»`, 'tirmidhi'],
        [`الراوي: عمر | المحدث: البخاري | المصدر: صحيح البخاري\n${Q}`, 'bukhari'],
        [`${Q}\nالراوي : عمر بن الخطاب | المحدث : البخاري | المصدر : صحيح البخاري | الصفحة أو الرقم : 1`, 'bukhari'],
        [`"${Q}" (Sahih al-Bukhari 1)`, 'bukhari'],
        [`${Q}\n"Actions are by intentions." (Sahih al-Bukhari 1)`, 'bukhari'],
        [`${Q}\n\n"Actions are judged by intentions."\n\n\u2014 Sahih Muslim 1907`, 'muslim'],
        [`${Q}\nMaksudnya: "Sesungguhnya setiap amalan itu dengan niat."\n(Riwayat al-Bukhari dan Muslim)`, 'bukhari muslim'],
        [`${Q}\nArtinya: amal itu tergantung niat. (HR. Bukhari no. 1)`, 'bukhari'],
        [`In Sahih Muslim, the Prophet ﷺ said: ${Q}`, 'muslim'],
        [`Imam Muslim narrated that the Prophet said:\n\n> ${Q}`, 'muslim'],
        [`${Q}\n- **Source:** Sahih Muslim`, 'muslim'],
    ])('%s', (text, want) => expect(one(text)).toBe(want));

    it.each([
        [`«${Q}»`],
        [`«${Q}» وهذا يدل على فضل النية. وقد ذكر البخاري في صحيحه أبوابا كثيرة.`],
        [`كان الإمام البخاري من كبار العلماء. وقال النبي ﷺ: «${Q}»`],
        [`${Q}\nThis hadith shows that every Muslim must have a good intention.`],
        [`${Q}\n\n2. Sahih Muslim has many hadiths about prayer.`],
        [`«${Q}» صحيح على شرط مسلم`],
        [`«${Q}» لم يروه البخاري`],
    ])('%s: nothing', (text) => expect(one(text)).toBe(''));

    it('keeps two quotes and their sources apart', () => {
        expect(read(`«${Q}» رواه البخاري. «${P}» رواه ابن ماجه.`, Q, P)).toEqual(['bukhari', 'ibnmajah']);
        expect(read(`«${Q}» رواه البخاري، وقال ﷺ: «${P}»`, Q, P)).toEqual(['bukhari', '']);
        expect(read(`«${Q}»، وروى ابن ماجه: «${P}»`, Q, P)).toEqual(['', 'ibnmajah']);
        expect(read(`- البخاري: «${Q}»\n- مسلم: «${P}»`, Q, P)).toEqual(['bukhari', 'muslim']);
        expect(read(`- **البخاري، كتاب العلم:** "${Q}"\n- **مسلم، كتاب الإيمان:** "${P}"`, Q, P)).toEqual(['bukhari', 'muslim']);
        expect(read(`"${Q}"\n- رواه مسلم عن أنس أن النبي قال: "${P}"`, Q, P)).toEqual(['', 'muslim']);
        expect(read(`1. ${Q}\n"Actions." (Sahih al-Bukhari 1)\n\n2. ${P}\n"No harm." (Ibn Majah 2340)`, Q, P)).toEqual(['bukhari', 'ibnmajah']);
        expect(read(`1. ${Q}\n"Actions."\n\n2. Sahih Muslim: ${P}`, Q, P)).toEqual(['', 'muslim']);
        expect(read(`${Q}\n${P}\nرواه مسلم`, Q, P)).toEqual(['', 'muslim']);
    });

    it('reads a name before and after the same quote', () => {
        expect(one(`روى البخاري أن النبي ﷺ قال: «${Q}» (رواه مسلم)`)).toBe('bukhari muslim');
    });

    it('is fast on long text', () => {
        const t0 = performance.now();
        namedBooks(`${'رواه '.repeat(9000)}${Q}`, [{ start: 45000, end: 45020 }]);
        namedBooks(`${Q}${' ('.repeat(20000)}`, [{ start: 0, end: 20 }]);
        namedBooks(`${Q} ${'Muslim and '.repeat(4000)}`, [{ start: 0, end: 20 }]);
        expect(performance.now() - t0).toBeLessThan(500);
    });
});
