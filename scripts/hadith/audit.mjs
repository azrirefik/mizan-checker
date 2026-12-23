// Compares the hadith texts, numbers and grades with other sets.
//
//   npm run hadith:audit   (after npm run hadith:fetch)
//
// Writes hadith-data/audit.json (counts, hashes and hadith numbers, no text) and
// .cache/hadith/audit-results.json (the result for each hadith, for build.mjs).
//
// Sets are joined by the words of the full text, never by number: a number can
// be shifted, and then a grade would land on the wrong hadith.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOKS, SCHOLAR, cache, carries, grader, kept, letter, loadBook, loadConfirming, loadHadeethEnc, readJson, root, sha256, weakOrNot, wordList } from './lib.mjs';

const LIMITED = /isnaad|sanad|maqtu|mauquf|muquf|mursal/i; // only the chain, or not the Prophet's words
const RUN = 5; // words in a row that another text must also have
const gradeMap = kept('grade-map.json');
const excluded = kept('excluded.json');
const numbers = kept('numbers.json');

const tally = (list) => {
  const out = {};
  for (const k of list) out[k] = (out[k] ?? 0) + 1;
  return out;
};
function groupBy(list, key) {
  const out = new Map();
  for (const x of list) {
    const k = key(x);
    if (out.has(k)) out.get(k).push(x);
    else out.set(k, [x]);
  }
  return out;
}

// 1. Load, and leave out what excluded.json lists. Every reason is checked.
const collections = {};
const books = {};
for (const book of BOOKS) {
  const all = loadBook(book);
  const info = readJson(join(cache, 'hadith-api', 'info.json'))[book];
  info.hadiths.forEach((x, i) => {
    if (x.hadithnumber !== all[i].hadithnumber || JSON.stringify(x.grades) !== JSON.stringify(all[i].grades))
      throw new Error(`${book} ${x.hadithnumber}: the grades in info.json differ from the grades beside the text`);
  });
  const byId = new Map(all.map((h) => [h.hadithnumber, h]));
  const out = excluded.filter((e) => e.collection === book);
  for (const e of out) {
    const h = byId.get(e.id);
    const proven = e.sameAs ? h.n === null && byId.get(e.sameAs).text === h.text : h.text.includes('\uFFFD');
    if (!proven) throw new Error(`excluded.json: ${book} ${e.id} does not have the listed error`);
  }
  const left = new Set(out.map((e) => e.id));
  const withText = all.filter((h) => h.text.trim());
  books[book] = withText.filter((h) => !left.has(h.hadithnumber));
  const broken = books[book].filter((h) => h.text.includes('\uFFFD'));
  if (broken.length) throw new Error(`${book}: broken text not listed in excluded.json: ${broken.map((h) => h.hadithnumber)}`);
  for (const h of books[book]) {
    h.words = wordList(h.text);
    h.key = h.words.join(' ');
  }
  // The introduction of Muslim is section 0 of the source's index: hadiths 1 to 92.
  // `reference.book === 0` is not enough. 252 entries of the main book, such as
  // 1247, have the reference 0:0 because the source could not place them.
  if (book === 'muslim') {
    const { hadithnumber_first: first, hadithnumber_last: last } = info.metadata.section_details['0'];
    if (info.metadata.sections['0'] !== 'Introduction' || first !== 1 || last !== 92) throw new Error('muslim: the introduction moved');
    for (const h of books[book]) h.intro = h.hadithnumber <= last;
  }
  collections[book] = { entries: all.length, empty: all.length - withText.length, excluded: out.length, shipped: books[book].length };
}
const hadeethenc = loadHadeethEnc();
for (const h of hadeethenc) h.words = wordList(h.hadeeth);
collections.hadeethenc = { entries: hadeethenc.length, empty: 0, excluded: 0, shipped: hadeethenc.length };

