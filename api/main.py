import json
import re
import unicodedata
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

app = FastAPI(title="Quran Checker API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Data loading ──
DATA_PATH = Path(__file__).parent / "quran-verses.min.json"

verses = []
verse_map: dict[str, list[dict]] = {}
corpus_text = ""

# Same rules as cleanQuranInput in src/normalizer.ts: drop ayah numbers in any
# script, ayah brackets, the end-of-ayah sign, punctuation, quotes and
# non-Arabic text, and map Persian ی/ک to Arabic. None of these occur in the
# Quran text, so removing them cannot make a fake passage match.
_INVISIBLE = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u061c]")
_NON_QURAN_CHARS = re.compile(
    r"[^\u0621-\u063A\u0640-\u065F\u066E\u066F\u0670-\u06D3\u06D5-\u06DC"
    r"\u06DF-\u06E8\u06EA-\u06EF\u06FA-\u06FC\u0750-\u077F\u08A0-\u08FF\s]"
)


def clean_quran_input(text: str) -> str:
    s = unicodedata.normalize("NFKC", text)
    s = _INVISIBLE.sub("", s)
    s = s.replace("\u06CC", "\u064A").replace("\u06A9", "\u0643")
    s = _NON_QURAN_CHARS.sub(" ", s)
    return re.sub(r"\s+", " ", s).strip()


