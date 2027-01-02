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


# One word, more than one spelling: the mushaf, modern books, keyboards and AI models do not write all words the same way.
# Each rule joins spellings of the same word only. docs/index.html and src/validator.ts have the same rules,
# and test-data/real-verses.json has the cases. "<" is the start of a word and ">" is the end.
_SPELLINGS = [
    (re.compile(re.sub("^<", "(?<![ء-ي])", a).replace(">", "(?![ء-ي])")), b)
    for a, b in (
        (r"[ؤئ](?=و)", r"ء"),
        (r"سموات", r"سماوات"),
        (r"الرحمان", r"الرحمن"),
        (r"(?<=[إا])سحق>", r"سحاق"),
        (r"(?<=[إا])سمعيل", r"سماعيل"),
        (r"(?<=[إا])بره(?:ي)?م>", r"براهيم"),
        (r"دا(?:وو|ءو|ؤ)د>", r"داود"),
        (r"<([وفلب]*)هرون>", r"\1هارون"),
        (r"<([وفلب]*)سليمن>", r"\1سليمان"),
        (r"<[أء][إئء](?=[ء-ي])", r"أئ"),
        (r"<ءأ", r"أأ"),
        (r"ئ>", r"يء"),
        (r"ييء>", r"يء"),
        (r"مئ(?=ة>|تين>)", r"مائ"),
        (r"<ابن(?= مريم>)", r"بن"),
        (r"<([وفبكل]*(?:ال)?(?:رحم|نعم|امر[أا]|سن|لعن|شجر|بقي|قر|فطر|جن|معصي|ابن))ت(?= (?:الله|ربك?|نوح|لوط|فرعون|العزيز|عمران|الزقوم|ال[أا]ولين|عين|نعيم|الرسول)>)", r"\1ة"),
        (r"<([وفبكل]*)الزنى>", r"\1الزنا"),
        (r"(يا ?(?:ويلت|حسرت|[أا]سف))ى>", r"\1ا"),
        (r"سوأ(?=[ةت])", r"سوء"),
        (r"<([ولف]*[ينأ]ح)ي>", r"\1يي"),
        (r"<([وفبكل]*)اليل>", r"\1الليل"),
        (r"(صل|زك|حي)وة>", r"\1اة"),
        (r"<([وفبكل]*)الربوا>", r"\1الربا"),
    )
]


def spelling_key(text: str) -> str:
    """The lookup key after the spellings of one word are joined"""
    s = re.sub(r"[\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u200c-\u200f\u061c]", "", unicodedata.normalize("NFKC", text)).replace("ٱ", "ا")
    for pattern, to in _SPELLINGS:
        s = pattern.sub(to, s)
    return norm_key(s)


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

    def add_keys(t: str, v: dict) -> None:
        add_key(norm_key(t), v)
        add_key(spelling_key(t), v)

    for v in verses:
        add_keys(v["text"], v)
        parts.append(norm_key(v["text"]))
        # Same verse in modern (imla'i) spelling, the way AI writes it
        if v.get("textImlaei"):
            add_keys(v["textImlaei"], v)
            parts_imlaei.append(norm_key(v["textImlaei"]))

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
            # 95:1 and 97:1 write the first letter of the Basmala with one more mark (a shadda).
            opening = next((b for b in (basmala, basmala.replace("\u0628\u0650", "\u0628\u0651\u0650")) if v["text"].startswith(b)), None)
            if opening:
                stripped = v["text"][len(opening):].strip()
                if stripped:
                    v["displayText"] = stripped
                    add_keys(stripped, v)
            if basmala_imlaei and v.get("textImlaei", "").startswith(basmala_imlaei + " "):
                stripped = v["textImlaei"][len(basmala_imlaei):].strip()
                if stripped:
                    v["_imlaeiBody"] = stripped
                    add_keys(stripped, v)

    corpus_text = " ".join(parts) + " " + " ".join(parts_imlaei)

def _modern(v: dict) -> str:
    """The verse in modern spelling, without the Basmala before it"""
    return v.get("_imlaeiBody") or v.get("textImlaei") or v.get("displayText", v["text"])


# Pre-compute verse-level normalized texts for partial + multi-verse matching.
# Modern spelling keys follow the Uthmani ones, so a verse can be found in each spelling.
def _populate_verse_keys():
    global verse_keys
    verse_keys = [(v, norm_key(v.get("displayText", v["text"]))) for v in verses]
    keys_of = [[k] for _, k in verse_keys]
    for key in (norm_key, spelling_key):
        for v, keys in zip(verses, keys_of):
            k = key(_modern(v))
            if k not in keys:
                keys.append(k)
                verse_keys.append((v, k))


load_data()
_populate_verse_keys()
# The same keys without spaces, by their first two letters. "ن", "ص" and "ق" are found as the letters that open a surah.
letters_by_start: dict[str, list[tuple[dict, str]]] = {}
for _v, _k in verse_keys:
    _letters = "".join(_k.split())
    if len(_letters) > 1:
        letters_by_start.setdefault(_letters[:2], []).append((_v, _letters))
# The letters of each surah without spaces, and each verse with its start in them and its key
surah_letters: list[tuple[str, list[tuple[dict, int, str]]]] = []
for _key in (lambda v: norm_key(v.get("displayText", v["text"])), lambda v: norm_key(_modern(v)), lambda v: spelling_key(_modern(v))):
    for _s in range(1, 115):
        _letters, _list = "", []
        for _v in (x for x in verses if x["surah"] == _s):
            _k = _key(_v)
            _list.append((_v, len(_letters), _k))
            _letters += _k.replace(" ", "")
        surah_letters.append((_letters, _list))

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
    # True when the text has only a part of this verse
    partial: bool = False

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
    # multi_verse only: words of the text that are not in the verses, and words of the verses that are not in the text
    unmatched_words: list[str] | None = None
    missing_words: list[str] | None = None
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
    # Arabic sentences outside the quotation marks. They were not checked, and all_valid says nothing about them.
    unchecked: list[str] = []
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
            # The word can still be there in another spelling (السموات, شئ).
            results.append(WordAnalysis(word=words[i], is_fabricated=spelling_key(words[i]) not in _word_index()[1]))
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
    if not any(no_space in letters for letters, _ in surah_letters):
        return [], 0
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
    """Does cur come straight after prev in the mushaf?"""
    if cur["surah"] == prev["surah"] and cur["ayah"] == prev["ayah"] + 1:
        return True
    return prev["ayah"] == surah_counts.get(prev["surah"]) and cur["surah"] == prev["surah"] + 1 and cur["ayah"] == 1


def _without_leading_basmalas(segs: list[VerseSegment]) -> list[VerseSegment]:
    """Drop the Basmala (1:1) at the start of a text, and before the first ayah of another surah. Surah 9 has no Basmala."""
    out = []
    for i, seg in enumerate(segs):
        nxt = segs[i + 1] if i + 1 < len(segs) else None
        if seg.surah != 1 or seg.ayah != 1 or not nxt or nxt.surah == 1 or (nxt.surah == 9 and nxt.ayah == 1) or (i > 0 and nxt.ayah != 1):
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


def _segment(v: dict, partial: bool = False) -> VerseSegment:
    return VerseSegment(reference=f"{v['surah']}:{v['ayah']}", surah=v["surah"], ayah=v["ayah"], matched_text=v.get("displayText", v["text"]), partial=partial)


def compare_with_passage(text: str, segments: list[VerseSegment], unmatched: int) -> tuple[list[str], list[str]] | None:
    """Text with whole verses of one surah and something else: which of its words are not in the passage, and which
    words of the passage are not in the text. None when the verses are not from one place."""
    body = _without_leading_basmalas(segments)
    first, last = body[0], body[-1]
    if first.surah != last.surah or last.ayah < first.ayah:
        return None

    def split(t: str, ayah: int = 0) -> list[tuple[str, str, int]]:
        """Each word as it is looked up, and as a reader knows it"""
        keys = spelling_key(t).split()
        shown = ["".join(c for c in w if unicodedata.category(c)[0] not in "MPNS" and unicodedata.category(c) != "Cf" and c != "\u0640") for w in t.split()]
        shown = [w for w in shown if w]
        return [(key, shown[i] if len(shown) == len(keys) else key, ayah) for i, key in enumerate(keys)]

    a = split(text)[4 if len(body) < len(segments) else 0:]
    # The verses that were found, and enough verses on both sides for the words that are left
    surah = [split(v.get("textImlaei") or v["text"], v["ayah"]) for v in verses if v["surah"] == first.surah]
    start, end = first.ayah - 1, last.ayah
    n = 0
    while start > 0 and n < unmatched:
        start -= 1
        n += len(surah[start])
    n = 0
    while end < len(surah) and n < unmatched:
        n += len(surah[end])
        end += 1
    b = [w for v in surah[start:end] for w in v]
    if len(a) * len(b) > 4e6:
        return None
    # The longest list of words that both have in the same order
    best = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(len(a) - 1, -1, -1):
        for j in range(len(b) - 1, -1, -1):
            best[i][j] = best[i + 1][j + 1] + 1 if a[i][0] == b[j][0] else max(best[i + 1][j], best[i][j + 1])
    extra: list[str] = []
    missing: list[str] = []
    # i and j are the places after the last word that both have. What is before the first such word is not left out.
    i = j = x = y = 0
    while x < len(a):
        if y < len(b) and a[x][0] == b[y][0]:
            if i > 0:
                missing += [w[1] for w in b[j:y]]
            x, y = x + 1, y + 1
            i, j = x, y
        elif y < len(b) and best[x][y + 1] >= best[x + 1][y]:
            y += 1
        else:
            extra.append(a[x][1])
            x += 1
    # Other words at the end stand in the place of the last words of that verse.
    if i > 0:
        missing += [w[1] for w in b[j:j + len(a) - i] if w[2] == b[j - 1][2]]
    return (extra, missing) if extra or missing else None