// 2. Numbers and grades, against the set gathered from Sunnah.com.
const gradeAudit = {};
for (const book of BOOKS) {
  const list = books[book];
  const check = groupBy(readJson(join(cache, 'sunnah-check', `${book}.json`)), (r) => wordList(r.Arabic_Text).join(' '));
  const ours = groupBy(list, (h) => h.key);

  // The source gives no number to some hadiths of Muslim. Ask the check set, yes
  // or no, about each number the source does not use.
  const used = new Set(list.map((h) => h.n));
  const byHand = [];
  for (const h of list.filter((x) => x.n === null)) {
    const hand = numbers[book]?.[h.hadithnumber];
    const refs = (check.get(h.key) ?? []).map((r) => r.Reference);
    h.n = hand?.n ?? firstUnused(refs, used);
    if (!h.n || used.has(h.n)) throw new Error(`${book} ${h.hadithnumber}: no free number (${refs})`);
    used.add(h.n);
    h.filled = true;
    if (hand) byHand.push(h.n);
  }
  const same = (h) => (check.get(h.key) ?? []).some((r) => carries(r.Reference, h.n));
  const result = groupBy(list, (h) =>
    !check.has(h.key) ? 'notInCheckSet'
    : same(h) ? 'same'
    // Sunnah.com prints one text under several numbers, such as Bukhari 272, 273.
    // The check set keeps the first. The source has one copy for each number.
    : ours.get(h.key).some((x) => Math.abs(x.hadithnumber - h.hadithnumber) <= 3 && same(x)) ? 'nextNumberOfTheSameText'
    : 'different');
  const ns = (k) => (result.get(k) ?? []).map((h) => h.n);
  collections[book].numbers = {
    same: ns('same').length,
    nextNumberOfTheSameText: ns('nextNumberOfTheSameText').length,
    different: ns('different'),
    notInCheckSet: ns('notInCheckSet').length,
    filledFromGaps: list.filter((h) => h.filled).length,
    setByHand: byHand,
  };

  const scholar = SCHOLAR[book];
  if (!scholar) {
    for (const h of list) h.gradeState = h.intro ? 'intro' : 'collection';
    continue;
  }
  for (const h of list) {
    const own = h.grades.filter((g) => g.name === scholar.by);
    if (own.length > 1) throw new Error(`${book} ${h.n}: two grades by ${scholar.by}`);
    const rows = check.get(h.key) ?? [];
    const [a, b] = [weakOrNot(own[0]?.grade), weakOrNot(rows[0]?.Grade)];
    const cls = gradeMap[own[0]?.grade];
    const saysFabricated = /maw?du|maudu/i.test(rows[0]?.Grade);
    h.why = !h.grades.length && !rows.some((r) => r.Grade?.trim()) ? 'noGradeAnywhere'
      : !own.length ? 'noGradeByTheShownScholar'
      : !rows.length ? 'notInCheckSet'
      : rows.length > 1 || ours.get(h.key).length > 1 ? 'textIsThereMoreThanOnce'
      : !rows[0].Grade?.trim() ? 'checkSetHasNoGrade'
      : grader(rows[0].Grade) !== scholar.check ? 'checkSetNamesNoGraderOrAnother'
      : !a || !b ? 'notClearlyWeakOrNotWeak'
      : a !== b ? 'conflict'
      // Our grade is for the whole hadith. The check set's is only for the chain,
      // or for the words of a companion or a successor.
      : ['sound', 'good', 'weak', 'fabricated'].includes(cls) && /in chain|maqtu|mauquf|mursal/i.test(rows[0].Grade) ? 'checkSetLimitsTheGrade'
      : cls === 'fabricated' && !saysFabricated ? 'onlyOurSourceSaysFabricated'
      : 'confirmed';
    h.gradeState = h.why === 'confirmed' ? 'confirmed' : h.why === 'noGradeAnywhere' ? 'none' : 'unconfirmed';
    if (h.gradeState !== 'confirmed') continue;
    h.grade = own[0];
    // The level is not confirmed: sahih (sound) against only hasan (good), or
    // weak in ours against fabricated in the check set.
    const [mine, theirs] = [own[0].grade, rows[0].Grade].map((g) => (/sahih/i.test(g) ? 'sound' : 'good'));
    h.soundOrGood = a === 'ok' && mine !== theirs ? `${mine}, check set says ${theirs}` : null;
    h.weakOrFabricated = a === 'weak' && cls !== 'fabricated' && saysFabricated;
    h.levelDiffers = Boolean(h.soundOrGood || h.weakOrFabricated);
    // Another scholar in the same entry is on the other side of weak or not weak.
    // A grade of only the chain, or of a companion's words, counts by its side too:
    // a reader must not think that nobody disputes the grade.
    const against = h.grades.filter((g) => g.name !== scholar.by && weakOrNot(g.grade) && weakOrNot(g.grade) !== a);
    const direction = a === 'ok' ? 'weak' : 'not weak';
    if (against.length) h.othersDiffer = direction;
    h.othersDifferOnTheWhole = !LIMITED.test(own[0].grade) && against.some((g) => !LIMITED.test(g.grade)) ? direction : null;
  }
  const because = (why) => list.filter((h) => h.why === why).map((h) => h.n);
  gradeAudit[book] = {
    scholar: scholar.by,
    checkedAgainst: scholar.check,
    ...tally(list.map((h) => h.why)),
    heldBack: Object.fromEntries(['conflict', 'checkSetLimitsTheGrade', 'onlyOurSourceSaysFabricated'].map((why) => [why, because(why)])),
    levelDiffers: {
      soundAgainstGood: tally(list.map((h) => h.soundOrGood).filter(Boolean)),
      weakAgainstFabricated: list.filter((h) => h.weakOrFabricated).map((h) => h.n),
    },
    othersDiffer: {
      all: tally(list.map((h) => h.othersDiffer).filter(Boolean)),
      withoutGradesOfOnlyAPart: tally(list.map((h) => h.othersDifferOnTheWhole).filter(Boolean)),
    },
  };
}

