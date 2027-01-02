"""Correctness checks for the FastAPI engine (mirrors src/correctness.test.ts)."""
import json
import pathlib
import time

from api.main import find_references, validate_answer, validate_text, verses

BYREF = {f"{v['surah']}:{v['ayah']}": v for v in verses}
BASMALA = BYREF["1:1"]["text"]
REFS = json.loads((pathlib.Path(__file__).parent.parent / "test-data" / "hadith-references.json").read_text(encoding="utf-8"))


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


def test_modern_spelling_as_ai_writes_it():
    for text, ref in [
        ("ذلك الكتاب لا ريب فيه هدى للمتقين", "2:2"),
        ("وأقيموا الصلاة وآتوا الزكاة واركعوا مع الراكعين", "2:43"),
        ("يا أيها الذين آمنوا كتب عليكم الصيام", "2:183"),
    ]:
        r = validate_text(text)
        assert r.is_valid and (r.reference == ref or ref in (r.partial_matches or [])), (text, r)
    assert not validate_text("إن الله غفور ودود").is_valid
    assert not validate_text("ذلك الكتاب لا شك فيه هدى للمتقين").is_valid


def test_validate_answer_per_quote_and_references():
    r = validate_answer('The Quran says: "إن مع العسر يسرا" (94:6). Also: "لا يكلف الله نفسا إلا وسعها" (2:286).')
    assert [q.reference_check for q in r.quotes] == ["matches", "matches"]
    assert r.all_valid
    r = validate_answer('Allah says: "إن مع العسر يسرا" (94:8)')
    assert r.quotes[0].validation.is_valid and r.quotes[0].reference_check == "mismatch"
    r = validate_answer('The Quran says: "إِنَّ اللَّهَ غَفُورٌ وَدُودٌ" (85:14)')
    assert not r.quotes[0].validation.is_valid and r.quotes[0].reference_check == "mismatch"
    assert r.quotes[0].cited_text
    assert validate_answer('In 2:300: "لا يكلف الله نفسا إلا وسعها"').quotes[0].reference_check == "not_found"
    r = validate_answer("(١١٢:١-٢) قل هو الله أحد الله الصمد")
    assert r.quotes[0].cited_reference == "112:1-2" and r.quotes[0].reference_check == "matches"
    assert validate_answer('"وجعلنا نومكم سباتا وجعلنا الليل لباسا" (78:9)').quotes[0].reference_check == "matches"
    assert validate_answer('"ربنا آتنا في الدنيا حسنة وفي الآخرة حسنة" (2:200)').quotes[0].reference_check == "mismatch"
    r = validate_answer("قل هو الله أحد\nإن مع العسر يسرا")
    assert [q.validation.reference for q in r.quotes] == ["112:1", "94:6"] and r.all_valid
    r = validate_answer("قل هو الله أحد\nإن الله غفور ودود")
    assert [q.validation.is_valid for q in r.quotes] == [True, False]


def test_a_number_after_a_hadith_book_is_not_a_verse():
    cases = REFS
    verse = "إن مع العسر يسرا"
    for place in cases["hadith"]:
        q = validate_answer(f'"{verse}" ' + place.replace("{}", "2:255")).quotes[0]
        assert (q.cited_reference, q.reference_check) == (None, "none"), place
        assert q.hadith_reference, place
    for place in cases["quran"]:
        q = validate_answer(f'"{verse}" ' + place.replace("{}", "2:255")).quotes[0]
        assert (q.cited_reference, q.reference_check, q.hadith_reference) == ("2:255", "mismatch", None), place
    assert validate_answer(f'"{verse}" (Sahih al-Bukhari 65:4; Quran 94:7)').all_valid is False


def test_a_blessing_after_a_name_is_not_a_quote():
    for b in ("ﷺ", "(صلى الله عليه وسلم)", "(عليه السلام)", "(رضي الله عنه)"):
        r = validate_answer(f'Allah told the Prophet {b}: "إن مع العسر يسرا" (94:6)')
        assert (len(r.quotes), r.all_valid) == (1, True), b
        assert validate_answer(f'The Prophet {b} said: "Actions are by intentions"').quotes == [], b
    assert len(validate_answer("صلى الله عليه وسلم").quotes) == 1
    for text in REFS["wrongQuotes"]:
        r = validate_answer(text)
        assert r.all_valid is False and any(not q.validation.is_valid for q in r.quotes), text
    for text in REFS["afterName"]:
        r = validate_answer(text)
        assert (len(r.quotes), r.all_valid) == (1, True), text


def test_a_reply_that_is_written_in_arabic():
    cases = json.loads((pathlib.Path(__file__).parent.parent / "test-data" / "arabic-replies.json").read_text(encoding="utf-8"))
    for c in cases:
        r = validate_answer(c["text"])
        got = [{"text": q.text, "valid": q.validation.is_valid, "cited": q.cited_reference, "check": q.reference_check} for q in r.quotes]
        assert got == c["quotes"], c["name"]
        assert r.unchecked == c["unchecked"], c["name"]


def test_the_basmala_is_not_a_part_of_95_1_and_97_1():
    for ref in ("95:1", "97:1", "112:1"):
        own = BYREF[ref]["text"].split(" ", 4)[4]
        r = validate_text(own)
        assert r.is_valid and r.reference == ref and r.match_type in ("exact", "normalized"), ref
        assert validate_answer(f'"{own}" ({ref})').quotes[0].cited_text == own, ref


def test_odd_text_is_not_slow():
    text = ("البخاري " + "book of '''''" * 6 + "; 1:1\n") * 60
    start = time.perf_counter()
    find_references(text)
    assert time.perf_counter() - start < 1


def _cases(name: str):
    return json.loads((pathlib.Path(__file__).parent.parent / "test-data" / name).read_text(encoding="utf-8"))


def test_verses_in_other_spellings_and_over_more_verses():
    for c in _cases("real-verses.json"):
        r = validate_text(c["text"])
        assert r.is_valid == c["valid"], c["name"]
        if c["valid"] and c.get("reference"):
            assert r.reference == c["reference"], c["name"]


def test_references_with_the_name_of_a_surah():
    names = _cases("surah-names.json")
    for c in names["one"]:
        quotes = validate_answer(c["text"]).quotes
        assert [(q.validation.is_valid, q.cited_reference, q.reference_check) for q in quotes] == [(True, c["cited"], c["check"])], c["text"]
    for c in names["more"]:
        assert [q.cited_reference for q in validate_answer(c["text"]).quotes] == c["cites"], c["text"]
    for c in names["verse"]:
        r = validate_answer(c["text"])
        assert all(q.validation.is_valid and q.reference_check in ("matches", "none") for q in r.quotes) and r.unchecked == [], c["text"]


def test_a_reply_with_one_changed_verse():
    cases = _cases("changed-verses.json")
    for c in cases["changed"]:
        r = validate_answer(c["text"])
        assert not r.all_valid and any(not q.validation.is_valid for q in r.quotes), c["name"]
    for c in cases["right"]:
        assert all(q.validation.is_valid for q in validate_answer(c["text"]).quotes), c["name"]


def test_a_surah_with_a_changed_word_says_which_word_it_is():
    for c in _cases("changed-words.json"):
        r = validate_text(c["text"])
        assert (r.is_valid, r.match_type, r.unmatched_words or [], r.missing_words or []) == (False, "multi_verse", c["unmatched"], c["missing"]), c["name"]
