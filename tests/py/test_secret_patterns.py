"""secret_patterns: the Python reading of .secret-patterns agrees with the shared vectors."""

from __future__ import annotations

import json
import re
from typing import Any, cast

import pytest
from secret_patterns import (
    PATTERNS_FILE,
    VECTORS_FILE,
    PatternFileError,
    SecretPattern,
    compile_pattern,
    is_allowlisted,
    load_secret_patterns,
    scan_text,
    split_lines,
)

FAMILIES = {"alpaca", "ibkr", "thetadata", "anthropic", "jev", "ed25519", "apns", "generic"}


def _patterns() -> list[SecretPattern]:
    return load_secret_patterns(PATTERNS_FILE.read_text(encoding="utf-8"))


def _vectors() -> dict[str, Any]:
    return cast(dict[str, Any], json.loads(VECTORS_FILE.read_text(encoding="utf-8")))


def _must_fire() -> list[dict[str, Any]]:
    return cast(list[dict[str, Any]], _vectors()["must_fire"])


def _must_not_fire() -> list[dict[str, Any]]:
    return cast(list[dict[str, Any]], _vectors()["must_not_fire"])


def _text(vector: dict[str, Any]) -> str:
    return "".join(cast(list[str], vector["parts"]))


def _rules(text: str, patterns: list[SecretPattern]) -> set[str]:
    return {rule for _, rule in scan_text(text, patterns)}


def test_the_real_file_loads_with_unique_ids_and_ascii_matching() -> None:
    patterns = _patterns()
    ids = [p.id for p in patterns]
    assert len(ids) == len(set(ids))
    assert all(p.regex.flags & re.ASCII for p in patterns)


@pytest.mark.parametrize("vector", _must_fire(), ids=lambda v: cast(str, v["name"]))
def test_a_must_fire_vector_fires_exactly_its_rules(vector: dict[str, Any]) -> None:
    assert _rules(_text(vector), _patterns()) == set(cast(list[str], vector["rules"]))


@pytest.mark.parametrize("vector", _must_not_fire(), ids=lambda v: cast(str, v["name"]))
def test_a_must_not_fire_vector_fires_nothing(vector: dict[str, Any]) -> None:
    assert _rules(cast(str, vector["text"]), _patterns()) == set()


def test_every_rule_has_a_must_fire_vector_and_every_family_is_covered() -> None:
    fired = {rule for v in _must_fire() for rule in cast(list[str], v["rules"])}
    assert fired == {p.id for p in _patterns()}
    assert {cast(str, v["family"]) for v in _must_fire()} == FAMILIES


def test_the_vector_file_does_not_match_itself() -> None:
    assert scan_text(VECTORS_FILE.read_text(encoding="utf-8"), _patterns()) == []


def test_a_line_carrying_the_allowlist_marker_is_skipped() -> None:
    vector = _must_fire()[0]
    assert scan_text(_text(vector), _patterns()) != []
    assert scan_text(_text(vector) + "  # pragma: allowlist secret", _patterns()) == []


@pytest.mark.parametrize(
    ("suffix", "skipped"),
    [
        ("  # pragma: allowlist secret", True),
        ("  // pragma: allowlist secret", True),
        ("  /* pragma: allowlist secret */", True),
        ("  <!-- pragma: allowlist secret -->", True),
        ("  -- pragma: allowlist secret  ", True),
        ("  ; pragma: allowlist secret", True),
        # A marker that is not a trailing comment skips nothing.
        ("  pragma: allowlist secret", False),
        ("  # pragma: allowlist secret, and more", False),
        ("  # pragma: allowlist secrets", False),
    ],
)
def test_only_a_trailing_allowlist_comment_skips_a_line(suffix: str, skipped: bool) -> None:
    vector = _must_fire()[0]
    line = _text(vector) + suffix
    assert is_allowlisted(line) is skipped
    assert (scan_text(line, _patterns()) == []) is skipped


def test_a_marker_in_the_middle_of_a_line_hides_nothing_after_it() -> None:
    vector = _must_fire()[0]
    line = "x = 1  # pragma: allowlist secret\t" + _text(vector)
    assert not is_allowlisted(line)
    assert scan_text(line, _patterns()) != []


def test_every_line_ending_splits_a_line_and_cr_alone_is_one() -> None:
    assert split_lines("a\rb\r\nc\nd") == ["a", "b", "c", "d"]
    vector = _must_fire()[0]
    text = "# settings  # pragma: allowlist secret\r" + _text(vector) + "\r"
    assert [line for line, _ in scan_text(text, _patterns())] == [2]


def test_without_re_ascii_the_case_folding_vectors_would_fire() -> None:
    # The proof that re.ASCII is load-bearing: Python's Unicode IGNORECASE folds a
    # Kelvin sign to k, which JavaScript without the u flag does not.
    folding = [v for v in _must_not_fire() if "fold case in ASCII only" in cast(str, v["name"])]
    assert len(folding) == 2
    unicode_patterns = [
        SecretPattern(p.id, p.source, p.flags, compile_pattern(p.source, p.flags, ascii_only=False))
        for p in _patterns()
    ]
    assert _rules(cast(str, folding[0]["text"]), unicode_patterns) != set()


@pytest.mark.parametrize(
    ("line", "reason"),
    [
        ("no-separators-here", "expected"),
        ("one | a", "expected"),
        ("Upper-Case | a | ", "lower-case words"),
        ("trailing- | a | ", "lower-case words"),
        ("empty-regex |  | ", "the regex is empty"),
        ("bad-flag | a | g", 'the flag "g"'),
        ("repeated-flag | a | ii", "is repeated"),
        ("variable-lookbehind | (?<=a+)b | ", "Python refuses"),
        ("nested-class | [[a] | ", "Python refuses"),
        ("js-named-group | (?<n>a) | ", "Python refuses"),
        ("unclosed | (a | ", "Python refuses"),
    ],
)
def test_a_malformed_line_is_refused(line: str, reason: str) -> None:
    with pytest.raises(PatternFileError, match=re.escape(reason)):
        load_secret_patterns(f"# a comment\n{line}\n")


def test_a_repeated_id_and_an_empty_file_are_refused() -> None:
    with pytest.raises(PatternFileError, match="used twice"):
        load_secret_patterns("same | a | \nsame | b | \n")
    with pytest.raises(PatternFileError, match="no pattern"):
        load_secret_patterns("# only a comment\n\n")


def test_a_regex_may_contain_a_bar() -> None:
    (pattern,) = load_secret_patterns("alternation | a|b | i\n")
    assert pattern.source == "a|b"
    assert pattern.flags == "i"
    assert scan_text("x\nB", [pattern]) == [(2, "alternation")]
