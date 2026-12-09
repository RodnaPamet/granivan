"""Cross-language golden vectors (evals/canonical/vectors.json).

packages/core reads the same file in src/canonical-vectors.test.ts; both must agree byte
for byte.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import pytest

from granivan_core.canonical_json import CanonicalJsonError, canonical_json, parse_json
from granivan_core.content_id import ContentIdError, content_id
from granivan_core.decimal_string import (
    DecimalStringError,
    assert_decimal_string,
    is_decimal_string,
)

VECTORS: dict[str, Any] = json.loads(
    (Path(__file__).resolve().parents[3] / "evals/canonical/vectors.json").read_text("utf-8")
)
DOMAINS: list[str] = VECTORS["domains"]
ACCEPTED: list[dict[str, Any]] = VECTORS["canonical"]["accepted"]
REFUSED: list[dict[str, Any]] = VECTORS["canonical"]["refused"]


def _code(run: Any) -> str:
    try:
        run()
    except (CanonicalJsonError, ContentIdError, DecimalStringError) as exc:
        return str(exc.code)
    return "ACCEPTED"


def test_the_file_holds_at_least_40_vectors_and_no_duplicate_name() -> None:
    names = [v["name"] for v in ACCEPTED + REFUSED]
    assert len(names) >= 40
    assert len(set(names)) == len(names)


def test_derived_fields_match_the_hand_written_canonical_text() -> None:
    for v in ACCEPTED:
        raw = v["canonical"].encode("utf-8")
        assert raw.hex() == v["canonical_hex"], v["name"]
        for d in DOMAINS:
            assert hashlib.sha256(d.encode() + b"\x00" + raw).hexdigest() == v["ids"][d], v["name"]


@pytest.mark.parametrize("v", ACCEPTED, ids=[v["name"] for v in ACCEPTED])
def test_accepted_vector(v: dict[str, Any]) -> None:
    value = parse_json(v["input"])
    assert canonical_json(value).hex() == v["canonical_hex"]
    ids = [content_id(d, value) for d in DOMAINS]
    assert ids == [v["ids"][d] for d in DOMAINS]
    assert len(set(ids)) == len(DOMAINS)


@pytest.mark.parametrize("v", REFUSED, ids=[v["name"] for v in REFUSED])
def test_refused_vector(v: dict[str, Any]) -> None:
    assert _code(lambda: canonical_json(parse_json(v["input"]))) == v["code"]


def test_decimal_strings() -> None:
    for s in VECTORS["decimal_string"]["accepted"]:
        assert is_decimal_string(s), s
        assert assert_decimal_string(s) == s
    for r in VECTORS["decimal_string"]["refused"]:
        assert not is_decimal_string(r["value"]), r["value"]
        assert _code(lambda r=r: assert_decimal_string(r["value"])) == r["code"]


def test_content_id_domains() -> None:
    for r in VECTORS["content_id_domain"]["refused"]:
        assert _code(lambda r=r: content_id(r["domain"], None)) == r["code"], r["domain"]
