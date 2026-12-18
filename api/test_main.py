"""Correctness checks for the FastAPI engine (mirrors src/correctness.test.ts)."""
from api.main import validate_text, verses

BYREF = {f"{v['surah']}:{v['ayah']}": v for v in verses}
BASMALA = BYREF["1:1"]["text"]


def body(ref: str) -> str:
    v = BYREF[ref]
    t = v["text"]
    if v["ayah"] == 1 and v["surah"] not in (1, 9) and t.startswith(BASMALA + " "):
        return t[len(BASMALA) + 1:]
    return t


def ar(n: int) -> str:
    return "".join("٠١٢٣٤٥٦٧٨٩"[int(c)] for c in str(n))


def test_every_verse_with_and_without_marker():
    bad = []
    for v in verses:
        ref = f"{v['surah']}:{v['ayah']}"
        for text in (v["text"], f"{v['text']} ﴿{ar(v['ayah'])}﴾"):
            r = validate_text(text)
            if not r.is_valid or not r.reference:
                bad.append((ref, r.match_type))
    assert bad == []


def test_pasted_numbers_brackets_punctuation():
    q = body("112:1")
    for text in (f"{q} ١", f"{q} ﴿١﴾", f"{q}﴿١﴾", f"{q} ۝١", f"{q} (1)", f"{q} ۱",
                 f"١. {q}", f"{q}.", f"{q}،", f"«{q}»", f"Allah says: {q} (112:1)"):
        r = validate_text(text)
        assert r.is_valid and r.reference == "112:1", text


def test_whole_numbered_surah():
    text = " ".join(f"{body(f'112:{a}')} ﴿{ar(a)}﴾" for a in range(1, 5))
    r = validate_text(text)
    assert r.is_valid and r.reference == "112:1-4" and r.consecutive


def test_repeated_verses_and_surah_boundary():
    assert validate_text(" ".join(body(f"55:{a}") for a in (31, 32, 33))).reference == "55:31-33"
    r = validate_text(f"{body('2:286')} {BASMALA} {body('3:1')} {body('3:2')}")
    assert r.is_valid and r.consecutive


def test_fakes_are_never_valid():
    stitched = validate_text(f"{body('2:255')} {body('112:1')}")
    assert not stitched.is_valid and stitched.consecutive is False
    assert not validate_text("حمن").is_valid  # fragment from inside الرحمن
    assert not validate_text("ان الله غفور ودود").is_valid
    assert not validate_text("١٢٣").is_valid
