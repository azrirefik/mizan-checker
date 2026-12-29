import { describe, it, expect } from 'vitest';
import { namedBooks } from './book';

// English and Malay answers, written by hand. "Muslim" is also an ordinary word, so
// most of the second list is about that.
const Q = 'إنما الأعمال بالنيات';
const P = 'لا ضرر ولا ضرار';
const read = (text: string) => {
    const start = text.indexOf(Q);
    const n = namedBooks(text, [{ start, end: start + Q.length }])[0];
    return n ? [...n.books, ...n.others.map((o) => `(${o})`)].join(' ') : '';
};

describe('English', () => {
    it.each([
        [`The Prophet ﷺ said:\n\n${Q}\n\n"Actions are but by intentions." [Al-Bukhari and Muslim]`, 'bukhari muslim'],
        [`${Q}\n\n**Translation:** "Actions are by intentions."\n\n**Reference:** Sahih al-Bukhari, Hadith 1`, 'bukhari'],
        [`${Q}\n\n*"Actions are by intentions."*\n\n(Reported by Muslim, no. 1907)`, 'muslim'],
        [`**Arabic:** ${Q}\n**English:** Actions are by intentions.\n**Source:** Sunan Abi Dawud 2201`, 'abudawud'],
        [`${Q} (Sunan Ibn Majah, 4227)`, 'ibnmajah'],
        [`${Q}\n(Tirmidhi 1647, graded hasan sahih)`, 'tirmidhi'],
        [`${Q}\n"Actions are by intentions."\n- Sunan an-Nasa'i 75, graded Sahih by al-Albani`, 'nasai'],
        [`${Q}\n"Actions are by intentions." Narrated by al-Bukhari (1) and Muslim (1907).`, 'bukhari muslim'],
        [`According to a hadith in Sahih Muslim, the Prophet ﷺ said: "${Q}"`, 'muslim'],
        [`It is recorded in Sunan at-Tirmidhi that he said: ${Q}`, 'tirmidhi'],
        [`Imam al-Bukhari reported: ${Q}`, 'bukhari'],
        [`### Sahih al-Bukhari 1\n\n${Q}`, 'bukhari'],
        [`**Hadith (Sahih Muslim 1907):**\n${Q}`, 'muslim'],
        [`1. **Sahih al-Bukhari:** ${Q}`, 'bukhari'],
        [`${Q}\n"Actions are by intentions." (Musnad Ahmad 168)`, '(Musnad Ahmad)'],
        [`${Q}\n"Actions are by intentions." (Reported by Ahmad and Abu Dawud)`, 'abudawud (Musnad Ahmad)'],
        [`${Q}\n"Actions are by intentions." (Bukhari, Muslim)`, 'bukhari muslim'],
        [`${Q}\n"Actions are by intentions." (Agreed upon)`, 'bukhari muslim'],
        [`${Q}\n\u2014 Sahih al-Bukhari 1; Sahih Muslim 1907`, 'bukhari muslim'],
        [`${Q}\n"Actions are by intentions."\nSource: Al-Adab Al-Mufrad by al-Bukhari 23`, '(al-Adab al-Mufrad)'],
        [`| Arabic | Source |\n|---|---|\n| ${Q} | Sahih al-Bukhari 1 |`, 'bukhari'],
        [`${Q} [Muslim]`, 'muslim'],
    ])('%s', (text, want) => expect(read(text)).toBe(want));

    it.each([
        `${Q}\n"Actions are by intentions." A Muslim should always check their intention.`,
        `${Q}\nEvery Muslim knows this hadith.`,
        `${Q}\n\nMuslim scholars agree that this hadith is important.`,
        `${Q}\n- Muslim men and women must have a good intention.`,
        `${Q}\n"The Muslim is the brother of the Muslim."`,
        `As a Muslim, remember: ${Q}`,
        `For the Muslim community:\n${Q}`,
        `${Q}\nMuslim: a person who follows Islam.`,
        `My friend Ahmad sent me this: ${Q}`,
        `${Q}\nIt is authentic according to the criteria of al-Bukhari and Muslim.`,
        `${Q}\nIt is not in Sahih al-Bukhari or Sahih Muslim.`,
        `${Q}\nI could not find this in Sahih Muslim.`,
        `${Q}\nHakim and Malik went to the mosque.`,
        `Is this hadith in Bukhari? ${Q}`,
        `${Q}\nIs it in Sahih Muslim?`,
        `${Q}\n\n## Other hadiths\n\nSahih al-Bukhari has 7,563 hadiths.`,
        `${Q}\n\n2. ${P} (Sunan Ibn Majah 2340)`,
        `(The dutiful Muslim) ${Q}`,
    ])('names no book: %s', (text) => expect(read(text)).toBe(''));
});

describe('Malay and Indonesian', () => {
    it.each([
        [`Rasulullah ﷺ bersabda:\n${Q}\n"Sesungguhnya setiap amalan itu bergantung kepada niat." (HR. Bukhari dan Muslim)`, 'bukhari muslim'],
        [`${Q}\nMaksudnya: "Setiap amalan dengan niat." (Riwayat Muslim)`, 'muslim'],
        [`${Q}\nMaksudnya: Setiap amalan dengan niat.\n[Hadis Riwayat Abu Daud, no. 2201]`, 'abudawud'],
        [`${Q}\nArtinya: "Amal itu dengan niat" (HR. Tirmidzi)`, 'tirmidhi'],
        [`${Q}\nArtinya: "Amal itu dengan niat" (H.R. Ibnu Majah no. 4227)`, 'ibnmajah'],
        [`${Q}\n(HR. An-Nasa'i)`, 'nasai'],
        [`${Q}\n(HR. Ahmad)`, '(Musnad Ahmad)'],
        [`${Q}\n"Amal itu dengan niat." (Muttafaq 'alaih)`, 'bukhari muslim'],
        [`Dalam Sahih Bukhari, Nabi ﷺ bersabda: ${Q}`, 'bukhari'],
        [`Imam Muslim meriwayatkan bahawa Nabi bersabda: ${Q}`, 'muslim'],
        [`Hadis riwayat Imam al-Bukhari:\n${Q}`, 'bukhari'],
        [`${Q}\nSumber: Shahih Muslim no. 1907`, 'muslim'],
        [`${Q}\nRujukan: Sunan al-Tirmizi (1647)`, 'tirmidhi'],
        [`${Q}\n(Diriwayatkan oleh al-Bukhari dan Muslim)`, 'bukhari muslim'],
        [`${Q}\n(Diriwayatkan oleh Imam Muslim)`, 'muslim'],
        [`${Q}\n(HR. Al-Baihaqi)`, '(al-Bayhaqi)'],
    ])('%s', (text, want) => expect(read(text)).toBe(want));

    it.each([
        `${Q}\nSetiap Muslim wajib menjaga niat.`,
        `${Q}\nMuslim yang baik menjaga niatnya.`,
        `Wahai kaum Muslim, ingatlah: ${Q}`,
        `${Q}\nHadis ini tidak ada dalam Sahih Muslim.`,
        `${Q}\nHadis ini bukan riwayat al-Bukhari.`,
        `${Q}\nSahih mengikut syarat Muslim.`,
        `${Q}\nSebagai seorang Muslim, kita perlu ikhlas.`,
        `Ustaz Ahmad berkata: ${Q}`,
        `${Q}\n(orang Muslim)`,
        `${Q}\nDinilai sahih oleh at-Tirmizi.`,
    ])('names no book: %s', (text) => expect(read(text)).toBe(''));
});
