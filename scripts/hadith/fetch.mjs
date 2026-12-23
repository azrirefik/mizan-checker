// Downloads the hadith sources into .cache/hadith/ (git-ignored).
//
// GitHub and Hugging Face files are pinned: the commit is `version` in
// hadith-data/sources.json and the SHA-256 of each file is below.
//
// HadeethEnc has no pinned address, so its version number is checked instead.
// It allows republishing if the text is not changed, HadeethEnc.com is credited,
// the version is stated, and updates are followed. So never trim or clean its
// text. If this script reports a new version, update sources.json and rebuild.
//
//   npm run hadith:fetch            download everything
//   npm run hadith:fetch -- <dir>   use saved downloads from <dir> where it has them
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cache = join(root, '.cache', 'hadith');
const saved = process.argv[2];
const sources = JSON.parse(readFileSync(join(root, 'hadith-data', 'sources.json'), 'utf8'));
const github = (id) => `${sources[id].url.replace('https://github.com', 'https://raw.githubusercontent.com')}/${sources[id].version}`;
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; data-download)' };
const API = 'https://hadeethenc.com/api/v1';

// [source, cache file, path in the source, name in a folder of saved downloads, SHA-256]
const PINNED = [
  ['hadith-api', 'bukhari.json', 'editions/ara-bukhari.min.json', 'f_bukhari.json', 'f887d8724f75fb6e1d5d29342a173af5346ad9b933173c85e6e3cb570063ea33'],
  ['hadith-api', 'muslim.json', 'editions/ara-muslim.min.json', 'f_muslim.json', '2cb296f3455ff8a3da9f6a0ca3de75da675788b2fb446ad316df297838e48217'],
  ['hadith-api', 'abudawud.json', 'editions/ara-abudawud.min.json', 'f_abudawud.json', '30dd3792ea65abe7fd0be8d568809d4eac04e38cbbd588b9c6055218fe43675f'],
  ['hadith-api', 'tirmidhi.json', 'editions/ara-tirmidhi.min.json', 'f_tirmidhi.json', '22b7ffbbca9beb5d4f108cc0389a3cd16917876b3ceb32993c46e1554afd871b'],
  ['hadith-api', 'nasai.json', 'editions/ara-nasai.min.json', 'f_nasai.json', '18294d8da9ec9a735719f26709858ac30657c1122f6a39d179f128bfc59ecb80'],
  ['hadith-api', 'ibnmajah.json', 'editions/ara-ibnmajah.min.json', 'f_ibnmajah.json', '495fcccdea5f2d157794d2b1bd1eaa0e0a5ff5aeb6be2d7817de8f25e3b3349c'],
  ['hadith-api', 'info.json', 'info.json', 'info.json', 'cf1ced267ada8f606f95eb84e2b6ddfa87bfa2a6a9dd4cb2a5d9a8c1734f10fb'],
  ...[
    ['bukhari', 'Sahih_Al-Bukhari/sahih_al-bukhari', 'e78f8ea42c4bdf58027a2b634b0d19393f4a3232645ed79887959a2978685317'],
    ['muslim', 'Sahih_Muslim/sahih_muslim', 'dfa4ba5de748f21384c30d6d36fd315de0bdb778158aa475aef17f1f88f7eb31'],
    ['abudawud', 'Sunan_Abu-Dawud/sunan_abu-dawud', '60ab2b9684161c54cbf4137aa4ac3af20dc16d2858856e55371be98534f274ff'],
    ['tirmidhi', 'Sunan_Al-Tirmidhi/sunan_al-tirmidhi', '2a7a0d041bc859fd113ace013d5693b70de61e484c262c331772c1376836f357'],
    ['nasai', 'Sunan_Al-Nasai/sunan_al-nasai', 'b04f7fbebf59c46a706c96fa1c62a611a19bdb6c25f74a99d271da98ebe79828'],
    ['ibnmajah', 'Sunan_Ibn-Maja/sunan_ibn-maja', 'd64184e8a33f43127d046727fe97c8036e82fd4ba342af0953e36a552e432ded'],
  ].map(([b, p, sha]) => ['open-hadith-data', `${b}.csv`, `${p}_ahadith.utf8.csv`, `ext/ohd/${p}_ahadith.utf8.csv`, sha]),
  ['islamiceval', 'six_hadith_books.json', 'Corpora/six_hadith_books.json', 'ext/q26/Corpora/six_hadith_books.json', '92ba74e2847a3ac10c4ba25835bc7c16c7a449cd7594828da585437e61cca6cc'],
  ...[
    ['bukhari', 'Sahih al-Bukhari', '8183491ca95f28072254f84687a81fded4c484d3c54c1d0aa7e42191601af05d'],
    ['muslim', 'Sahih Muslim', '1484b90749b56444095a6bcec2532f001ae1a09226913484580fecf7e6fa55b8'],
    ['abudawud', 'Sunan Abi Dawud', '09601c63ceb771718391f7c84016faf3491132a046b7731ec9aabc3c3f038cbb'],
    ['tirmidhi', 'Jami` at-Tirmidhi', 'b17d9accb861b9eac5f3b8494ff6ee38bffb7f90b08eb77bc2e610c5bb25d693'],
    ['nasai', "Sunan an-Nasa'i", 'eab74624bbbe54316342620a4344d76faf02ec3db39b2880d13a9c155f7035b4'],
    ['ibnmajah', 'Sunan Ibn Majah', '40bfd932744bb4a3e40160af3d7365435c5f383ee900c952f36e9ff412abfad0'],
  ].map(([b, p, sha]) => ['sunnah-check', `${b}.json`, `${p}.json`, `ext/mee/${b}.json`, sha]),
];
const EXPECTED = { ar: 3574, en: 2328, entries: 34532, withText: 34153 };

