// Shared by audit.mjs and build.mjs. Run with tsx, because it loads words.ts.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as compareModule from '../../src/hadith/compare.ts';
import * as wordsModule from '../../src/hadith/words.ts';

// The engine's own words(), so word positions here are the engine's positions.
export const words = wordsModule.words ?? wordsModule.default.words;
export const gapParts = compareModule.gapParts ?? compareModule.default.gapParts;
export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const cache = join(root, '.cache', 'hadith');
export const BOOKS = ['bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'];

/** The one scholar shown for each book, and the grader the check set must name. */
export const SCHOLAR = {
  abudawud: { by: 'Al-Albani', check: 'Al-Albani' },
  tirmidhi: { by: 'Zubair Ali Zai', check: 'Darussalam' },
  nasai: { by: 'Zubair Ali Zai', check: 'Darussalam' },
  ibnmajah: { by: 'Zubair Ali Zai', check: 'Darussalam' },
};

export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
export const kept = (name) => readJson(join(root, 'hadith-data', name));
export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
export const wordList = (text) => words(text ?? '').map((x) => x.w);

/** a to z, then aa, ab, as Sunnah.com writes them. */
export const letter = (i) => (i <= 26 ? '' : 'a') + String.fromCharCode(97 + ((i - 1) % 26));

/**
 * The raw entries of one hadith-api book. Each gets `n`, the number people look
 * up, or null if the source has none.
 * The source writes the letter as a decimal: Muslim 8.01 is 8a, Bukhari 402.2 is
 * 402b. In a group with two-digit decimals, 3604.1 after 3604.09 is the tenth.
 */
export function loadBook(book) {
  const raw = readFileSync(join(cache, 'hadith-api', `${book}.json`), 'utf8').replace(/"arabicnumber":([\d.]+)/g, '"arabicnumber":"$1"');
  const { hadiths } = JSON.parse(raw);
  const twoDigit = new Set();
  for (const h of hadiths) {
    const [whole, part] = (h.arabicnumber ?? '').split('.');
    if (part?.length === 2) twoDigit.add(whole);
  }
  for (const h of hadiths) {
    const [whole, part] = (h.arabicnumber ?? '').split('.');
    h.n = !whole ? null : !part ? whole : whole + letter(Number(twoDigit.has(whole) ? part.padEnd(2, '0') : part));
  }
  return hadiths;
}

export const loadHadeethEnc = () =>
  readJson(join(cache, 'hadeethenc', 'ar.json')).sort((a, b) => Number(a.id) - Number(b.id));

/** The six books as IslamicEval has them: a second copy of each. */
export function loadSecondCopy() {
  const names = { 'صحيح البخاري': 'bukhari', 'صحيح مسلم': 'muslim', 'سنن أبي داود': 'abudawud', 'جامع الترمذي': 'tirmidhi', 'سنن النسائي': 'nasai', 'سنن ابن ماجه': 'ibnmajah' };
  const out = Object.fromEntries(BOOKS.map((b) => [b, []]));
  for (const h of readJson(join(cache, 'islamiceval', 'six_hadith_books.json'))) {
    const book = names[(h.title ?? '').split(' - ')[0].trim()];
    if (!book) throw new Error(`Not a known book: ${h.title}`);
    out[book].push(h.hadithTxt ?? '');
  }
  return out;
}

/** Open-Hadith-Data: a third copy of each book. Only for tests. */
export const loadThirdCopy = (book) => parseCsv(readFileSync(join(cache, 'open-hadith-data', `${book}.csv`), 'utf8').replace(/^\uFEFF/, '')).filter((r) => r.length > 1).map((r) => r[1]);

/** Texts of the two sets that only confirm wording: a small CSV reader and a JSON file. */
export function loadConfirming() {
  const texts = readJson(join(cache, 'islamiceval', 'six_hadith_books.json')).map((x) => x.hadithTxt ?? '');
  for (const book of BOOKS) {
    const csv = readFileSync(join(cache, 'open-hadith-data', `${book}.csv`), 'utf8').replace(/^\uFEFF/, '');
    for (const row of parseCsv(csv)) if (row.length > 1) texts.push(row[1]);
  }
  return texts;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** 'weak', 'ok' (not weak), or null when the grade does not say, or says both. */
export function weakOrNot(grade) {
  const g = (grade ?? '').toLowerCase().replace(/\([^()]*\)\s*$/, '');
  if (/\d\s*:|except/.test(g)) return null; // several grades in one, or an exception
  const weak = /mawdu|maudu|munkar|da.?i.?f|weak|shadh|batil/.test(g);
  const ok = /sahih|hasan/.test(g);
  return weak && ok ? null : weak ? 'weak' : ok ? 'ok' : null;
}
export const grader = (grade) => grade?.match(/\((Al-Albani|Darussalam)\)\s*$/)?.[1];

/** Is hadith number n the one in a Sunnah.com reference? They can be ranges: 546b-d, 5709-5712, 1697/1698b. */
export function carries(reference, n) {
  const ref = reference.split(':').pop().toLowerCase();
  if (ref === n.toLowerCase()) return true;
  const value = (s) => {
    const [, whole, l] = s.match(/^(\d+)([a-z]*)$/) ?? [];
    return whole && [Number(whole), l.length === 2 ? 26 + l.charCodeAt(1) - 96 : l ? l.charCodeAt(0) - 96 : 0];
  };
  const [from, to] = ref.split('-');
  if (!to) return false;
  const a = value(from);
  const b = value(/^\d/.test(to) ? to : a?.[0] + to);
  const x = value(n);
  if (!a || !b || !x) return false;
  const order = ([w, l]) => w * 100 + l;
  return order(a) <= order(x) && order(x) <= order(b);
}
