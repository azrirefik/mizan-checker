# Mizan

LLMs hallucinate Quran verses. Not slightly wrong, completely fabricated - Arabic text that looks legit but doesn't exist anywhere in the Quran. I built this to catch that.

Turns out the fix is a normalization pipeline and a lookup table. Strip diacritics, normalize letter variants (alef, yeh, ta marbuta, hamza carriers), collapse whitespace, then check against a pre-computed index of all 6,236 verses. If it's not in the index, it's not Quran.

## Try it

- **Web app** - [azri.work/mizan-checker](https://azri.work/mizan-checker/) - paste Arabic text or a whole AI answer, get a verdict for each quote and its surah:ayah. Installable PWA that works offline after the first visit.
- **Chrome extension** - auto-detects and validates Quran quotes on any webpage. Not on the Chrome Web Store yet: load `extension/` unpacked from `chrome://extensions` (Developer mode).
- **npm package** - [`npm install mizan-checker`](https://www.npmjs.com/package/mizan-checker)
- **Browser script** - `https://azri.work/mizan-checker/mizan.js` exposes `window.Mizan.QuranValidator`, the same engine with the verse data built in (about 1.1 MB gzipped). Rebuilt from `src/` with `npm run build:browser`; CI fails if it drifts.
- **REST API** - FastAPI service (`api/`) with `GET /health`, `POST /validate`, `POST /validate/answer` (a whole AI answer, one verdict per quote) and `POST /validate/batch`. Self-host it with the included Dockerfile (a `railway.json` is there for Railway).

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

`referenceCheck` is `matches`, `mismatch` (the cited verse exists but does not contain the quote; `citedText` has what it really says), `not_found` (no such verse) or `none` (no reference given).

### With LLM output

```ts
import { LLMProcessor, SYSTEM_PROMPTS } from 'mizan-checker';

const processor = new LLMProcessor({ autoCorrect: true });
const result = processor.process(llmResponse);

if (!result.allValid) {
  console.log('Corrected:', result.correctedText);
}
```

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
```

`data/` is the source of truth. After changing it, run `npm run sync-data` to update the copies in `docs/`, `extension/` and `api/`.

## License

[MIT](LICENSE)