async function get(url, init = {}) {
  let error;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 2000 * attempt));
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(120_000), ...init });
      if (res.status < 400) return res;
      error = new Error(`HTTP ${res.status}`);
    } catch (e) {
      error = e;
    }
  }
  throw new Error(`${url}: ${error.message}`);
}
const getJson = async (url) => (await get(url)).json();

/** Run fn over the list with at most `size` at a time. The first failure stops the script. */
async function pool(list, size, fn) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < list.length) {
        const i = next++;
        out[i] = await fn(list[i]);
      }
    })
  );
  return out;
}

function save(source, file, body) {
  mkdirSync(join(cache, source), { recursive: true });
  writeFileSync(join(cache, source, file), body);
}
const fromSaved = (name) => (saved && existsSync(join(saved, name)) ? readFileSync(join(saved, name)) : null);

function checkCount(what, got, expected) {
  if (got < expected * 0.99) throw new Error(`${what}: ${got}, expected about ${expected}`);
  console.log(`${what}: ${got}`);
}

async function pinned([source, file, path, savedName, sha]) {
  const base = source === 'sunnah-check' ? `${sources[source].url}/resolve/${sources[source].version}` : github(source);
  const body = fromSaved(savedName) ?? Buffer.from(await (await get(`${base}/${encodeURI(path)}`)).arrayBuffer());
  const got = createHash('sha256').update(body).digest('hex');
  if (got !== sha) throw new Error(`${source}/${file}: SHA-256 is ${got}, expected ${sha}`);
  save(source, file, body);
}

/** The version is in the name and first lines of HadeethEnc's own download files. */
async function checkVersion(lang) {
  const res = await get(`https://hadeethenc.com/en/browse/download/${lang}/csv`, { headers: { ...HEADERS, Range: 'bytes=0-600' } });
  const version = res.url.match(/-(v[\d.]+)\.csv$/)?.[1];
  const reader = res.body.getReader();
  const head = new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  const updated = head.match(/Last update: (\d{4}-\d\d-\d\d)/)?.[1];
  const { version: want, updated: date } = sources.hadeethenc;
  if (version !== want[lang] || updated !== date[lang])
    throw new Error(`HadeethEnc ${lang} is ${version} of ${updated}, sources.json has ${want[lang]} of ${date[lang]}. Update sources.json and rebuild.`);
  console.log(`HadeethEnc ${lang}: ${version}, updated ${updated}`);
}

async function hadeethenc() {
  await Promise.all(['ar', 'en'].map(checkVersion));
  const one = (language) => async (id) => {
    const h = await getJson(`${API}/hadeeths/one/?language=${language}&id=${id}`);
    if (h.id !== id || !h.hadeeth?.trim() || !h.grade?.trim()) throw new Error(`HadeethEnc ${language} ${id}: missing or incomplete`);
    return h;
  };
  const load = async (language, ids) => {
    const kept = fromSaved(`${language}_full.json`);
    const list = kept ? JSON.parse(kept) : await pool(await ids(), 6, one(language));
    save('hadeethenc', `${language}.json`, JSON.stringify(list));
    checkCount(`HadeethEnc ${language}`, list.length, EXPECTED[language]);
    return list;
  };
  const ar = await load('ar', async () => {
    const ids = new Set();
    for (let category = 1; category <= 7; category++) {
      for (let page = 1, last = 1; page <= last; page++) {
        const body = await getJson(`${API}/hadeeths/list/?language=ar&category_id=${category}&page=${page}&per_page=2000`);
        last = Number(body.meta.last_page);
        for (const h of body.data) ids.add(h.id);
      }
    }
    return [...ids];
  });
  const want = ar.filter((h) => h.translations.includes('en')).map((h) => h.id);
  const en = await load('en', async () => want);
  const have = new Set(en.map((h) => h.id));
  const missing = want.filter((id) => !have.has(id));
  if (missing.length) throw new Error(`HadeethEnc en: missing ${missing.join(', ')}`);
}

await Promise.all([pool(PINNED, 6, pinned), hadeethenc()]);

const books = PINNED.filter(([source, file]) => source === 'hadith-api' && file !== 'info.json')
  .flatMap(([source, file]) => JSON.parse(readFileSync(join(cache, source, file), 'utf8')).hadiths);
checkCount('hadith-api entries', books.length, EXPECTED.entries);
checkCount('hadith-api entries with text', books.filter((h) => h.text.trim()).length, EXPECTED.withText);