function firstUnused(refs, used) {
  for (const ref of refs) {
    for (const [whole] of ref.split(':').pop().matchAll(/\d+/g)) {
      for (let i = 0; i <= 40; i++) {
        const n = i ? whole + letter(i) : whole;
        if (!used.has(n) && carries(ref, n)) return n;
      }
    }
  }
  return null;
}

// 3. Wording: a run of 5 words that no other text has is unconfirmed.
const runs = (list) => {
  const out = [];
  for (let i = 0; i + RUN <= list.length; i++) out.push(list.slice(i, i + RUN).join(' '));
  return out;
};
const confirming = loadConfirming().map(wordList);
const joined = (lists) => lists.map((w) => ` ${w.join(' ')} `);
const base = { runs: new Set(confirming.flatMap(runs)), texts: joined(confirming) };
const bookWords = BOOKS.flatMap((b) => books[b].map((h) => h.words));
const others = {
  books: { runs: new Set(hadeethenc.flatMap((h) => runs(h.words))), texts: joined(hadeethenc.map((h) => h.words)) },
  hadeethenc: { runs: new Set(bookWords.flatMap(runs)), texts: joined(bookWords) },
};
function unconfirmed(list, other) {
  if (!list.length) return [];
  if (list.length < RUN) {
    const t = ` ${list.join(' ')} `;
    return [base, other].some((s) => s.texts.some((x) => x.includes(t))) ? [] : [[0, list.length]];
  }
  const out = [];
  runs(list).forEach((r, i) => {
    if (base.runs.has(r) || other.runs.has(r)) return;
    const last = out.at(-1);
    if (last && i <= last[1]) last[1] = i + RUN;
    else out.push([i, i + RUN]);
  });
  return out;
}
for (const book of BOOKS) for (const h of books[book]) h.unconfirmed = unconfirmed(h.words, others.books);
for (const h of hadeethenc) h.unconfirmed = unconfirmed(h.words, others.hadeethenc);

// 4. HadeethEnc: the English grade says more than the Arabic grade.
const english = readJson(join(cache, 'hadeethenc', 'en.json'));
const arabicGrade = new Map(hadeethenc.map((h) => [h.id, h.grade]));
const unmapped = [...arabicGrade.values()].filter((g) => !gradeMap[g]);
if (unmapped.length) throw new Error(`grade-map.json has no entry for: ${[...new Set(unmapped)].join(' | ')}`);
const englishGradeDiffers = english
  .filter((h) => !['sound', 'good'].includes(gradeMap[arabicGrade.get(h.id)]) && !/chain|said|reported/i.test(h.grade))
  .map((h) => h.id);

// 5. Write.
const lists = { hadeethenc: hadeethenc.map((h) => ({ ...h, n: h.id, text: h.hadeeth, gradeState: 'source' })), ...books };
for (const [name, list] of Object.entries(lists)) {
  Object.assign(collections[name], {
    textSha256: sha256(list.map((h) => h.text).join('\n')),
    gradeStates: tally(list.map((h) => h.gradeState)),
    withUnconfirmedWords: list.filter((h) => h.unconfirmed.length).length,
  });
}
const audit = {
  collections: Object.fromEntries(['hadeethenc', ...BOOKS].map((c) => [c, collections[c]])),
  grades: gradeAudit,
  hadeethenc: { english: english.length, englishGradeDiffers },
};
// Lists of numbers stay on one line.
const pretty = JSON.stringify(audit, null, 2).replace(/\[\n\s+([^[\]{}]*?)\n\s+\]/g, (_, body) => `[${body.replace(/\n\s+/g, ' ')}]`);
writeFileSync(join(root, 'hadith-data', 'audit.json'), pretty + '\n');
const results = Object.fromEntries(
  Object.entries(lists).map(([c, list]) => [
    c,
    list.map((h) => ({ id: h.id ?? h.hadithnumber, n: h.n, gradeState: h.gradeState, grade: h.grade, levelDiffers: h.levelDiffers, othersDiffer: h.othersDiffer, unconfirmed: h.unconfirmed })),
  ])
);
writeFileSync(join(cache, 'audit-results.json'), JSON.stringify(results));
console.log(pretty.replace(/\[[^\]]{300,}\]/g, (m) => `[${m.split(',').length} numbers]`));
