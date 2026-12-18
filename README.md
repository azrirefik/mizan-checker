# Mizan

LLMs hallucinate Quran verses. Not slightly wrong, completely fabricated - Arabic text that looks legit but doesn't exist anywhere in the Quran. I built this to catch that.

Turns out the fix is a normalization pipeline and a lookup table. Strip diacritics, normalize letter variants (alef, yeh, ta marbuta, hamza carriers), collapse whitespace, then check against a pre-computed index of all 6,236 verses. If it's not in the index, it's not Quran.

## Try it

- **Web app** - [azri.work/mizan-checker](https://azri.work/mizan-checker/) - paste Arabic text, get instant validation. Installable PWA that works offline after the first visit.
- **Chrome extension** - auto-detects and validates Quran quotes on any webpage. Not on the Chrome Web Store yet: load `extension/` unpacked from `chrome://extensions` (Developer mode).
- **npm package** - [`npm install mizan-checker`](https://www.npmjs.com/package/mizan-checker)
- **REST API** - FastAPI service (`api/`) with `GET /health`, `POST /validate` and `POST /validate/batch`. Self-host it with the included Dockerfile (a `railway.json` is there for Railway).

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

The normalization handles: alef variants (ا/أ/إ/آ/ٱ), yeh/alef maqsura (ي/ى), ta marbuta/heh (ة/ه), hamza carriers, tatweel, and small letters. Basmala is pre-stripped from verse 1 of each surah (except Al-Fatiha where verse 1 IS the Basmala, and At-Tawbah which has no Basmala) so lookups work regardless of whether the input includes it.

If a verse doesn't match at all, fabrication analysis kicks in: greedy longest-contiguous-match against the full Quran corpus to show exactly which words are real and which are invented.

## Quick start

```ts
import { QuranValidator } from 'mizan-checker';

const validator = new QuranValidator();
const result = validator.validate("بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ");
// { isValid: true, reference: "1:1", matchType: "exact" }
```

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

- Quran data is from [AlQuran.cloud](https://alquran.cloud/api) (Uthmani script). Different Quran texts (Indopak, Simple) may normalize differently.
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
