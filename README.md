# Mizan

LLMs hallucinate Quran verses. Not slightly wrong, completely fabricated - Arabic text that looks legit but doesn't exist anywhere in the Quran. I built this to catch that.

Turns out the fix is a normalization pipeline and a lookup table. Strip diacritics, normalize letter variants (alef, yeh, ta marbuta, hamza carriers), collapse whitespace, then check against a pre-computed index of all 6,236 verses. If it's not in the index, it's not Quran.

## Try it

- **Web app** - [azri.work/mizan-checker](https://azri.work/mizan-checker/) - paste Arabic text or a whole AI answer, get a verdict for each quote and its surah:ayah. Installable PWA that works offline after the first visit.
- **Hadith module** (new in V2, web only) - [azri.work/mizan-checker/hadith.html](https://azri.work/mizan-checker/hadith.html) - paste an Arabic hadith, see if the wording is the same as a known one, and the grade scholars gave it. [More below](#hadith-module).
- **Chrome extension** - auto-detects and validates Quran quotes on any webpage. Not on the Chrome Web Store yet: load `extension/` unpacked from `chrome://extensions` (Developer mode).
- **npm package** - [`npm install mizan-checker`](https://www.npmjs.com/package/mizan-checker)
- **Browser script** - `https://azri.work/mizan-checker/mizan.js` exposes `window.Mizan.QuranValidator`, the same engine with the verse data built in (about 1.3 MB gzipped). Rebuilt from `src/` with `npm run build:browser`; CI fails if it drifts.
- **REST API** - FastAPI service (`api/`) with `GET /health`, `POST /validate`, `POST /validate/answer` (a whole AI answer, one verdict per quote) and `POST /validate/batch`. Self-host it with the included Dockerfile (a `railway.json` is there for Railway).

## Hadith module

V2 adds a Hadith page to the web app, and only there. The npm package, the REST API and the Chrome extension do not check hadiths.

You paste the Arabic text an AI gave you. Mizan compares the wording with 37,605 hadiths from seven collections: HadeethEnc, Bukhari, Muslim, Abu Dawud, Tirmidhi, Nasa'i and Ibn Majah. It answers in this order: wording, grade, details. Everything runs in the browser, in a web worker. The text is not sent anywhere.

It is new. The texts and grades were compared between data sources by computer. A hadith specialist has not reviewed them yet, and no grade was checked against a printed book. Mizan does not give its own grades. For Abu Dawud, Tirmidhi, Nasa'i and Ibn Majah, a grade shows only when two separate records of this scholar's grade agree on weak or not weak. That is 17,177 of 19,169 hadiths. The two records may not be independent, and nobody has compared them with the printed books. For 1,912 of these grades, another scholar in the same source grades the hadith the other way, and the page says "Scholars differ".

When the wording is the same and your text names a book ("reported by Muslim"), Mizan also says if that book has the words. It never says that a book is wrong, because a book can have the hadith in other words, and our copies have gaps.

"Not found" means the text is not in these collections. It does not prove that it is false.

Measured on hadith quotes of 3 words or more from real AI answers, labelled by the authors of the sets:

| Mizan says | IslamicEval 2026, correct (2,919) | IslamicEval 2026, incorrect (4,656) | IslamicEval 2025, correct (90) | IslamicEval 2025, incorrect (154) |
|---|---|---|---|---|
| Same wording | 2,344 (80%) | 88 (1.9%) | 52 | 16 |
| Wording differs | 320 (11%) | 309 (7%) | 22 | 20 |
| Not found | 254 (9%) | 4,254 (91%) | 16 | 117 |
| Quran verse | 0 | 4 | 0 | 1 |
| Too short to check | 1 | 1 | 0 | 0 |

- The rules were chosen with the 2026 set. The 2025 set was not used while building, and its results are weaker: 82% of the correct quotes were found, against 91%.
- 88 quotes labelled incorrect in the 2026 set got "Same wording". We read these 88 against the source text. In 80 the words are in the source as pasted, and the label is about something else, such as another version of the hadith or a verse that the hadith quotes. 7 are unclear and 1 is a clear error. No hadith specialist has checked this.
- 13 of the 16 in the 2025 set are one hadith whose grade is disputed.
- For 28 of the 2,344 and 25 of the 88, only a part of the quote was compared. The page says when this happens.
- 13,000 real hadiths were changed on purpose. No changed words were reported as the same wording. Changed texts that are themselves in a source are not counted. In 596 cases the change was in the introduction, so only the rest was compared, and the page says so.

Limits: vowel marks and some spelling differences are not compared, translations are not checked, and the hadith number the AI named is not checked. The [methodology page](https://azri.work/mizan-checker/methodology.html#hadith) has the rules and the audit.

Sources:

- [HadeethEnc.com](https://hadeethenc.com), Arabic v1.9.0 and English v1.25.0: texts, grades, English and explanations, unchanged.
- [hadith-api by fawazahmed0](https://github.com/fawazahmed0/hadith-api), version `df57907`: texts of the six books and scholars' grades.
- [IslamicEval 2026](https://github.com/Watheq9/IslamicEval2026), version `d2db5e2`, CC BY 4.0: `gaps.json` has the words that its copy of the six books has and ours does not, in a plain spelling. They are used to check a named book, and never shown. Its answers are used for measuring. `test-data/hadith-quotes.json` holds its hadith quotes and labels.

The MIT license covers the code, not the hadith texts, grades or translations. The credits and the audit are in `hadith-data/`. To report a mistake, [open an issue](https://github.com/azrirefik/mizan-checker/issues/new?title=Hadith%20module).

## How it actually works

```
Input: "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ" (with diacritics)
  |
  v  NFKD + strip bidi markers + remove diacritics + normalize variants
  |
"بسم الله الرحمن الرحيم"
  |
  v  lookup in Map<normalized_text, Verse[]>
  |
Match: 1:1 (Al-Fatiha)
  |
  v  return authentic Uthmani text
  |
"بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ"
```

Every verse is indexed twice: in Uthmani script, and in standard modern (imla'i) spelling from Tanzil's simple-clean text. AI models and keyboards write the modern form (الكتاب, الصلاة, يا قوم where the mushaf has ٱلْكِتَٰبُ, ٱلصَّلَوٰةَ, يَٰقَوْمِ), so both have to be real lookups. Both are the actual Quran text, so a match in either can never let invented wording through.

The normalization handles: alef variants (ا/أ/إ/آ/ٱ), yeh/alef maqsura (ي/ى), ta marbuta/heh (ة/ه), hamza carriers, tatweel, and small letters. Basmala is pre-stripped from verse 1 of each surah (except Al-Fatiha where verse 1 IS the Basmala, and At-Tawbah which has no Basmala) so lookups work regardless of whether the input includes it.

If a verse doesn't match at all, fabrication analysis kicks in: greedy longest-contiguous-match against the full Quran corpus to show exactly which words are real and which are invented.

## Quick start

```ts
import { QuranValidator } from 'mizan-checker';

const validator = new QuranValidator();
const result = validator.validate("بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ");
// { isValid: true, reference: "1:1", matchType: "exact" }
```

### A whole AI answer

People paste what an AI told them: modern spelling, several quotes, English in between, and a surah:ayah that may be wrong. `validateAnswer` finds each quote, validates it, and checks it against the reference given for it.

```ts
const r = validator.validateAnswer(
  'The Quran says: "إن مع العسر يسرا" (94:8). It also says: "لا يكلف الله نفسا إلا وسعها" (2:286).'
);
r.quotes.map((q) => [q.validation.reference, q.citedReference, q.referenceCheck]);
// [["94:6", "94:8", "mismatch"], ["2:286", "2:286", "matches"]]
r.allValid; // false
```

`referenceCheck` is `matches`, `mismatch` (the cited verse exists but does not contain the quote; `citedText` has what it really says), `not_found` (no such verse) or `none` (no verse reference given). A number after a hadith source, like "Sahih al-Bukhari 1:1", is not a verse. It goes in `hadithReference`, and `allValid` is `false` because no verse number was checked for that quote.

In a reply that is written in Arabic, a quote is the text in quotation marks or brackets (`" "`, `« »`, `﴿ ﴾`, `{ }`), after words like "قال الله تعالى:", with vowel marks, or a sentence that is a verse or close to one. The other sentences are in `r.unchecked`, and `allValid` says nothing about them, so show them or read them. When a reply has no quotes of this kind, all its Arabic is checked, except titles and the lines around a list. Sentences in Urdu, Persian or Jawi are never checked. They are in `r.unchecked` too.

### With LLM output

Run each reply through `LLMProcessor` before you show it. It gives each Arabic quote the same check as `validateAnswer`, and can also put the Uthmani text in the reply.

```ts
import { LLMProcessor } from 'mizan-checker';

const processor = new LLMProcessor();
const result = processor.process(llmResponse);

if (result.allValid) {
  show(result.correctedText); // right verses, in Uthmani spelling
} else {
  const wrong = ['mismatch', 'not_found'];
  const bad = result.quotes.filter((q) => !q.isValid || wrong.includes(q.referenceCheck));
  // hide these quotes, or ask the model again
}
```

- `correctedText` never repairs a verse that is not real. The bad quote stays in the text, so look at `allValid` first.
- A wrong reference is replaced only when the words are in one place in the Quran. If not, it is in `warnings`.
- Every Arabic quote is read as a verse, so a hadith in the reply also makes `allValid` false. Its `hadithReference` has the hadith number, if the reply gives one in the form 1:1.
- Translations are not checked. A reply with no Arabic quote has an empty `quotes` and `allValid` true.
- `SYSTEM_PROMPTS.xml` asks the model to put each verse in a `<quran ref="2:255">` tag. This makes it clear what is a verse.
- **Replies in Arabic:** the same rule as in `validateAnswer` applies. The sentences that were not checked are in `warnings`. If your model uses the tags of the system prompt, you can set `new LLMProcessor({ scanUntagged: false })`. Then only tagged verses, verses with a reference and verses after words like "Allah says" are checked.

Before 1.6.0, `LLMProcessor` left out quotes that are not in the Quran and returned `allValid: true` for them. It also added the Basmala to the first verse of a surah. Please update if you use it.

## What I learned

- Arabic text normalization is surprisingly deep. Unicode has multiple representations for the same visual character, and every Quran data source uses slightly different encoding.
- The Basmala edge case was the hardest bug. AlQuran.cloud's data prepends Basmala to verse 1 of every surah, so "قُلْ هُوَ ٱللَّهُ أَحَدٌ" (112:1) wouldn't match until I pre-stripped it during indexing.
- Substring matching is a trap. My first approach scanned all 6,236 verses on every failed lookup. O(n) with false positive risk. Pre-computed hash map is the right answer.

## Limitations

- Quran data is from [AlQuran.cloud](https://alquran.cloud/api): Uthmani script, plus Tanzil simple-clean for modern spelling. Text that mixes the two spellings inside one verse, or other scripts such as Indopak, may not match.
- The English translation is Saheeh International (Noor International Center) from [QuranEnc.com](https://quranenc.com/en/browse/english_saheeh), version 1.1.2, unchanged and with its footnotes. If you show `translation`, also show `translationNotes` and the credit in `TRANSLATION_SOURCE`. The MIT license covers the code, not the translation. Update it with `npm run add-translation`.
- Separate verses pasted one per line are checked line by line, so each gets its own verdict. Mizan does not claim they form one passage.
- The LLM benchmark framework (`benchmark/`) is built, but no models have been run yet, so there are no published results.
- The Chrome extension isn't on the Chrome Web Store yet, and it uses an older copy of the validator (no muqatta'at detection).

## Development

```bash
npm ci
npm test            # vitest
npm run typecheck
npm run build       # tsup -> dist/
npm run check-data  # all Quran data copies match data/
npm run build:browser  # docs/mizan.js and docs/mizan-hadith.js
```

`data/` is the source of truth. After changing it, run `npm run sync-data` to update the copies in `docs/`, `extension/` and `api/`.

## License

[MIT](LICENSE)