def find_passage(key: str) -> list[VerseSegment] | None:
    """The verses of an unbroken run of words in one surah, or None. The run may start and end inside a verse.
    The Basmala may stand before it, but not before the start of surah 9."""
    opening = verse_keys[0][1] + " "
    if key.startswith(opening):
        rest = key[len(opening):]
        whole = verse_map.get(rest)
        refs = [] if whole else find_partial_matches(rest, 1)[0]
        if whole:
            found = [_segment(whole[0])]
        elif refs:
            found = [_segment(cited_range(refs[0])[0], True)]
        else:
            found = find_passage(rest)
        if found and found[0].surah != 1 and found[0].reference != "9:1":
            return [_segment(verses[0]), *found]
    if len(key.split(" ")) < 3:
        return None
    run = key.replace(" ", "")
    for letters, in_surah in surah_letters:
        i = letters.find(run)
        while i != -1:
            end = i + len(run)
            inside = [x for n, x in enumerate(in_surah) if x[1] < end and (in_surah[n + 1][1] if n + 1 < len(in_surah) else len(letters)) > i]

            # Whole words only
            def ends(x: tuple[dict, int, str]) -> list[int]:
                out = [x[1]]
                for w in x[2].split(" "):
                    out.append(out[-1] + len(w))
                return out

            if i in ends(inside[0]) and end in ends(inside[-1]):
                last_end = inside[-1][1] + len(inside[-1][2].replace(" ", ""))
                return [_segment(x[0], (n == 0 and i > x[1]) or (n == len(inside) - 1 and end < last_end)) for n, x in enumerate(inside)]
            i = letters.find(run, i + 1)
    return None


_index: tuple[list[str], dict[str, list[int]]] | None = None


def _word_index() -> tuple[list[str], dict[str, list[int]]]:
    """All the words of the Quran in order, and the places of each word"""
    global _index
    if _index is None:
        words: list[str] = []
        places: dict[str, list[int]] = {}
        for v in verses:
            if v["ayah"] == 1:
                words += ["", "", ""]
            for w in spelling_key(v.get("textImlaei") or v["text"]).split(" "):
                places.setdefault(w, []).append(len(words))
                words.append(w)
        _index = (words, places)
    return _index


def _letters_apart(a: str, b: str) -> int:
    """How many letters are different between two words. Stops at 2."""
    if a == b:
        return 0
    if abs(len(a) - len(b)) > 1:
        return 2
    i = 0
    while i < len(a) and i < len(b) and a[i] == b[i]:
        i += 1
    x, y = a[i:], b[i:]
    return 1 if x[1:] == y[1:] or x[1:] == y or x == y[1:] else 2