def norm_key(text: str) -> str:
    s = unicodedata.normalize("NFKD", text)
    s = re.sub(r"[\u200c\u200d\u200e\u200f\u061c]", "", s)
    s = re.sub(r"[\u064B-\u065F\u0670\u06D6-\u06ED]", "", s)
    s = re.sub(r"[أإآٱ]", "ا", s)
    s = re.sub(r"ءا", "ا", s)  # ponytail: hamza+alef in Quranic "ءامنوا" collapses to "ا"
    s = re.sub(r"[ى]", "ي", s)
    s = re.sub(r"[ة]", "ه", s)
    s = re.sub(r"[ؤ]", "و", s)
    s = re.sub(r"[ئ]", "ي", s)
    s = re.sub(r"[\u0640\u06E5\u06E6]", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    # The vocative before أيها/أيتها is one word in Uthmani script and two in
    # modern spelling. Join it everywhere so both spellings produce one key.
    s = re.sub(r"(^| )يا (ايها|ايتها)(?= |$)", r"\1يا\2", s)
    s = re.sub(r"(^| )ياايها(?= |$)", r"\1يايها", s)
    s = re.sub(r"(^| )ياايتها(?= |$)", r"\1يايتها", s)
    return s

def exact_key(text: str) -> str:
    s = unicodedata.normalize("NFKD", text)
    s = re.sub(r"[\u200c\u200d\u200e\u200f\u061c]", "", s)
    s = re.sub(r"\u0671", "\u0627", s)
    s = re.sub(r"\u0670", "", s)
    s = re.sub(r"[\u0640\u06E5\u06E6]", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s

def load_data():
    global verses, verse_map, corpus_text
    with open(DATA_PATH, "r", encoding="utf-8") as f:
        verses = json.load(f)
    parts, parts_imlaei = [], []

    def add_key(k: str, v: dict) -> None:
        lst = verse_map.setdefault(k, [])
        if not any(x is v for x in lst):
            lst.append(v)

    for v in verses:
        key = norm_key(v["text"])
        add_key(key, v)
        parts.append(key)
        # Same verse in modern (imla'i) spelling, the way AI writes it
        if v.get("textImlaei"):
            ik = norm_key(v["textImlaei"])
            add_key(ik, v)
            parts_imlaei.append(ik)

    # Pre-compute Basmala-stripped keys for verse-1s
    # AlQuran.cloud prepends Basmala to verse 1 of every Surah (except At-Tawbah).
    # Without this, "قُلْ هُوَ ٱللَّهُ أَحَدٌ" won't match 112:1 because the stored
    # text is "بسمله + قُلْ هُوَ ٱللَّهُ أَحَدٌ".
    first = next((v for v in verses if v["surah"] == 1 and v["ayah"] == 1), None)
    if first:
        basmala = first["text"]
        basmala_imlaei = first.get("textImlaei")
        for v in verses:
            if v["ayah"] != 1 or v["surah"] == 1:
                continue
            if v["text"].startswith(basmala):
                stripped = v["text"][len(basmala):].strip()
                if stripped:
                    v["displayText"] = stripped
                    add_key(norm_key(stripped), v)
            if basmala_imlaei and v.get("textImlaei", "").startswith(basmala_imlaei + " "):
                stripped = v["textImlaei"][len(basmala_imlaei):].strip()
                if stripped:
                    v["_imlaeiBody"] = stripped
                    add_key(norm_key(stripped), v)

    corpus_text = " ".join(parts) + " " + " ".join(parts_imlaei)

# Pre-compute verse-level normalized texts for partial + multi-verse matching
def _populate_verse_keys():
    global verse_keys
    verse_keys = [(v, norm_key(v.get("displayText", v["text"]))) for v in verses]
    # Modern spelling keys follow the Uthmani ones, so a verse can be found in
    # either spelling.
    for v in verses:
        if not v.get("textImlaei"):
            continue
        k = norm_key(v.get("_imlaeiBody", v["textImlaei"]))
        if k != norm_key(v.get("displayText", v["text"])):
            verse_keys.append((v, k))

load_data()
_populate_verse_keys()

# Ayah count per surah, and verses grouped by identical normalized text
# (55:13 and its repeats, surahs that open with the same letters).
surah_counts: dict[int, int] = {}
for _v in verses:
    surah_counts[_v["surah"]] = max(surah_counts.get(_v["surah"], 0), _v["ayah"])
same_text_index: dict[str, list[dict]] = {}
key_by_ref: dict[str, str] = {}
for _v, _vk in verse_keys:
    _k = _vk.replace(" ", "")
    if f"{_v['surah']}:{_v['ayah']}" in key_by_ref:
        continue
    key_by_ref[f"{_v['surah']}:{_v['ayah']}"] = _k
    same_text_index.setdefault(_k, []).append(_v)

# ── Models ──
class ValidateRequest(BaseModel):
    text: str

class WordAnalysis(BaseModel):
    word: str
    is_fabricated: bool

class FabricationResult(BaseModel):
    total_words: int
    fabricated_words: int
    fabricated_ratio: float

class VerseSegment(BaseModel):
    reference: str
    surah: int
    ayah: int
    matched_text: str

# ponytail: hardcoded muqatta'at, 14 known combinations across 29 surahs
MUQATTAAT = {
    "ص": [38],
    "ق": [50],
    "ن": [68],
    "طه": [20],
    "طس": [27],
    "يس": [36],
    "حم": [40, 41, 42, 43, 44, 45, 46],
    "الم": [2, 3, 29, 30, 31, 32],
    "الر": [10, 11, 12, 14, 15],
    "طسم": [26, 28],
    "المص": [7],
    "المر": [13],
    "كهيعص": [19],
    "حم عسق": [42],
}


class ValidationResult(BaseModel):
    is_valid: bool
    match_type: str  # "exact" | "normalized" | "partial" | "multi_verse" | "muqattaat" | "none"
    reference: str | None = None
    matched_text: str | None = None
    translation: str | None = None
    # Footnotes that belong to the translation. Show both together.
    translation_notes: str | None = None
    corrected_text: str | None = None
    normalized_input: str | None = None
    word_analysis: list[WordAnalysis] | None = None
    fabrication: FabricationResult | None = None
    suggestions: list[str] | None = None
    partial_matches: list[str] | None = None
    partial_count: int | None = None
    multi_verse: list[VerseSegment] | None = None
    unmatched_words: list[str] | None = None
    muqattaat_surahs: list[int] | None = None
    # multi_verse only: True when the verses appear in this order in the Quran.
    # Verses stitched together from different places are never reported valid.
    consecutive: bool | None = None

class AnswerQuote(BaseModel):
    text: str
    start_index: int
    end_index: int
    validation: ValidationResult
    cited_reference: str | None = None
    # "matches" | "mismatch" | "not_found" | "none"
    reference_check: str = "none"
    # The number after a hadith source, like "1:1" in "Sahih al-Bukhari 1:1". Not a verse, so not checked.
    hadith_reference: str | None = None
    cited_text: str | None = None
    cited_translation: str | None = None
    cited_translation_notes: str | None = None


class AnswerCheck(BaseModel):
    quotes: list[AnswerQuote]
    all_valid: bool


# ── Logic ──
def analyze_fabrication(text: str) -> tuple[list[WordAnalysis], FabricationResult]:
    key = norm_key(text)
    words = key.split()
    if not words:
        return [], FabricationResult(total_words=0, fabricated_words=0, fabricated_ratio=0)

    results = []
    i = 0
    while i < len(words):
        lo, hi, best = 1, len(words) - i, 0
        while lo <= hi:
            mid = (lo + hi) // 2
            candidate = " ".join(words[i : i + mid])
            if candidate in corpus_text:
                best = mid
                lo = mid + 1
            else:
                hi = mid - 1

        if best > 0:
            for j in range(i, i + best):
                results.append(WordAnalysis(word=words[j], is_fabricated=False))
            i += best
        else:
            results.append(WordAnalysis(word=words[i], is_fabricated=True))
            i += 1

    fab_count = sum(1 for w in results if w.is_fabricated)
    return results, FabricationResult(
        total_words=len(results),
        fabricated_words=fab_count,
        fabricated_ratio=fab_count / len(results) if results else 0,
    )


def find_partial_matches(trimmed_key: str, limit: int = 3) -> tuple[list[str], int]:
    """Find verses whose normalized text contains trimmed_key as a substring.
    Also matches when the input has a space that's not in the verse (e.g.,
    user types 'يا ايها' but verse has 'يايها'). Returns (top_references, total_count)."""
    if not trimmed_key or len(trimmed_key) < 2:
        return [], 0
    no_space = trimmed_key.replace(" ", "")
    refs = []
    seen: set[int] = set()
    for v, verse_key in verse_keys:
        if id(v) in seen:
            continue
        if whole_word_match(verse_key, trimmed_key, no_space):
            seen.add(id(v))
            if len(refs) < limit:
                refs.append(f"{v['surah']}:{v['ayah']}")
    return refs, len(seen)


def whole_word_match(verse_key: str, key: str, key_no_space: str) -> bool:
    """Whole words only, so a fragment cut from inside a word never counts."""
    if f" {key} " in f" {verse_key} ":
        return True
    words = verse_key.split(" ")
    starts, ends, off = set(), set(), 0
    for w in words:
        starts.add(off)
        off += len(w)
        ends.add(off)
    vns = "".join(words)
    i = vns.find(key_no_space)
    while i != -1:
        if i in starts and i + len(key_no_space) in ends:
            return True
        i = vns.find(key_no_space, i + 1)
    return False


def follows(prev, cur) -> bool:
    """Does cur come straight after prev in the mushaf? A Basmala (1:1) may sit
    between the end of one surah and the start of the next."""
    if cur["surah"] == prev["surah"] and cur["ayah"] == prev["ayah"] + 1:
        return True
    at_end = prev["ayah"] == surah_counts.get(prev["surah"])
    if at_end and cur["surah"] == prev["surah"] + 1 and cur["ayah"] == 1:
        return True
    return at_end and cur["surah"] == 1 and cur["ayah"] == 1


def _without_leading_basmalas(segs: list[VerseSegment]) -> list[VerseSegment]:
    out = []
    for i, seg in enumerate(segs):
        nxt = segs[i + 1] if i + 1 < len(segs) else None
        if seg.surah == 1 and seg.ayah == 1 and nxt and nxt.ayah == 1 and nxt.surah != 1:
            continue
        out.append(seg)
    return out


def order_segments(segs: list[VerseSegment]) -> list[VerseSegment] | None:
    """Segments in mushaf order, or None when the verses were stitched together
    from different places. Verses with identical text may be swapped to find
    the order; swapping never changes what text matched."""
    seq = _without_leading_basmalas(segs)
    if not seq:
        return None
    options = []
    for seg in seq:
        lst = same_text_index.get(key_by_ref.get(f"{seg.surah}:{seg.ayah}", ""), [])
        self_v = [v for v in lst if v["surah"] == seg.surah and v["ayah"] == seg.ayah]
        options.append(self_v + [v for v in lst if v not in self_v])
    for start in options[0]:
        chain = [start]
        for opts in options[1:]:
            nxt = next((v for v in opts if follows(chain[-1], v)), None)
            if nxt is None:
                break
            chain.append(nxt)
        if len(chain) != len(seq):
            continue
        swap = {id(seg): v for seg, v in zip(seq, chain)}
        out = []
        for seg in segs:
            v = swap.get(id(seg))
            if v is None or (v["surah"] == seg.surah and v["ayah"] == seg.ayah):
                out.append(seg)
            else:
                out.append(VerseSegment(reference=f"{v['surah']}:{v['ayah']}", surah=v["surah"],
                                        ayah=v["ayah"], matched_text=v.get("displayText", v["text"])))
        return out
    return None


def verse_range(segs: list[VerseSegment]) -> str:
    """'112:1-4' for one surah, else 'first-last' like '1:7-2:1'."""
    seq = _without_leading_basmalas(segs) or segs
    a, b = seq[0], seq[-1]
    if a.surah == b.surah:
        return a.reference if a.ayah == b.ayah else f"{a.surah}:{a.ayah}-{b.ayah}"
    return f"{a.reference}-{b.reference}"


def find_multi_verse_match(trimmed_key: str) -> tuple[list[VerseSegment], list[str]]:
    """Greedy: map input word sequence to consecutive FULL verse references.
    At each position, find the longest verse whose no-space text exactly
    matches the input starting at pos. Only full verse matches count
    (no partials). Returns (segments, unmatched_words)."""
    words = trimmed_key.split()
    if not words:
        return [], []
    word_char_lens = [len(w) for w in words]
    cumulative = [0]
    for cl in word_char_lens:
        cumulative.append(cumulative[-1] + cl)
    total_chars = cumulative[-1]
    no_space = trimmed_key.replace(" ", "")
    if len(no_space) != total_chars:
        no_space = trimmed_key
    segments: list[VerseSegment] = []
    unmatched: list[str] = []
    pos = 0
    verse_word_lists: list[tuple[dict, list[str]]] = [
        (v, vk.split()) for v, vk in verse_keys
    ]
    while pos < total_chars:
        word_idx = next(i for i, c in enumerate(cumulative[1:]) if c > pos)
        best_v = None
        best_match_chars = 0
        for v, vw in verse_word_lists:
            if not vw:
                continue
            v_no_space = "".join(vw)
            # Check if full verse matches input starting at pos
            if pos + len(v_no_space) > total_chars:
                continue
            if no_space[pos:pos + len(v_no_space)] == v_no_space:
                if len(v_no_space) > best_match_chars:
                    best_match_chars = len(v_no_space)
                    best_v = v
        if best_v and best_match_chars > 0:
            display = best_v.get("displayText", best_v["text"])
            segments.append(VerseSegment(
                reference=f"{best_v['surah']}:{best_v['ayah']}",
                surah=best_v["surah"],
                ayah=best_v["ayah"],
                matched_text=display,
            ))
            pos += best_match_chars
        else:
            unmatched.append(words[word_idx])
            pos += word_char_lens[word_idx]
    return segments, unmatched


def validate_text(text: str) -> ValidationResult:
    trimmed = clean_quran_input(text)
    if not re.search(r"[\u0600-\u06FF]", trimmed):
        return ValidationResult(is_valid=False, match_type="none")

    key = norm_key(trimmed)

    # ponytail: muqatta'at detection, finite known set of 14 combinations
    muq_surahs = MUQATTAAT.get(key)
    if muq_surahs:
        ref = f"{muq_surahs[0]}:1"
        first_v = next((v for v in verses if v["surah"] == muq_surahs[0] and v["ayah"] == 1), None)
        matched = first_v.get("displayText", first_v["text"]) if first_v else trimmed
        return ValidationResult(
            is_valid=True,
            match_type="muqattaat",
            reference=ref,
            matched_text=matched,
            translation=first_v.get("translation") if first_v else None,
            translation_notes=first_v.get("translationNotes") if first_v else None,
            normalized_input=key,
            muqattaat_surahs=muq_surahs,
        )

    matches = verse_map.get(key)

    if matches and len(matches) > 0:
        verse = matches[0]
        display_text = verse.get("displayText", verse["text"])
        is_exact = exact_key(trimmed) == exact_key(display_text)
        return ValidationResult(
            is_valid=True,
            match_type="exact" if is_exact else "normalized",
            reference=f"{verse['surah']}:{verse['ayah']}",
            matched_text=display_text,
            translation=verse.get("translation"),
            translation_notes=verse.get("translationNotes"),
            corrected_text=None if is_exact else display_text,
            normalized_input=key,
            suggestions=[f"{v['surah']}:{v['ayah']}" for v in matches[1:4]] if len(matches) > 1 else None,
        )

    # Try partial-verse matching: input is a substring of some verse's text
    partial_refs, partial_count = find_partial_matches(key)
    if partial_refs:
        return ValidationResult(
            is_valid=True,
            match_type="partial",
            reference=partial_refs[0],
            normalized_input=key,
            partial_matches=partial_refs,
            partial_count=partial_count,
        )

    # Try multi-verse matching: input covers multiple consecutive verses
    mv_segments, mv_unmatched = find_multi_verse_match(key)
    if mv_segments:
        total_input_words = len(key.split())
        matched_input_words = total_input_words - len(mv_unmatched)
        # Require: at least 2 segments, at least 50% of input words matched,
        # and at least 3 words matched.
        if (
            len(mv_segments) >= 2
            and matched_input_words >= max(3, total_input_words * 0.5)
        ):
            ordered = order_segments(mv_segments)
            consecutive = ordered is not None
            segs = ordered or mv_segments
            return ValidationResult(
                is_valid=(len(mv_unmatched) == 0 and consecutive),
                consecutive=consecutive,
                match_type="multi_verse",
                reference=verse_range(segs),
                normalized_input=key,
                multi_verse=segs,
                unmatched_words=mv_unmatched if mv_unmatched else None,
            )

    words, fab = analyze_fabrication(trimmed)
    return ValidationResult(
        is_valid=False,
        match_type="none",
        normalized_input=key,
        word_analysis=words,
        fabrication=fab,
    )


# ── AI answers: split into quotes, check each, compare with its reference ──
# Same rules as validateAnswer in src/validator.ts.
_DIGITS = "0-9\u0660-\u0669\u06F0-\u06F9"
_REFERENCE = re.compile(
    rf"(?<![{_DIGITS}])([{_DIGITS}]{{1,3}})\s*[:：]\s*([{_DIGITS}]{{1,3}})"
    rf"(?:\s*[-–]\s*([{_DIGITS}]{{1,3}}))?(?![{_DIGITS}])"
)
_ARABIC_LETTER = re.compile(
    r"[\u0621-\u064A\u066E-\u06D3\u06D5\u06FA-\u06FC\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]"
)
_ARABIC_BLOCK = re.compile(r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]")


def _to_int(s: str) -> int:
    return int("".join(str(unicodedata.digit(c)) for c in s))


# Hadith sources. "(Sahih al-Bukhari 1:1)" is the number of a hadith, not of a verse.
# They are compared with the text before the number, in lower case and without marks.
# Muslim and Ahmad are also ordinary words, and Ahmad is a name in 61:6, so they need a sign that a book is meant.
# docs/index.html, src/validator.ts and api/main.py have the same list.
_ARABIC = "\u0621-\u064A"
_QUOTE_MARK = "['\u2018\u2019`\u02BB-\u02BF\u00B4]?"
_BOOK_LATIN = (
    "(?<![a-z])(?:al|an|at)?(?:b(?:u|ou|o)(?:kh|k|ch)aa?r(?:ii?|ee|y)|t[iue]rm[ie](?:dh|dz|th|d|z)(?:ii?|ee|y)|nasaa?"
    + _QUOTE_MARK
    + "(?:ii?|ee|y)|(?:abu|abi|aboo|abou)[\\s-]+da"
    + _QUOTE_MARK
    + "a?w?(?:uu?|oo|ou)?d|ibn[iu]?[\\s-]+(?:maa?j[ae]h?|h?ibbaa?n)|ba[iy]haq(?:ii?|ee|y)"
    + "|tabaraa?ni|daa?rimi|muttafaq(?:un?)?\\s+"
    + _QUOTE_MARK
    + "ala[iy]h[ia]?|muwatt?aa?"
    + _QUOTE_MARK
    + "(?:\\s+(?:imam\\s+)?malik)?|riyadh?[a-z\\s'-]{0,6}sal[a-z]{3,8})(?![a-z])"
)
_BOOK_ARABIC = (
    f"(?<![{_ARABIC}])[وفبل]{{0,2}}(?:ال|ل)?(?:بخار[يى]|ترم[ذز][يى]|نسا[يى]{{1,2}}|بيهق[يى]|طبران[يى]|دارم[يى]"
    + f"|موطا(?:\\s+(?:الامام\\s+)?مالك)?|اب[ويا]\\s+داوو?د|ابن\\s+(?:ماج[هة]|حبان)|رياض\\s+الصالحين|متفق\\s+عليه)(?![{_ARABIC}])"
)
_PART = (
    """(?:[\\s(\\[{,\u060C:*_"\u201C\u201D'\u2018\u2019\u00AB\u00BB/#\u2013\u2014-]"""
    + "|(?<![a-z])(?:(?:book of|kitab) (?!allah|god)[a-z]+(?:'[a-z]+)?(?:[ -](?!sura|quran|qur'an|verse|aya|allah|god|baqara|on |for |about |qs )[a-z]+(?:'[a-z]+)?){0,3}"
    + f"|(?:book|bk|vol|volume|kitab|jilid|chapter)(?![a-z])\\.?(?:[\\s:(#]*[{_DIGITS}]{{1,5}}(?![{_DIGITS}:]))?"
    + "|(?:no|nos|num|number|nombor|nomor|hadith|hadeeth|hadis|hadits)(?![a-z])\\.?)"
    + f"|(?<![{_ARABIC}])(?:كتاب(?:\\s+(?!سور[هة]|(?:ال)?اي[هة]|(?:ال)?قران|الله|[ولبف]{{0,2}}(?:قال|قول|يقول|تعال[يى]))[{_ARABIC}]+){{1,4}}"
    + f"|(?:رقم|برقم|(?:ال)?حديث|(?:ال)?جز\u0621|باب|(?:ال)?صفح[هة]|(?:ف[يى]\\s+)?(?:(?:ال)?صحيح|صحيحه|سننه|مسنده)|ج|ص)(?![{_ARABIC}])))"
)
_LIST_LATIN = f"{_BOOK_LATIN}(?:{_PART}{{0,12}}[{_DIGITS}][{_DIGITS}:,;\u060C\u061B\\s\u2013-]{{0,30}})?\\)?\\s*[,;/&]?\\s*(?:(?:and|dan|or)\\s+)?"
_LIST_ARABIC = f"{_BOOK_ARABIC}(?:{_PART}{{0,12}}[{_DIGITS}][{_DIGITS}:,;\u060C\u061B\\s\u2013-]{{0,30}})?\\)?\\s*[,\u060C;\u061B/]?\\s*(?:وايضا\\s+|و\\s*)?"
_LEAD_LATIN = (
    "(?<![a-z])(?:(?:source|reference|ref|sumber)\\**\\s*:\\**\\s*|(?:sahih|saheeh|shahih|shohih|sohih|sunan|musnad(?: of)?|imam|riwayat|h\\.?\\s?r\\.?|oleh"
    + "|hadith|hadeeth|hadis|hadits|(?:reported|narrated|recorded|collected|related|transmitted) by)\\s+)"
)
_LEAD_ARABIC = f"(?<![{_ARABIC}])(?:(?:(?:ال)?مصدر|(?:ال)?مرجع|الحديث|الاستشهاد)\\**\\s*:\\**\\s*|و?(?:صحيح[يى]?|سنن|مسند|الامام|رو[اي]ه|رو[يى]|اخرجه|(?:ال)?حديث)\\s+)"
_OPENING = """^\\s*(?:[-\u2013\u2014*\u2022]\\s+)?|["\u201D\u00BB]\\s*[-\u2013\u2014]\\s*|[(\\[{]\\s*"""
_MUSLIM = (
    f"(?:{_OPENING}|{_LEAD_LATIN}|{_LIST_LATIN}|(?<![a-z])in\\s+)muslim(?![a-z])"
    + f"|(?:{_OPENING}|{_LEAD_ARABIC}|{_LIST_ARABIC}|(?<![{_ARABIC}])و?(?:عند|ف[يى])\\s+)(?:ال)?مسلم(?![{_ARABIC}])"
)
_AHMAD = (
    f"(?:{_LEAD_LATIN}|{_LIST_LATIN})ahm[ae]d(?:\\s+(?:ibn|bin)\\s+hanbal)?(?![a-z])"
    + f"|(?:{_LEAD_ARABIC}|{_LIST_ARABIC})احمد(?:\\s+بن\\s+حنبل)?(?![{_ARABIC}])"
)
_HADITH_BOOK_BEFORE = re.compile(
    f"(?:{_BOOK_LATIN}|{_BOOK_ARABIC}|{_MUSLIM}|{_AHMAD}){_PART}*$"
)


def follows_hadith_book(text: str, index: int) -> bool:
    """Does a hadith source stand right before this position, on the same line?"""
    line = unicodedata.normalize("NFKD", text[max(0, index - 90):index].split("\n")[-1])
    return bool(_HADITH_BOOK_BEFORE.search("".join(c for c in line if unicodedata.category(c)[0] != "M" and unicodedata.category(c) != "Cf").lower()))


def find_references(text: str) -> list[tuple[str, int, int, bool]]:
    """(reference, start, end, is it the number of a hadith) for each pair such as 2:255."""
    out = []
    for m in _REFERENCE.finditer(text):
        a, b, c = m.group(1), m.group(2), m.group(3)
        raw = f"{_to_int(a)}:{_to_int(b)}" + (f"-{_to_int(c)}" if c else "")
        out.append((raw, m.start(), m.end(), follows_hadith_book(text, m.start())))
    return out


# Blessings after a name. Their words are not in the Quran in this order, and they are not a quote.
_BLESSINGS = {
    norm_key(b)
    for b in (
        "صلى الله عليه وسلم",
        "صلى الله عليه وآله وسلم",
        "صلى الله عليه وعلى آله وسلم",
        "عليه الصلاة والسلام",
        "عليه السلام",
        "عليها السلام",
        "عليهم السلام",
        "رضي الله عنه",
        "رضي الله عنها",
        "رضي الله عنهما",
        "عز وجل",
        "جل جلاله",
        "جل وعلا",
    )
}
_AFTER_BLESSING = re.compile(r'[()\[\]:"\u201C\u201D\u00AB\u00BB\uFD3E\uFD3F]')
_BEFORE_NUMBER = re.compile(rf"[{_DIGITS}]{{1,3}}\s*:\s*[{_DIGITS}]")


def is_blessing(text: str, start: int, end: int) -> bool:
    """Is this part a blessing after a name?

    "Umar (X) said" has a blessing. 'Allah says: "X" (98:8)' has a quote, and it is wrong, so it must be checked.
    """
    if norm_key(clean_quran_input(text[start:end])) not in _BLESSINGS:
        return False
    if text[start] in "\uFDFA\uFDFB":
        return True
    i = start - 1
    while i >= max(0, start - 20) and (text[i].isspace() or text[i] in "([*_" or unicodedata.category(text[i]) in ("Mn", "Mc", "Me", "Cf")):
        i -= 1
    if i < max(0, start - 20) or not unicodedata.category(text[i]).startswith("L"):
        return False
    after = text[end:end + 20]
    n = next((k for k, ch in enumerate(after) if unicodedata.category(ch)[0] in "LN"), 20)
    return n > 8 or not _BEFORE_NUMBER.match(after, n)


def find_quote_spans(text: str) -> list[tuple[int, int]]:
    breaks = [False] * len(text)
    for _, a, b, _ in find_references(text):
        for i in range(a, b):
            breaks[i] = True
    spans: list[list[int]] = []
    start = end = -1
    for i, ch in enumerate(text):
        cat = unicodedata.category(ch)
        if breaks[i] or (not _ARABIC_BLOCK.match(ch) and cat.startswith("L")):
            if start != -1:
                spans.append([start, end])
            start = -1
            continue
        if _ARABIC_LETTER.match(ch) or (start != -1 and _ARABIC_BLOCK.match(ch) and cat.startswith("M")):
            if start == -1:
                start = i
            end = i + 1
    if start != -1:
        spans.append([start, end])
    for sp in spans:
        while sp[1] < len(text) and unicodedata.category(text[sp[1]]).startswith("M"):
            sp[1] += 1
    # "The Prophet ﷺ: " before a quote is not a part of the quote.
    for sp in spans:
        if text[sp[0]] in "\uFDFA\uFDFB":
            cut = sp[0] + 1
        else:
            sign = _AFTER_BLESSING.search(text, sp[0], sp[1])
            cut = sign.start() if sign else sp[0]
        if cut > sp[0] and is_blessing(text, sp[0], cut):
            following = _ARABIC_LETTER.search(text, cut, sp[1])
            if following:
                sp[0] = following.start()
    # "The Prophet ﷺ said" has no quote. A blessing that is the whole text is still checked.
    rest = [sp for sp in spans if not is_blessing(text, sp[0], sp[1])]
    if rest or any(not _ARABIC_BLOCK.match(ch) and unicodedata.category(ch).startswith("L") for ch in text):
        spans = rest
    multi = [sp for sp in spans if len(clean_quran_input(text[sp[0]:sp[1]]).split()) >= 2]
    return [tuple(sp) for sp in (multi or spans)]


def cited_range(ref: str) -> list[dict] | None:
    m = re.fullmatch(r"(\d+):(\d+)(?:-(\d+))?", ref)
    if not m:
        return None
    s, a = int(m.group(1)), int(m.group(2))
    b = int(m.group(3)) if m.group(3) else a
    if b < a or a < 1 or s not in surah_counts or b > surah_counts[s]:
        return None
    by_ref = {(v["surah"], v["ayah"]): v for v in verses if v["surah"] == s}
    return [by_ref[(s, i)] for i in range(a, b + 1)]


def quote_is_in(quote: str, rng: list[dict]) -> bool:
    k = norm_key(clean_quran_input(quote))
    if not k:
        return False
    ns = k.replace(" ", "")
    spellings = [" ".join(norm_key(v["text"]) for v in rng)]
    if all(v.get("textImlaei") for v in rng):
        spellings.append(" ".join(norm_key(v["textImlaei"]) for v in rng))
    return any(whole_word_match(sp, k, ns) for sp in spellings)


def citation_fits(quote: str, rng: list[dict]) -> bool:
    """Right when the quote is inside the cited verse(s), or runs on into
    neighbouring verses but still includes the cited ones (78:9 cited for 78:9-10)."""
    if quote_is_in(quote, rng):
        return True
    s, a, b = rng[0]["surah"], rng[0]["ayah"], rng[-1]["ayah"]
    n = surah_counts[s]

    def span(x: int, y: int) -> list[dict] | None:
        return cited_range(f"{s}:{x}-{y}") if x <= y else None

    around = span(max(1, a - 5), min(n, b + 5))
    if not around or not quote_is_in(quote, around):
        return False
    before, after = span(max(1, a - 5), a - 1), span(b + 1, min(n, b + 5))
    return not (before and quote_is_in(quote, before)) and not (after and quote_is_in(quote, after))


def line_spans(text: str, span: tuple[int, int]) -> list[tuple[int, int]]:
    """The lines of a span, each trimmed to its Arabic text."""
    out = []
    line_start = span[0]
    for i in range(span[0], span[1] + 1):
        if i < span[1] and text[i] != "\n":
            continue
        a, b = line_start, i
        while a < b and not _ARABIC_LETTER.match(text[a]):
            a += 1
        while b > a and not _ARABIC_LETTER.match(text[b - 1]) and not unicodedata.category(text[b - 1]).startswith("M"):
            b -= 1
        if b > a:
            out.append((a, b))
        line_start = i + 1
    return out


def validate_answer(text: str) -> AnswerCheck:
    # A quote over several lines that is not one real passage is usually
    # separate verses pasted one per line, so check each line on its own.
    spans = []
    for sp in find_quote_spans(text):
        chunk = text[sp[0]:sp[1]]
        lines = line_spans(text, sp) if "\n" in chunk and not validate_text(chunk).is_valid else []
        spans.extend(lines if len(lines) > 1 else [sp])
    refs = find_references(text)
    cited: dict[int, tuple[str, int, int, bool]] = {}
    if spans and refs:
        before = refs[0][1] < spans[0][0]
        for i, (a, b) in enumerate(spans):
            lo = (0 if i == 0 else spans[i - 1][1]) if before else b
            hi = a if before else (spans[i + 1][0] if i + 1 < len(spans) else len(text))
            in_gap = [r for r in refs if lo <= r[1] < hi]
            if in_gap:
                cited[i] = in_gap[-1] if before else in_gap[0]
    quotes = []
    for i, (a, b) in enumerate(spans):
        quote_text = text[a:b]
        q = AnswerQuote(text=quote_text, start_index=a, end_index=b, validation=validate_text(quote_text))
        ref = cited.get(i)
        if ref and ref[3]:
            q.hadith_reference = ref[0]
        elif ref:
            q.cited_reference = ref[0]
            rng = cited_range(ref[0])
            if rng is None:
                q.reference_check = "not_found"
            else:
                q.cited_text = " ".join(v.get("displayText", v["text"]) for v in rng)
                q.cited_translation = " ".join(v["translation"] for v in rng if v.get("translation")) or None
                q.cited_translation_notes = "\n".join(v["translationNotes"] for v in rng if v.get("translationNotes")) or None
                q.reference_check = "matches" if citation_fits(quote_text, rng) else "mismatch"
        quotes.append(q)
    all_valid = bool(quotes) and all(
        q.validation.is_valid and not q.hadith_reference and q.reference_check in ("matches", "none") for q in quotes
    )
    return AnswerCheck(quotes=quotes, all_valid=all_valid)


# ── Routes ──
@app.get("/health")
def health():
    return {"status": "ok", "verses_loaded": len(verses)}


@app.post("/validate", response_model=ValidationResult)
def validate(req: ValidateRequest):
    if not req.text or len(req.text.strip()) == 0:
        raise HTTPException(status_code=400, detail="Text cannot be empty")
    return validate_text(req.text)


@app.post("/validate/batch", response_model=list[ValidationResult])
def validate_batch(req: ValidateRequest):
    if not req.text:
        raise HTTPException(status_code=400, detail="Text cannot be empty")
    lines = [line.strip() for line in req.text.split("\n") if line.strip()]
    if not lines:
        raise HTTPException(status_code=400, detail="No valid lines found")
    return [validate_text(line) for line in lines]


@app.post("/validate/answer", response_model=AnswerCheck)
def validate_answer_route(req: ValidateRequest):
    """Check a whole AI answer: one verdict per Quran quote, plus whether each
    quote matches the surah:ayah reference the answer gives for it."""
    if not req.text or len(req.text.strip()) == 0:
        raise HTTPException(status_code=400, detail="Text cannot be empty")
    return validate_answer(req.text)
