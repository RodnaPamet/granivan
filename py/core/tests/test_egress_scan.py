"""T31 (Step 0f, spec 2.8.2): the Python egress scanner gives the same ids as TypeScript.

It reads evals/egress-scan/vectors.json and evals/secret-patterns/vectors.json, as
packages/core/src/egress-scan.test.ts does, and records this runtime's Unicode version.
"""

from __future__ import annotations

import json
import sys
import unicodedata
from pathlib import Path
from typing import Any, cast

import pytest

from granivan_core.egress_scan import (
    EGRESS_DEPTH_RULE,
    EGRESS_RULE_IDS,
    EGRESS_SCAN_MAX_DEPTH,
    EGRESS_UNSCANNABLE_RULE,
    normalise_for_scan,
    scan,
)

ROOT = Path(__file__).resolve().parents[3]
VECTORS = cast(
    dict[str, Any],
    json.loads((ROOT / "evals/egress-scan/vectors.json").read_text(encoding="utf-8")),
)
SECRET_VECTORS = cast(
    dict[str, Any],
    json.loads((ROOT / "evals/secret-patterns/vectors.json").read_text(encoding="utf-8")),
)
FOLDED: dict[str, list[str]] = {
    f["name"]: f["rules"] for f in VECTORS["secret_pattern_vectors_folded"]
}


def _filled(value: object, fill: dict[str, list[str]]) -> object:
    def text(s: str) -> str:
        for token, parts in fill.items():
            s = s.replace(token, "".join(parts))
        return s

    if isinstance(value, str):
        return text(value)
    if isinstance(value, list):
        return [_filled(v, fill) for v in cast(list[object], value)]
    if isinstance(value, dict):
        return {text(k): _filled(v, fill) for k, v in cast(dict[str, object], value).items()}
    return value


def _nest(depth: int, leaf: object) -> object:
    v = leaf
    for _ in range(depth):
        v = [v]
    return v


def test_the_runtime_unicode_version_is_recorded() -> None:
    print(f"Python {sys.version.split()[0]}, Unicode {unicodedata.unidata_version}")
    major, minor = (int(p) for p in unicodedata.unidata_version.split(".")[:2])
    assert (major, minor) >= (15, 0)


def test_the_vector_file_names_its_format() -> None:
    assert VECTORS["format"] == "granivan.egress-scan-vectors/1"


@pytest.mark.parametrize("vector", VECTORS["hit"], ids=lambda v: str(v["name"]))
def test_hit(vector: dict[str, Any]) -> None:
    assert scan(_filled(vector["value"], vector.get("fill", {}))) == tuple(vector["rules"])


@pytest.mark.parametrize("vector", VECTORS["clean"], ids=lambda v: str(v["name"]))
def test_clean(vector: dict[str, Any]) -> None:
    assert scan(vector["value"]) == ()


@pytest.mark.parametrize("vector", SECRET_VECTORS["must_fire"], ids=lambda v: str(v["name"]))
def test_secret_pattern_must_fire(vector: dict[str, Any]) -> None:
    assert scan("".join(vector["parts"])) == tuple(sorted(vector["rules"]))


@pytest.mark.parametrize("vector", SECRET_VECTORS["must_not_fire"], ids=lambda v: str(v["name"]))
def test_secret_pattern_must_not_fire_unless_folded(vector: dict[str, Any]) -> None:
    expected = tuple(FOLDED.get(vector["name"], []))
    assert scan(vector["text"]) == expected
    assert scan({"note": vector["text"]}) == expected


def test_depth_limit() -> None:
    assert scan(_nest(EGRESS_SCAN_MAX_DEPTH, "x")) == ()
    assert scan(_nest(EGRESS_SCAN_MAX_DEPTH + 1, "x")) == (EGRESS_DEPTH_RULE,)


def test_a_cycle_is_unscannable_and_a_shared_object_is_not() -> None:
    a: dict[str, object] = {"b": 1}
    a["self"] = a
    assert scan(a) == (EGRESS_UNSCANNABLE_RULE,)
    shared = {"a": "x"}
    assert scan({"one": shared, "two": shared, "list": [shared, shared]}) == ()


class _Thing:
    pass


@pytest.mark.parametrize(
    "value",
    [{"f": len}, {"t": _Thing()}, {1: "x"}, {"s": {1, 2}}, {"b": b"bytes"}, {"o": object()}],
    ids=["function", "instance", "int key", "set", "bytes", "object"],
)
def test_what_is_not_plain_data_is_unscannable(value: object) -> None:
    assert scan(value) == (EGRESS_UNSCANNABLE_RULE,)


def test_ids_only() -> None:
    secret = "".join(["FakeBearer0", "Example0Token0001"])
    ids = scan({"authorization": f"Bearer {secret}"})
    assert ids == ("bearer-token",)
    assert all(i in EGRESS_RULE_IDS and secret not in i for i in ids)


def test_u180e_is_a_format_character_and_each_control_is_removed() -> None:
    assert unicodedata.category("\u180e") == "Cf"
    for c in "\u00ad\u180e\u200b\u200f\u202a\u202e\u2060\u2064\u2066\u2069\ufeff":
        assert normalise_for_scan(f"a{c}b") == "ab"
    full_width = "".join(chr(0xFF21 + ord(c) - ord("A")) for c in "APCA")
    assert normalise_for_scan(full_width) == "APCA"
    assert normalise_for_scan(chr(0x212A)) == "K"  # KELVIN SIGN


def test_the_key_value_line_keeps_non_ascii_as_typescript_does() -> None:
    # Step 0H-review: TypeScript builds the line with JSON.stringify, which writes non-ASCII
    # as itself; json.dumps must too (ensure_ascii=False), or the two scanners would run the
    # rules on different text.
    from granivan_core.egress_scan import _json_text  # pyright: ignore[reportPrivateUsage]

    assert _json_text("é\u00a0✓") == '"é\u00a0✓"'