def is_close_to_verse(text: str) -> bool:
    """Is this text almost a part of the Quran? Most of its words stand in the same order in one place,
    or it has two words, and one of them is a letter or two off."""
    words, places = _word_index()
    given = spelling_key(clean_quran_input(text)).split()
    if len(given) < 2:
        return False
    votes: dict[int, int] = {}
    for i, w in enumerate(given):
        for place in places.get(w, []):
            votes[place - i] = votes.get(place - i, 0) + 1
    most = times = 0
    for start, n in votes.items():
        # One word may be left out or added.
        score = n + max(votes.get(start + 1, 0), votes.get(start - 1, 0))
        if score > most:
            most, times = score, 1
        elif score == most:
            times += 1
    # Words that are together in many verses ("in the name of Allah") are in ordinary sentences too.
    if most >= 2 and most >= len(given) * 0.6 and times <= 12:
        return True
    if len(given) > 2:
        return False
    return any(
        all(_letters_apart(w, words[start + i] if 0 <= start + i < len(words) else "") <= (1 if len(w) > 4 else 0) for i, w in enumerate(given))
        for start in votes
    )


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
    while pos < total_chars:
        word_idx = next(i for i, c in enumerate(cumulative[1:]) if c > pos)
        best_v = None
        best_match_chars = 0
        for v, v_no_space in letters_by_start.get(no_space[pos:pos + 2], []):
            # Check if full verse matches input starting at pos
            if pos + len(v_no_space) > total_chars:
                continue
            # A very short verse is only found as whole words: "الم" (2:1) is not in "المستقيم".
            if len(v_no_space) < 6 and pos + len(v_no_space) not in cumulative:
                continue
            if no_space.startswith(v_no_space, pos):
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

    # The same text with the spellings of each word joined, when that makes a difference
    keys = list(dict.fromkeys((key, spelling_key(trimmed))))
    matches = next((m for m in map(verse_map.get, keys) if m), None)

    if matches:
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
    partial_refs, partial_count = next((x for x in map(find_partial_matches, keys) if x[0]), ([], 0))
    if partial_refs:
        return ValidationResult(
            is_valid=True,
            match_type="partial",
            reference=partial_refs[0],
            normalized_input=key,
            partial_matches=partial_refs,
            partial_count=partial_count,
        )

    # Try a passage: words that follow each other in one surah, over the end of a verse
    passage = next((x for x in map(find_passage, keys) if x), None)
    if passage:
        return ValidationResult(
            is_valid=True,
            consecutive=True,
            match_type="multi_verse",
            reference=verse_range(passage),
            normalized_input=key,
            multi_verse=passage,
        )

    # Try whole verses, also over the end of a surah. This also finds which words do not fit.
    mv_segments, mv_unmatched = find_multi_verse_match(keys[-1])
    if mv_segments:
        total_input_words = len(keys[-1].split())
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
            found = compare_with_passage(trimmed, mv_segments, len(mv_unmatched)) if mv_unmatched else None
            return ValidationResult(
                is_valid=(len(mv_unmatched) == 0 and consecutive),
                consecutive=consecutive,
                match_type="multi_verse",
                reference=verse_range(segs),
                normalized_input=key,
                multi_verse=segs,
                unmatched_words=(found[0] if found else mv_unmatched) if mv_unmatched else None,
                missing_words=found[1] if found else None,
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
    r"[\u0621-\u064A\u066E-\u06D3\u06D5\u06FA-\u06FC\u0750-\u077F\u08A0-\u08FF\uFB50-\uFD3D\uFD40-\uFDFF\uFE70-\uFEFC]"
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


# References with the name of the surah: "[البقرة: 153]", "(Surah Al-Baqarah, verse 153)", "QS. Al-Baqarah [2]: 153".
# docs/index.html and src/validator.ts have the same names and rules. test-data/surah-names.json has the cases.
_NAMES_ARABIC = (
    "الفاتحة,البقرة,آل عمران,النساء,المائدة,الأنعام,الأعراف,الأنفال,التوبة|براءة,يونس,هود,يوسف,الرعد,إبراهيم,الحجر,النحل,الإسراء|بني إسرائيل,الكهف,مريم,طه,"
    "الأنبياء,الحج,المؤمنون|المؤمنين,النور,الفرقان,الشعراء,النمل,القصص,العنكبوت,الروم,لقمان,السجدة,الأحزاب,سبأ,فاطر,يس,الصافات,ص,الزمر,غافر|المؤمن,"
    "فصلت,الشورى,الزخرف,الدخان,الجاثية,الأحقاف,محمد,الفتح,الحجرات,ق,الذاريات,الطور,النجم,القمر,الرحمن,الواقعة,الحديد,المجادلة,الحشر,الممتحنة,"
    "الصف,الجمعة,المنافقون|المنافقين,التغابن,الطلاق,التحريم,الملك,القلم,الحاقة,المعارج,نوح,الجن,المزمل,المدثر,القيامة,الإنسان|الدهر,المرسلات,النبأ,النازعات,عبس,"
    "التكوير,الانفطار,المطففين,الانشقاق,البروج,الطارق,الأعلى,الغاشية,الفجر,البلد,الشمس,الليل,الضحى,الشرح|الانشراح,التين,العلق,القدر,البينة,الزلزلة|الزلزال,العاديات,"
    "القارعة,التكاثر,العصر,الهمزة,الفيل,قريش,الماعون,الكوثر,الكافرون|الكافرين,النصر,المسد|اللهب,الإخلاص,الفلق,الناس"
)
_NAMES_LATIN = (
    "fatiha,baqara,imran|eimran,nisa,maida,anam,araf,anfal,tawba|baraa,yunus,hud,yusuf|yusof,rad,ibrahim,hijr,nahl,isra|bani israil|bani israel,kahf|kahfi,maryam|mariam,taha|toha,"
    "anbiya|anbya,hajj,muminun|mukminun,nur,furqan,shuara,naml,qasas,ankabut,rum,luqman|lukman,sajda,ahzab,saba,fatir,yasin,saffat,sad,zumar,ghafir|mumin,"
    "fussilat,shura,zukhruf,dukhan,jathiya,ahqaf,muhammad,fath|fatah,hujurat,qaf,dhariyat|zariyat,tur,najm,qamar,rahman,waqia,hadid,mujadila|mujadala,hashr,mumtahana|mumtahina,"
    "saff,jumua|juma,munafiqun,taghabun,talaq,tahrim,mulk,qalam,haqqa,maarij,nuh,jinn,muzzammil,muddaththir|muddassir,qiyama,insan|dahr,mursalat,naba,naziat,abasa,"
    "takwir,infitar,mutaffifin,inshiqaq,buruj,tariq,ala,ghashiya,fajr,balad,shams,layl,duha,sharh|inshirah,tin,alaq,qadr|qadar,bayyina,zalzala|zilzal,adiyat,"
    "qaria,takathur|takasur,asr,humaza,fil,quraysh,maun,kawthar|kawsar,kafirun,nasr,masad|lahab,ikhlas,falaq,nas"
)
_ARTICLE = re.compile("(?:aali?|ali?|an|ar|ash?|asy|ath?|adh?|adz|az)[^a-z]+")
_APOSTROPHE = "'\u2018\u2019\u02BB-\u02BF`"
_LATIN_SPELLINGS = [
    (re.compile(a), b)
    for a, b in (("[^a-z]", ""), ("t[sh]|sts", "t"), ("d[zhl]", "d"), ("s[yh]", "s"), ("kh", "k"), ("gh", "g"), ("oo|ou", "u"), ("ee", "i"), ("au", "aw"), ("ai", "ay"), (r"(.)\1+", r"\1"), ("h$", ""))
]


def _latin_key(name: str) -> str:
    """One key for the ways to write a name in Latin letters: Al-Baqarah, Baqara; Asy-Syura, Ash-Shura"""
    name = _ARTICLE.sub("", name, count=1) if _ARTICLE.match(name) else name
    for pattern, to in _LATIN_SPELLINGS:
        name = pattern.sub(to, name)
    return name


# Letters of Urdu, Persian and the Uthmani script that stand for an Arabic letter
_OTHER_FORMS = {"\u0671": "\u0627", "\u06C3": "\u0629", "\u06CC": "\u064A", "\u06A9": "\u0643", "\u06C1": "\u0647"}


def _bare_letters(text: str) -> tuple[str, list[int]]:
    """The first letter of each character without its marks, in small letters, and the place of each in the text"""
    bare, at = [], []
    for i, c in enumerate(text):
        cat = unicodedata.category(c)
        if c == "\u0640" or cat[0] == "M" or cat == "Cf":
            continue
        small = unicodedata.normalize("NFKD", c)[0].lower()
        bare.append(_OTHER_FORMS.get(c) or (small if len(small) == 1 else c))
        at.append(i)
    return "".join(bare), at


_SURAH_ARABIC = {_bare_letters(n)[0]: i + 1 for i, names in enumerate(_NAMES_ARABIC.split(",")) for n in names.split("|")}
_SURAH_LATIN = {_latin_key(n): i + 1 for i, names in enumerate(_NAMES_LATIN.split(",")) for n in names.split("|")}
_ANY_NAME = "|".join(sorted(_SURAH_ARABIC, key=len, reverse=True))
_SURAH_WORD = rf"(?:(?<![a-z])(?:surah|surat|sura|soorah|q\.?\s?s\.?|chapter)|(?<![{_ARABIC}])[وفبل]{{0,2}}سور[ةه])"
_SURAH_FIRST = re.compile(_SURAH_WORD)
_AYAH_WORD = rf"(?:(?<![a-z])(?:verses?|ayahs?|ayats?(?:\s+ke)?|ayaat|aya|vv?\.)|(?<![{_ARABIC}])(?:ال)?(?:اي[ةه]|ايات|ايتان|ايتين)(?:\s+رقم)?)"
_NUMBER = re.compile(rf"(?<![{_DIGITS}])([{_DIGITS}]{{1,3}})(?![{_DIGITS}])(?:\s*[-\u2013]\s*([{_DIGITS}]{{1,3}})(?![{_DIGITS}]))?")
# What stands between the name and the number: signs, the number of the surah, "verse"
_TO_NUMBER = re.compile(rf"([\s:,.(\[*/\u060C\u2013-]*)(?:([{_DIGITS}]{{1,3}})[\s)\],:.\u060C-]*)?({_AYAH_WORD})?[\s:(\[-]*\Z")
_NAME_ARABIC = re.compile(rf"(?<![{_ARABIC}])[وبف]?({_ANY_NAME})\Z")
_NAME_BEFORE_PAIR = re.compile(rf"(?:[\[({{\uFD3E\uFD3F]\s*(?:سور[ةه] )?|(?<![{_ARABIC}])[وفبل]{{0,2}}سور[ةه] )(?:{_ANY_NAME})[ :\u060C,/(\[-]{{1,4}}\Z")
_LATIN_WORDS = rf"[a-z]+(?:[-{_APOSTROPHE} ]{{1,2}}[a-z]+){{0,3}}"
_WORDS_OF_REFERENCE = re.compile(
    r"[\[(]?\s*(?:the\s+)?(?:(?:holy|noble|glorious)\s+)?(?:al[-\s]?)?(?:qur['\u2018\u2019\u02BC]?[a\u0101]n|koran|q\.?\s?s?\.?)[\s:,]*\Z", re.IGNORECASE
)
_SURAH_BEFORE_NAME = re.compile(rf"[\[(]?\s*(?:{_SURAH_WORD})?\s*\Z")
_NAME_LATIN = re.compile(rf"(?<![a-z]){_LATIN_WORDS}(?=[{_APOSTROPHE}]?\Z)")
_AFTER_SURAH_WORD = re.compile(rf"{_SURAH_WORD}\s*[(\"\u201C]?\s*")
_NAME_ARABIC_FIRST = re.compile(rf"({_ANY_NAME})(?![{_ARABIC}])")
_NAME_LATIN_FIRST = re.compile(_LATIN_WORDS)
_OF_SURAH = re.compile(rf"[\s)\],\u060C]*(?:(?:من|في|of|from|in|dari|dalam)\s+)?(?={_SURAH_WORD})")
# A bar, a dash, an emoji or a star between a verse and its source
_A_SIGN = "|~\u2022\u2013\u2014\u2600-\u27BF\u2B00-\u2BFF\U00010000-\U0010FFFF-"
_HADITH_CHAPTER = re.compile(rf"(?:(?<![a-z])(?:book(?: of)?|kitab|bab|chapter(?: on)?)|(?<![{_ARABIC}])[وفب]?(?:كتاب|باب))\s+\Z")
_PAIR_FOLLOWS = re.compile(rf"[\s)\],.\u060C-]*(?::|{_AYAH_WORD})[\s:]*(?:{_AYAH_WORD})?\s*[{_DIGITS}]")
_WORD_BEFORE = re.compile(rf"{_SURAH_WORD}\s*[(\"\u201C]?\s*\Z")
_SIGN_BEFORE = re.compile(r"[\[({\uFD3E\uFD3F]\s*\Z")


def _name_first(text: str) -> tuple[int, int] | None:
    """The name of a surah at the start of this text: its number, and how long the name is"""
    arabic = _NAME_ARABIC_FIRST.match(text)
    if arabic:
        return _SURAH_ARABIC[arabic.group(1)], arabic.end()
    m = _NAME_LATIN_FIRST.match(text)
    words = m.group() if m else ""
    for end in reversed([x.end() for x in re.finditer("[a-z]+", words)]):
        if _latin_key(words[:end]) in _SURAH_LATIN:
            return _SURAH_LATIN[_latin_key(words[:end])], end
    return None


def _find_named_references(text: str, known: list[list]) -> list[list]:
    """References with the name of a surah. The names are only read next to a number, and next to a word or sign that makes it a reference."""
    out: list[list] = []
    bare, at = _bare_letters(text)
    # "(سورة الشرح 94:6)": the name is a part of the reference.
    for ref in known:
        i = next(k for k, x in enumerate(at) if x >= ref[1])
        before = bare[max(0, i - 50):i]
        head = re.sub(r"[\s:,\u060C/(\[-]+\Z", "", before)
        m = _NAME_LATIN.search(head)
        latin = m.group() if m else ""
        word = next((w.start() for w in re.finditer("[a-z]+", latin) if not _SURAH_FIRST.match(latin[w.start():]) and _latin_key(latin[w.start():]) in _SURAH_LATIN), None)
        name = _SURAH_BEFORE_NAME.search(head[:m.start() + word]) if m and word is not None else _NAME_BEFORE_PAIR.search(before)
        if name:
            ref[1] = at[i - len(before) + name.start()]
    for m in _NUMBER.finditer(bare):
        index, end = m.span()
        if any(x[1] <= at[end - 1] and x[2] > at[index] for x in known):
            continue
        line_before = bare[bare.rfind("\n", 0, index) + 1:index]
        before = line_before[-70:]
        gap = _TO_NUMBER.search(before)
        head = before[:gap.start()]
        surah, sure, tail = None, gap.group(3) is not None, 0
        arabic = _NAME_ARABIC.search(head)
        if arabic:
            surah = _SURAH_ARABIC[arabic.group(1)]
            sure = sure or bool(re.search("[:/]", gap.group(1)))
            head = head[:arabic.start()]
        else:
            latin = _NAME_LATIN.search(head)
            words = latin.group() if latin else ""
            starts = [0] + [x.end() for x in re.finditer("[^a-z]+", words)]
            start = next((i for i in starts if not _SURAH_FIRST.match(words[i:]) and _latin_key(words[i:]) in _SURAH_LATIN), None) if words else None
            if start is not None:
                surah = _SURAH_LATIN[_latin_key(words[start:])]
                sure = sure or bool(_ARTICLE.match(words[start:]))
                head = re.sub(f"[{_APOSTROPHE}]\\Z", "", head[:latin.start() + start])
            elif gap.group(3) is not None and gap.group(2) is not None and re.search(_SURAH_WORD + r"\s*\Z", head):
                surah = _to_int(gap.group(2))  # "Surah 2, verse 153"
            elif gap.group(3) is not None and gap.group(2) is None:
                # "verse 153 of Surah Al-Baqarah", or "(verse 153)" after "In Surah Al-Baqarah" on the same line
                rest = bare[end:end + 60]
                of = _OF_SURAH.match(rest)
                word = _AFTER_SURAH_WORD.match(rest, of.end()) if of else None
                name = _name_first(rest[word.end():]) if word else None
                if name:
                    surah, tail = name[0], word.end() + name[1]
                else:
                    found = [x for x in (_name_first(line_before[w.end():]) for w in _AFTER_SURAH_WORD.finditer(line_before)) if x]
                    surah = found[-1][0] if found else None
        if not surah or surah > 114 or _HADITH_CHAPTER.search(head):
            continue
        if gap.group(2) is not None and _to_int(gap.group(2)) != surah:
            continue
        # "Al-Baqarah (2): 153" and "Al-Baqarah (2:153)": this is the number of the surah.
        if _to_int(m.group(1)) == surah and _PAIR_FOLLOWS.match(bare[end:end + 30]):
            continue
        word, sign = _WORD_BEFORE.search(head), _SIGN_BEFORE.search(head)
        # "... 🤍 الرعد ٢٨" at the end of the line, or "الرعد ٢٨" on its own line. Not with the number 1: "الرحمن ١" is a verse.
        last = arabic and _to_int(m.group(1)) > 1 and gap.group(2) is None and re.fullmatch(r"\s+", gap.group(1)) and not re.match(rf"[^\n]*[{_ARABIC}]", bare[end:])
        front = line_before[:len(line_before) - len(before)] + head
        signed = last and (not any(unicodedata.category(c)[0] == "L" for c in front) or re.search(rf"[{_ARABIC}][^{_ARABIC}]*[{_A_SIGN}]\s*\Z", front))
        # Verses have these names too: "(والعصر (1)", "الرحمن ١". So an Arabic name needs more than a bracket in front of it.
        if arabic and not word and not sure and not signed:
            closed = re.match(r"\s*[\])}\uFD3E\uFD3F\u060C,;\u061B-]", bare[end:])
            if not sign or not closed or gap.group(2) is not None or not re.fullmatch(r"\s*[،,]\s*|\s+", gap.group(1)) or sign.group()[0] in "\uFD3E\uFD3F":
                continue
        # "(ص: 45)" is the number of a page.
        if not word and arabic and arabic.group(1) == "ص" and not re.search(r"\[\s*\Z", head):
            continue
        if not word and not sign and not sure and not signed and not re.search(r"(?:^|[-\u2013\u2014])\s*\Z", head):
            continue
        first = index - len(before) + (word.start() if word else sign.start() if sign else len(head))
        a = _to_int(m.group(1))
        b = _to_int(m.group(2)) if m.group(2) else 0
        last = b or a
        raw = f"{surah}:{a}" if last == a else f"{surah}:{min(a, last)}-{max(a, last)}"
        out.append([raw, at[first], at[end + tail - 1] + 1, follows_hadith_book(text, at[first])])
    return out


# "10:30 pm", "10:30:45", "12/05/26, 10:30" and "John 3:16" are not verses of the Quran.
_A_DATE = f"[{_DIGITS}]{{1,4}}[/.-][{_DIGITS}]{{1,2}}[/.-][{_DIGITS}]{{2,4}}"
_BEFORE_TIME = re.compile(
    rf"(?:(?<![{_DIGITS}])(?:{_A_DATE}|(?:19|20)[0-9]{{2}})[ \t,\u060C]+(?:at\s+|pukul\s+|jam\s+)?|(?<![a-z])(?:pukul|jam)\s+|الساعة\s+)\Z", re.IGNORECASE
)
_AFTER_TIME = re.compile(
    rf":[{_DIGITS}]{{2}}(?![{_DIGITS}])|[ \t,\u060C-]+{_A_DATE}|[ \t]*(?:[ap]\.?\s?m(?![a-z])|(?:pagi|petang|malam)(?![a-z])|(?:صباحا|مساء|[صم])(?![{_ARABIC}\u064B-\u0652\u0670]))", re.IGNORECASE
)
_BIBLE = re.compile(r"(?<![a-z])(?:john|matthew|mark|luke|genesis|exodus|deuteronomy|psalms?|isaiah)\s+\Z", re.IGNORECASE)


def is_time(text: str, start: int, end: int, hour: int, minute: str, last: str | None) -> bool:
    before, after = text[max(0, start - 24):start], text[end:end + 24]
    clock = hour <= 24 and len(minute) == 2 and _to_int(minute) < 60 and last is None
    return bool(_BIBLE.search(before) or (clock and (_BEFORE_TIME.search(before) or _AFTER_TIME.match(after))))


def find_references(text: str) -> list[tuple[str, int, int, bool]]:
    """(reference, start, end, is it the number of a hadith) for each reference such as 2:255 or "Al-Baqarah 255"."""
    out: list[list] = []
    for m in _REFERENCE.finditer(text):
        a, b, c = m.group(1), m.group(2), m.group(3)
        raw = "" if is_time(text, m.start(), m.end(), _to_int(a), b, c) else f"{_to_int(a)}:{_to_int(b)}" + (f"-{_to_int(c)}" if c else "")
        out.append([raw, m.start(), m.end(), follows_hadith_book(text, m.start())])
    return [tuple(x) for x in sorted(out + _find_named_references(text, out), key=lambda x: x[1]) if x[0]]


def pair_references(text: str, spans: list[tuple[int, int]], refs: list[tuple[str, int, int, bool]]) -> dict[int, tuple[str, int, int, bool]]:
    """Which reference belongs to which quote. An answer puts it after each quote ("...", 2:255) or before each quote
    (2:255: "..."): the way that gives more quotes a reference counts, and then the one with the shorter distances.
    A quote that is still without one can have a free reference on its other side."""
    cited: dict[int, tuple[str, int, int, bool]] = {}
    if not spans or not refs:
        return cited
    used: set[tuple[str, int, int, bool]] = set()

    def gap(i: int) -> list[tuple[str, int, int, bool]]:
        """The references between quote i - 1 and quote i"""
        lo = 0 if i == 0 else spans[i - 1][1]
        hi = spans[i][0] if i < len(spans) else len(text)
        return [x for x in refs if lo <= x[1] < hi and x not in used]

    # With the text between them. "(Quran 2:255": these words are a part of the reference.
    def after(i: int) -> list[tuple[int, tuple[str, int, int, bool], str]]:
        return [(i, r, _WORDS_OF_REFERENCE.sub("", text[spans[i][1]:r[1]])) for r in gap(i + 1)[:1]]

    def before(i: int) -> list[tuple[int, tuple[str, int, int, bool], str]]:
        return [(i, r, text[r[2]:spans[i][0]]) for r in gap(i)[-1:]]

    def letters(t: str) -> bool:
        return any(unicodedata.category(c)[0] == "L" for c in t)

    def distance(found: list[tuple[int, tuple[str, int, int, bool], str]]) -> int:
        """A new line, an empty line (more), and other words"""
        return sum(t.count("\n") + 3 * len(re.findall(r"\n\s*\n", t)) + (2 if letters(t) else 0) for _, _, t in found)

    def cite(i: int, ref: tuple[str, int, int, bool]) -> None:
        cited[i] = ref
        used.add(ref)

    a = [x for i in range(len(spans)) for x in after(i)]
    b = [x for i in range(len(spans)) for x in before(i)]
    x, y = (len(b), len(a)) if len(a) != len(b) else (distance(a), distance(b))
    is_after = x < y if x != y else refs[0][1] > spans[0][0]
    for i, ref, _ in a if is_after else b:
        cite(i, ref)
    for i in range(len(spans)):
        if i in cited:
            continue
        for _, ref, t in before(i) if is_after else after(i):
            if not is_after:
                near = not letters(t) and "\n" not in t
            elif i == 0:
                near = not letters(t) or not re.search(r"\n\s*\n", t)
            else:
                near = "\n" not in t
            if near:
                cite(i, ref)
    return cited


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


# Arabic sentences around a quote. In a reply that is written in Arabic, the words of the AI and the verse are in
# one alphabet, so the quote is found by the signs around it, by "Allah said:" before it, or by its vowel marks.
# docs/index.html, src/validator.ts and api/main.py have the same rules. test-data/arabic-replies.json has the cases.
_MARKED = [
    re.compile(p)
    for p in (
        '["\u201C-\u201E]([^"\u201C-\u201E\\n]*)["\u201C\u201D]',
        "\u201C([^\u201C\u201D]*)\u201D",
        "\u00AB([^\u00AB\u00BB]*)\u00BB",
        r"\{([^{}]*)\}",
    )
]
# Ornate brackets with ayah numbers in them, and the same brackets typed the other way around
_ORNATE = re.compile(rf"\uFD3F((?:[^\uFD3E\uFD3F]|\uFD3F[\s{_DIGITS}]*\uFD3E)*)\uFD3E")
_ORNATE_TURNED = re.compile(rf"\uFD3E((?:[^\uFD3E\uFD3F]|\uFD3E[\s{_DIGITS}]*\uFD3F)*)\uFD3F")
# Signs that are only marks around a quote right after "Allah said:", and the text up to the closing one
_AFTER_COLON = {"(": re.compile(r"(?:[^()]|\([^()]*\))*"), "*": re.compile("[^*]*"), "'": re.compile("[^']*"), "\u2018": re.compile("[^\u2019]*")}
_MARK = '"\u201C-\u201E\u00AB\u00BB{}'
_SPEAKER = (
    "(?:الله|تعال[ىي]|سبحانه|ربنا|ايضا|رسول|النبي|الرسول|نبينا|تبارك|عز وجل|جل وعلا|جل جلاله|جل شانه|جل في علاه|عز من قائل|المول[ىي]|الحق|الباري|الخالق|رب العالمين|رب العز[ةه])"
)
_SAID = "[وف]?[بكل]?(?:قوله|قول|قال|يقول|انزل)"
_AFTER_SPEAKER = (
    rf"(?:{_SPEAKER}|وتعال[ىي]|في|كتابه|القران|الكريم|العزيز|محكم|تنزيله|التنزيل|سور[ةه]\s+[{_ARABIC}]+(?:\s+عمران)?|(?:ال)?اي[ةه]"
    "|الحديث|الشريف|القدسي|محمد|صل[ىي] الله عليه وسلم|عليه الصلا[ةه] والسلام|[\uFDFA\uFDFB])"
)
# "Allah said:". The colon is needed when there are no quotation marks, because verses have these words too (5:119).
_LEAD_IN = re.compile(
    rf"(?<![{_ARABIC}]){_SAID}\s+{_SPEAKER}(?:[\s،,()]+{_AFTER_SPEAKER})*"
    rf"[\s()\[\]*_]*(?:(?:[{_DIGITS}]{{1,3}}\s*:\s*)?[{_DIGITS}]{{1,3}}(?:\s*[-\u2013]\s*[{_DIGITS}]{{1,3}})?[\s()\[\]*_]*)?(?:[:：]|(?=[{_MARK}\uFD3E\uFD3F(]))"
)
# "Allah said about Ibrahim:". A quote comes after it, but these words are not hidden without a sign.
_LEAD_IN_LONG = re.compile(rf"(?<![{_ARABIC}]){_SAID}\s+(?:الله|تعال[ىي]|سبحانه|عز وجل|جل وعلا|ربنا)(?:[\s،,-]+[{_ARABIC}]+){{1,8}}\s*[:：]")
# Round brackets are marks when a reference comes after them.
_ROUND = re.compile(rf"\(((?:[^()]|\([\s{_DIGITS}]*\))*)\)")
_AYAH_NUMBER = re.compile(rf"[(\[{{\uFD3E\uFD3F]\s*[{_DIGITS}]+\s*[)\]}}\uFD3E\uFD3F]")
# Where a verse can start in a sentence
_PART_START = re.compile(rf"[:：،؛,;]|(?<![{_ARABIC}]){_SAID}\s+{_SPEAKER}(?:[\s،,()]+{_AFTER_SPEAKER})*(?![{_ARABIC}])")


# Other languages that use Arabic letters, such as Urdu and Jawi. An answer in Urdu has its translation in the same letters
# as the verse, and that translation is not a quote. Letters that an Urdu or Persian keyboard types in Arabic text do not count.
_NOT_ARABIC = re.compile(
    "[\u0679\u067E\u0681\u0685\u0686\u0688\u0689\u0691\u0693\u0696\u0698\u069A\u06A0\u06A4\u06AD\u06AF\u06BA\u06BC\u06BD\u06CB\u06CE\u06CF\u06D0\u06D2\u0762]"
)
_COMMON_WORDS = set("\u0627\u0633\u062A \u0631\u0627 \u06A9\u0647 \u0627\u0632 \u0628\u0627 \u0628\u0631\u0627\u06CC \u0645\u06CC \u0627\u0648\u0631 \u06A9\u0627 \u06A9\u0648 \u06CC\u06C1 \u0648\u06C1 \u06A9\u06C1 \u0646\u06C1".split())
# In such a sentence, these words and letters show where it starts and ends. Alone they say nothing, because they are also in Arabic text.
_MAY_BE_OTHER = re.compile(
    "[\u06CC\u06A9\u06C1\u06C3]|^(?:\u062F\u0627\u0646|\u0627\u064A\u062A|\u0627\u064A\u0646|\u0645\u0647\u0627|\u0627\u062F|\u062F\u0627\u0644\u0645|\u062A\u064A\u062F\u0642)$"
)
_SENTENCE = re.compile("(?:(?!\\s[-\u2013\u2014]\\s)[^\n\"\u201C-\u201E\u00AB\u00BB{}\uFD3E\uFD3F\u06D4.!?\u061F:()\\[\\]])+")


def _word_places(text: str, start: int, end: int, joiners: bool) -> list[tuple[int, int]]:
    """The places of the words, which are letters and marks. With joiners, the invisible characters between letters count too."""
    places, at = [], -1
    for i in range(start, end + 1):
        cat = unicodedata.category(text[i]) if i < end else ""
        inside = cat[:1] in ("L", "M") or (joiners and cat == "Cf")
        if inside and at == -1:
            at = i
        if not inside and at != -1:
            places.append((at, i))
            at = -1
    return places


def _is_other_word(w: str) -> bool:
    return bool(_NOT_ARABIC.search(w)) or w in _COMMON_WORDS


def is_other_language(words: list[str], least: int) -> bool:
    """Is this text in another language that uses Arabic letters? A quarter of the words, and 2 words or more.
    One such word in a verse is a mistake in the verse."""
    words = [w for w in words if re.search("[\u0620-\u064A\u066E-\u06D3\u0750-\u077F]", w)]
    return sum(map(_is_other_word, words)) >= max(least, len(words) * 0.25) and any(
        _NOT_ARABIC.search(w) for w in words
    )


def other_languages(text: str, is_verse) -> list[tuple[int, int]]:
    """The sentences in another language that uses Arabic letters. A verse right before or after one is not a part of it."""
    out = []
    for m in _SENTENCE.finditer(text):
        places = _word_places(text, m.start(), m.end(), True)
        every = [text[a:b] for a, b in places]
        # No verse starts with "\u062F\u0627\u0646", which is "and" in Jawi.
        sure = [i for i, w in enumerate(every) if _is_other_word(w) or (i == 0 and w == "\u062F\u0627\u0646")]
        if not sure:
            continue
        maybe = [i for i, w in enumerate(every) if i in sure or _MAY_BE_OTHER.search(w)]

        def verse(a: int, b: int) -> bool:
            return b > a and is_verse(text[places[a][0]:places[b][1]])

        # Three words or more with no such letter are also text of their own. That can be a verse with a mistake.
        end = len(places) - 1
        start = sure[0] if verse(0, sure[0] - 1) else maybe[0] if maybe[0] > 2 or verse(0, maybe[0] - 1) else 0
        end = sure[-1] if verse(sure[-1] + 1, end) else maybe[-1] if end - maybe[-1] > 2 or verse(maybe[-1] + 1, end) else end
        if is_other_language(every[start:end + 1], 2 if len(every) > 2 else 1):
            out.append((places[start][0], places[end][1]))
    return out


# "- " or "1. " at the start of a line
_LIST_ITEM = re.compile(rf"\s*(?:[-*\u2022\u2013]|[{_DIGITS}]{{1,3}}\s*[.)-])")
# Words that people put before and after a verse and that are not a part of it: "I seek refuge in Allah ...", the name of
# the surah, "Ayat al-Kursi", "the verse:", "Allah the Exalted said" without a colon, a greeting, "amen", a hashtag of one or
# two words, and "Allah the Great has spoken the truth". Not "Allah said" alone, because a verse with one changed word can start with it.
_PRAISE = r"(?:تعال[ىي]|سبحانه|تبارك|عز\s+وجل|جل\s+(?:وعلا|جلاله|شانه|في\s+علاه))"
_A_SURAH = rf"سور[ةه]\s+(?:{_ANY_NAME})"
_A_VERSE = "(?:ال)?اي(?:[ةه]|ات)"
_A_TAG = f"#[{_ARABIC}]+(?:_[{_ARABIC}]+)?(?![_{_ARABIC}])"
_GREETING = (
    r"(?:صباح|مساء)\s+(?:الخير|النور)|جمع[ةه]\s+(?:مبارك|طيب)[ةه]|رمضان\s+(?:كريم|مبارك)|عيد(?:كم)?\s+(?:سعيد|مبارك)"
    rf"|السلام\s+عليكم(?:\s+ورحم[ةه]\s+الله(?:\s+(?:تعال[ىي]\s+)?وبركاته)?|(?=[^{_ARABIC}]*\Z))|جزا(?:كم|ك)\s+الله\s+(?:كل\s+)?خيرا?"
)
_BEFORE_VERSE = re.compile(
    rf"[^{_ARABIC}]*(?:اعوذ\s+بالله\s+(?:السميع\s+العليم\s+)?من\s+الشيطان\s+الرجيم|(?:من\s+)?القران\s+الكريم|اي[ةه]\s+الكرسي|{_A_SURAH}|{_GREETING}|{_A_TAG}|(?:نص\s+)?{_A_VERSE}(?:\s+(?:الكريم|القراني)[ةه])*\s*[:\uFF1A]"
    rf"|{_SAID}\s+(?:(?:الله|ربنا|المول[ىي]|الحق)\s+)?{_PRAISE}(?:[\s،,]+(?:و?{_PRAISE}|في\s+(?:محكم\s+)?(?:كتابه|تنزيله|القران)(?:\s+(?:الكريم|العزيز|الحكيم))?))*)(?![{_ARABIC}])"
)
_AMEN = r"امين(?:\s+يا\s*رب(?:\s+العالمين)?)?"
# "And God knows best", at the end of a reply. In 3:36 more words come after it.
_CLOSING = r"(?:هذا\s+)?والله\s+(?:(?:تعال[ىي]\s+)?(?:اعل[ىي]\s+و)?اعلم|ول[ىي]\s+التوفيق|الموفق)"
# After a verse also its source with no number of the surah: "(سورة الشرح)", "[الشرح]", "(الآية 6)", "(ص: 45)". A name without
# "surah" needs a bracket or a dash, because it can also be a word too many.
_AFTER_VERSE = re.compile(
    rf"(?<![{_ARABIC}_])(?:صدق\s+الله(?:\s+العلي)?(?:\s+العظيم)?|(?<!رسول\s)(?<!قوي\s)(?<!مكين\s)(?<!ناصح\s)(?<!مقام\s)(?<!ثم\s)(?:اللهم\s+)?{_AMEN}|{_CLOSING}|{_GREETING}|{_A_TAG}|(?:{_ANY_NAME})\s+(?=[{_DIGITS}])"
    rf"|(?:(?:من\s+)?{_A_SURAH}|[(\[{{{_A_SIGN}]\s*(?:{_ANY_NAME}))(?:[\s،,:]*{_A_VERSE}(?:\s+رقم)?)?"
    rf"|[(\[]\s*(?:{_A_VERSE}(?:\s+رقم)?|(?:ال)?صفح[ةه]|ص|ج|(?:ال)?جز\u0621(?:\s+[{_ARABIC}]+){{0,2}}|(?:ال)?قران(?:\s+(?:ال)?كريم)?))[^{_ARABIC}]*\Z"
)
# With a madda, "amen" is never the word "trustworthy" of 81:21: "... a secure place. Amen"
_AMEN_LAST = re.compile(rf"(?<![{_ARABIC}_])(?:اللهم\s+)?({_AMEN})[^{_ARABIC}]*\Z")


# The first word of a heading: prayer, dhikr, verse, merit, the last verses, explanation ...
_HEADING = re.compile(rf"(?:(?:ال)?دعاء|ادعي[ةه]|(?:ال)?اذكار|اي[ةه]|ايات|فضل|خواتيم|اواخر|تفسير|تدبر|رسال[ةه]|وقف[ةه]|فائد[ةه])(?![{_ARABIC}])")
# What an explanation says: "this verse", "it shows", "the meaning"
_THIS_VERSE = re.compile(rf"(?<![{_ARABIC}])[وفبل]{{0,2}}(?:هذه|هذا|هاتان|هاتين|هذان)\s+(?:ال)?(?:اي[ةه]|ايات|ايتان|ايتين|سور[ةه])(?![{_ARABIC}])")
_ABOUT = re.compile(
    r"[وف]?(?:(?:ال)?معن[ىي]|معناها|تفسيرها|يعني|تعني|[تي]بين|[تي]وضح|[تي]دل|[تي]شير|[تي]حث|[تي][ؤو]كد|[تي]علمنا|[تي]ذكرنا|[تي]خبرنا|نتعلم|نستفيد|يستفاد)"
    rf"(?![{_ARABIC}])"
)
# The words before and after a text that say that it is a verse: "I seek refuge in Allah ...", "the verse:", "(surah al-Tin)",
# "Allah the Great has spoken the truth"
_CLAIM_BEFORE = re.compile(r"الشيطان|[:\uFF1A]\s*\Z")
_CLAIM_AFTER = re.compile(rf"صدق|[(\[{{\u2013\u2014|-]\s*(?:من\s+)?(?:سور[ةه]|(?:ال)?اي[ةه]|{_ANY_NAME})")
_NUMBER_NEXT = re.compile(rf"[^\S\n]+[{_DIGITS}]+")
_TWO_WORDS = re.compile(r"\S\s+\S")


def trim_span(text: str, start: int, end: int) -> tuple[int, int]:
    """From the first to the last Arabic letter"""
    while start < end and not _ARABIC_LETTER.match(text[start]):
        start += 1
    while end > start and not _ARABIC_LETTER.match(text[end - 1]) and not unicodedata.category(text[end - 1]).startswith("M"):
        end -= 1
    return start, end


def between_formulas(text: str) -> tuple[int, int]:
    """The place of the text between these words"""
    bare, at = _bare_letters(text)
    start = 0
    while m := _BEFORE_VERSE.match(bare[start:]):
        start += m.end()
    end = len(bare)
    while True:
        amen = _AMEN_LAST.search(bare[start:end])
        m = amen if amen and text[at[start + amen.start(1)]] == "\u0622" else _AFTER_VERSE.search(bare[start:end])
        if not m:
            break
        end = start + m.start()
    return trim_span(text, at[start] if start < len(bare) else len(text), at[end] if end < len(bare) else len(text))


def is_formula(text: str) -> bool:
    """Is this nothing but such words?"""
    start, end = between_formulas(text)
    return start >= end


def with_sign(text: str, a: tuple[int, int]) -> tuple[int, int]:
    """The text from the sign right before it on: "#" makes a word a hashtag, and "[" makes a name the source of a verse."""
    return (a[0] - 1, a[1]) if a[0] and text[a[0] - 1] in "#[({" else a


def find_prose(text: str) -> tuple[list[tuple[int, int]], list[str]]:
    """The Arabic sentences that are not a part of a quote, and the ones of them that a reader must know about.

    Without marks, "Allah said:" and vowel marks only titles and other languages are left out: all the other text is a quote.
    A real verse, a verse with a small mistake, and text right before its own surah:ayah are never left out.
    """
    refs = find_references(text)

    def near(part: str) -> bool:
        return validate_text(part).is_valid or is_close_to_verse(part)

    def is_cut(part: str) -> bool:
        parts = re.split(r"\.{2,}|\u2026", part)
        return len(parts) > 1 and all(_TWO_WORDS.search(p.strip()) and near(p) for p in parts)

    def claims(part: str, start: int, end: int) -> bool:
        """Do the words around it say that this is a verse? Then a reader must see it in red when it is not."""
        said = _CLAIM_BEFORE.search(_bare_letters(part[:start])[0]) or _CLAIM_AFTER.search(_bare_letters(part[end:])[0])
        return bool(said) and not _THIS_VERSE.search(_bare_letters(part)[0])

    def is_verse(part: str) -> bool:
        """Also a verse that is cut with dots, and a verse with "I seek refuge in Allah ..." before it or its source after it"""
        if near(part):
            return True
        start, end = between_formulas(part)
        core = part[start:end]
        return is_cut(core) or bool(_TWO_WORDS.search(core) and ((len(core) < len(part) and near(core)) or claims(part, start, end)))

    others = other_languages(text, near)
    # The text without vowel marks and with one alif, the kind of each character, and its place in the text.
    # Kinds: A Arabic letter, L other letter, R reference, n new line, . end of a sentence, 0 number
    chars: list[str] = []
    marks: list[str] = []
    at: list[int] = []
    vowels: list[int] = []
    r = 0
    for i, ch in enumerate(text):
        cat = unicodedata.category(ch)
        if at and ("\u064B" <= ch <= "\u0652" or ch == "\u0670"):
            vowels[-1] += 1
        # U+06E5 and U+06E6 are the small waw and the small ya after a word in the Uthmani text.
        if ch in "\u0640\u06E5\u06E6" or cat[0] == "M" or cat == "Cf":
            continue
        while r < len(refs) and refs[r][2] <= i:
            r += 1
        chars.append("\u0627" if ch in "\u0622\u0623\u0625\u0671" else ch)
        at.append(i)
        vowels.append(0)
        if r < len(refs) and refs[r][1] <= i:
            marks.append("R")
        elif _ARABIC_LETTER.match(ch):
            marks.append("L" if any(a <= i < b for a, b in others) else "A")
        elif cat[0] == "L" and not _ARABIC_BLOCK.match(ch):
            marks.append("L")
        elif ch == "\n":
            marks.append("n")
        elif ch in "!?\u061F" or (
            ch == "." and not (i and (text[i - 1] == "." or unicodedata.category(text[i - 1])[0] == "N")) and text[i + 1:i + 2] != "."
        ):
            marks.append(".")
        else:
            marks.append("0" if cat[0] == "N" else " ")
    bare, kinds = "".join(chars), "".join(marks)
    size = len(bare)

    def words(a: tuple[int, int]) -> int:
        return sum(1 for w in bare[a[0]:a[1]].split() if _ARABIC_LETTER.search(w))

    def trim(start: int, end: int) -> tuple[int, int]:
        while start < end and kinds[start] != "A":
            start += 1
        while end > start and kinds[end - 1] != "A":
            end -= 1
        return start, end

    def source(a: tuple[int, int]) -> str:
        end = at[a[1] - 1] + 1
        while end < len(text) and (text[end] in "\u06E5\u06E6" or unicodedata.category(text[end])[0] == "M"):
            end += 1
        return text[at[a[0]]:end]

    def is_real(a: tuple[int, int]) -> bool:
        return validate_text(source(a)).is_valid

    def left_out(hidden: list[tuple[int, int]], sentences: list[tuple[int, int]]) -> tuple[list[tuple[int, int]], list[str]]:
        """What is left out, and the ones of 2 words or more in the order of the text"""
        parts = [(a, text[a:b]) for a, b in others] + [(at[a[0]], source(a)) for a in sentences]
        unchecked = [
            t for a, t in sorted(parts, key=lambda p: p[0]) if _TWO_WORDS.search(t) and not is_formula(text[with_sign(text, (a, a))[0]:a] + t)
        ]
        return others + [(at[a[0]], at[a[1] - 1] + 1) for a in hidden], unchecked

    def verse_in(a: tuple[int, int]) -> int:
        """Where a part of a sentence starts that is a verse, or almost a verse: after a colon, a comma, or "Allah said" without a colon"""
        for m in _PART_START.finditer(bare[a[0]:a[1]]):
            b = trim(a[0] + m.end(), a[1])
            if words(b) >= (3 if m.group()[0] in "،؛,;" else 2) and is_verse(source(b)):
                return b[0]
        return a[1]

    # In an Arabic reply: a title that ends with a colon or starts with a word such as "prayer", the lines around a list of verses,
    # and a label of 4 words or less before a verse: "The merit of patience: ..."
    rows = [m.span() for m in re.finditer("[^n]+", kinds) if "A" in m.group()]

    def is_title(a: tuple[int, int]) -> bool:
        return bool(re.search(r"[:\uFF1A][\s*_]*\Z", bare[a[0]:a[1]]))

    def is_item(a: tuple[int, int]) -> bool:
        return bool(_LIST_ITEM.match(bare[a[0]:a[1]])) and not is_title(a)

    def is_heading(a: tuple[int, int]) -> bool:
        b = trim(*a)
        return words(b) < 6 and bool(_HEADING.match(bare[b[0]:b[1]]))

    def label(a: tuple[int, int]) -> tuple[int, int] | None:
        colon = re.search(r"[:\uFF1A]", bare[a[0]:a[1]])
        if not colon or colon.start() < 1:
            return None
        b, c = trim(a[0], a[0] + colon.start()), trim(a[0] + colon.end(), a[1])
        if re.search("[LR]", kinds[a[0]:c[0]]) or b[0] == b[1] or words(b) > 4 or words(c) < 2 or (words(b) > 1 and is_real(b)):
            return None
        return b if is_verse(source(c)) and not is_formula(source((b[0], a[0] + colon.end()))) else None

    has_list = sum(map(is_item, rows)) > 1
    titles = [
        trim(*a)
        for i, a in enumerate(rows)
        if len(rows) > 1
        and not re.search("[LR]", kinds[a[0]:a[1]])
        and (is_title(a) or is_heading(a) or (has_list and not is_item(a) and not (i > 0 and is_title(rows[i - 1]))))
    ]
    in_arabic_letters = kinds.count("L") * 10 < kinds.count("A")
    titles = [a for a in titles if not is_verse(source(a)) and verse_in(a) == a[1]] + [b for b in map(label, rows) if b] if in_arabic_letters else []

    # Quotes: text in marks, text after "Allah said:", and text with vowel marks
    quotes: list[tuple[int, int]] = []
    lead_ins: list[tuple[int, int]] = []
    led_marks: dict[int, None] = {}

    def add_led(after: int, start: int) -> None:
        """The text after "Allah said:", up to a closing sign, a full stop, an empty line or a reference"""
        closing = _AFTER_COLON.get(bare[after:start].strip()[-1:])
        end = closing.match(bare, start).end() if closing else size
        stops = [re.compile("[LR]" if end < size else r"[LR.]|n\s*n").search(kinds, start), re.compile(f"[{_MARK}]").search(bare, start)]
        quotes.append(trim(start, min(end, *(x.start() if x else size for x in stops))))

    for pattern in (_LEAD_IN, _LEAD_IN_LONG):
        for m in pattern.finditer(bare):
            start = kinds.find("A", m.end())
            if start == -1 or "L" in kinds[m.end():start]:
                continue
            if pattern is _LEAD_IN:
                lead_ins.append(m.span())
            if re.search(f"[{_MARK}\uFD3E\uFD3F]", bare[m.end():start]):
                led_marks[start] = None
            else:
                add_led(m.end(), start)
    ornate: list[tuple[int, int]] = []
    first = re.search("[\uFD3E\uFD3F]", bare)
    for pattern in (*_MARKED, _ROUND, _ORNATE_TURNED if first and first.group() == "\uFD3E" else _ORNATE):
        for m in pattern.finditer(bare):
            q = trim(*m.span(1))
            if q[0] == q[1] or "L" in kinds[q[0]:q[1]]:
                continue
            # One word in marks is a term, and not a verse, when nothing says that it is a verse.
            if words(q) < 2 and q[0] not in led_marks and not re.match("[^ALR]*R", kinds[q[1]:]):
                continue
            if pattern is _ROUND and not re.match("[^ALRn]{0,6}R", kinds[m.end():]):
                continue
            quotes.append(q)
            if pattern is _ROUND or m.group()[0] in "\uFD3E\uFD3F":
                ornate.append(q)
    # A mark that never closes
    for start in led_marks:
        if not any(q[0] <= start < q[1] for q in quotes):
            add_led(start, start)
    # AI models write a verse with vowel marks, and their own sentences without. Four such words are a quote, up to the next sign.
    signs = _AYAH_NUMBER.sub(lambda m: " " * len(m.group()), bare)

    def led(i: int) -> bool:
        return any(a[0] <= i < a[1] for a in lead_ins)

    def is_free(i: int) -> bool:
        return 0 <= i < size and (kinds[i] == "A" or (signs[i].isspace() and signs[i] != "\n")) and not led(i)

    run: list[tuple[int, int]] = []

    def end_run() -> None:
        if len(run) > 3:
            start, end = run[0][0], run[-1][1]
            while is_free(start - 1):
                start -= 1
            while is_free(end):
                end += 1
            quotes.append(trim(start, end))
        run.clear()

    for m in re.finditer("A+", kinds):
        if led(m.start()) or sum(vowels[m.start():m.end()]) < (m.end() - m.start()) * 0.4:
            continue
        if run:
            space = kinds[run[-1][1]:m.start()]
            if re.search("[nLR.]", space) or len(re.findall("A+", space)) > 2 or re.search(rf"[{_MARK}\uFD3E\uFD3F()\[\]*]", signs[run[-1][1]:m.start()]):
                end_run()
        run.append(m.span())
    end_run()

    # Marks inside marks: the outer ones count. But marks around a whole reply, with a clear quote in it, are not marks around a verse.
    def inside(b: tuple[int, int], a: tuple[int, int]) -> bool:
        return b[0] >= a[0] and b[1] <= a[1] and b[1] - b[0] < a[1] - a[0]

    def clear(a: tuple[int, int]) -> bool:
        return a in ornate or (a[0] in led_marks and not any(b[0] == a[0] and b[1] > a[1] for b in quotes))

    wrappers = [a for a in quotes if any(inside(b, a) and (clear(b) or any(x[0] == a[0] for x in lead_ins)) for b in quotes)]
    quotes = [a for a in quotes if a not in wrappers and not any(inside(a, b) and b not in wrappers for b in quotes)]
    if not quotes:
        return left_out(titles, titles)
    quotes.sort()

    # What each character belongs to: a quote, "Allah said:", or nothing yet
    taken = [""] * size

    def take(start: int, end: int, by: str) -> None:
        taken[start:end] = [by] * (end - start)

    for a in lead_ins:
        take(*a, "lead-in")
    for q in quotes:
        take(*q, "quote")
    # Text that is real from start to end stays one quote, also when it has marks or "Allah said:" in it.
    for m in re.finditer("[^LR]+", kinds):
        a = trim(*m.span())
        if words(a) > 1 and is_real(a):
            take(*a, "whole")
    pieces: list[tuple[int, int]] = []
    start = -1
    for i in range(size + 1):
        is_open = i < size and not taken[i] and kinds[i] not in "LRn"
        if is_open and start == -1:
            start = i
        if is_open or start == -1:
            continue
        a = trim(start, i)
        if a[1] > a[0]:
            pieces.append(a)
        start = -1

    # In a reply in another language, only the sentence on the line of the quote is left out.
    def next_to_quote(a: tuple[int, int]) -> bool:
        start, end = a
        while start > 0 and kinds[start - 1] not in "Ln":
            start -= 1
        while end < size and kinds[end] not in "Ln":
            end += 1
        return any(q[0] >= start and q[1] <= end for q in quotes)

    # Under a verse in quotation marks: "This verse shows that ...". Under a verse with vowel marks: a sentence with none.
    def has_vowels(a: tuple[int, int]) -> bool:
        return sum(vowels[a[0]:a[1]]) > words(a)

    voweled = any(words(q) > 2 and has_vowels(q) and is_real(q) for q in quotes)

    def is_prose(a: tuple[int, int]) -> bool:
        if words(a) < 3:
            return False
        part = bare[a[0]:a[1]]
        about = _THIS_VERSE.search(part) or _ABOUT.match(part)
        return bool(next_to_quote(a) or about or (voweled and not has_vowels(a))) and not is_verse(source(a))

    in_arabic = kinds.count("L") * 10 < kinds.count("A") and bool(lead_ins or ornate or any(map(is_prose, pieces)))

    def has_own_reference(q: tuple[int, int]) -> bool:
        return bool(re.match("[^ALR]*R", kinds[q[1]:]))

    # "- " or "1. " and then only this text
    def in_list(a: tuple[int, int]) -> bool:
        start = kinds.rfind("n", 0, a[0]) + 1
        return not re.search("[AL]", kinds[start:a[0]]) and bool(_LIST_ITEM.match(bare[start:a[0]]))

    def is_quote(a: tuple[int, int]) -> bool:
        if a in titles:
            return False
        if not in_arabic and not next_to_quote(a):
            return True
        if in_list(a) and any(in_list(q) for q in quotes):
            return True
        # A real verse. And text that is almost a verse: that is a verse with a mistake, not the words of the answer.
        if words(a) > 1 and is_verse(source(a)):
            return True
        gap = re.compile("[^ALR]*(R+)").match(kinds, a[1])
        if not gap:
            return False
        # The reference belongs to this text, or to the quote in the same sentence after it: "In 94:6 Allah says: ...". The name of a hadith book is not a quote.
        if any(ref[3] and ref[1] == at[gap.start(1)] for ref in refs):
            return False
        # '"..." every Muslim (2:255)': the reference belongs to the quote before it, and is compared with that one.
        last = next((q for q in reversed(quotes) if q[1] <= a[0]), None)
        if last and not re.search("[LRn.]", kinds[last[1]:a[0]]):
            return False
        following = next((q for q in quotes if q[0] >= gap.end()), None)
        return following is None or has_own_reference(following) or bool(re.search("[Rn.]", kinds[gap.end():following[0]].rstrip(" n")))

    prose = [a for a in (trim(a[0], verse_in(a)) for a in pieces if not is_quote(a)) if a[1] > a[0]]
    # The signs on both sides of a quote, so that it is not read together with the text next to it
    edges: list[tuple[int, int]] = []
    for q in quotes:
        if taken[q[0]] == "whole":
            continue
        i = q[0]
        while i > 0 and kinds[i - 1] != "A":
            edges.append((i - 1, i))
            i -= 1
        i = q[1]
        while i < size and kinds[i] != "A":
            edges.append((i, i + 1))
            i += 1
    hidden = [a for a in lead_ins if taken[a[0]] == "lead-in"] + prose + edges
    return left_out(hidden, prose)


def find_quote_spans(text: str, hidden: list[tuple[int, int]]) -> list[tuple[int, int]]:
    breaks = [False] * len(text)
    for a, b in hidden:
        breaks[a:b] = [True] * (b - a)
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
    clean = clean_quran_input(quote)
    if not norm_key(clean):
        return False
    opening = verse_keys[0][1] + " "
    keys = [norm_key(clean), spelling_key(clean)]
    keys += [k[len(opening):] for k in keys if k.startswith(opening)]
    spellings = [
        " ".join(key(v) for v in rng)
        for key in (lambda v: norm_key(v["text"]), lambda v: norm_key(v.get("textImlaei") or v["text"]), lambda v: spelling_key(v.get("textImlaei") or v["text"]))
    ]
    return any(whole_word_match(sp, k, k.replace(" ", "")) for k in dict.fromkeys(keys) for sp in spellings)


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
        a, b = trim_span(text, line_start, i)
        if b > a:
            out.append((a, b))
        line_start = i + 1
    return out


def split_spans(text: str, spans: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """The quotes to check.

    A span that is not in the Quran as it stands can still be right: when it has other words before or after
    the verse, when it is cut with "...", or when it is a list of verses with one on each line.
    """

    def real(a: tuple[int, int]) -> bool:
        return validate_text(text[a[0]:a[1]]).is_valid

    def in_parts(a: tuple[int, int]) -> list[tuple[int, int]] | None:
        # With the number after it: "... الرعد ٢٨" is a source, and "... الرعد" can be a word too many.
        number = _NUMBER_NEXT.match(text, a[1])
        sign = with_sign(text, a)[0]
        start, end = (sign + x for x in between_formulas(text[sign:a[1]] + (number.group() if number else "")))
        end = min(a[1], end)
        if start >= end:
            return []
        # Inside the brackets of a verse, "amen" is a word that the verse does not have.
        if re.match(r"\s*[\uFD3E\uFD3F]", text[a[1]:a[1] + 9]) and "\u0622مين" in text[end:a[1]]:
            return None
        if end - start < a[1] - a[0] and real((start, end)):
            return [(start, end)]
        parts, after = [], start
        for m in re.finditer(r"\.{2,}|\u2026", text[start:end]):
            parts.append(trim_span(text, after, start + m.start()))
            after = start + m.end()
        parts.append(trim_span(text, after, end))
        return parts if len(parts) > 1 and all(re.search(r"\S\s+\S", text[p[0]:p[1]]) and real(p) for p in parts) else None

    def checked(a: tuple[int, int]) -> list[tuple[int, int]] | None:
        if is_formula(text[slice(*with_sign(text, a))]):
            return []
        return [a] if real(a) else in_parts(a)

    quotes = []
    for a in spans:
        parts = checked(a)
        if parts is None:
            lines = line_spans(text, a)
            parts = [a] if len(lines) < 2 else []
            for line in lines if len(lines) > 1 else []:
                found = checked(line)
                parts += [line] if found is None else found
        quotes += parts
    return quotes or spans


def validate_answer(text: str) -> AnswerCheck:
    hidden, unchecked = find_prose(text)
    spans = split_spans(text, find_quote_spans(text, hidden))
    refs = find_references(text)
    cited = pair_references(text, spans, refs)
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
    return AnswerCheck(quotes=quotes, unchecked=unchecked, all_valid=all_valid)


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
