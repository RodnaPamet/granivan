"""Content ids: the domain tag separates kinds; the ledger record tag is reserved."""

from __future__ import annotations

import hashlib

from hypothesis import given
from hypothesis import strategies as st

from granivan_core.canonical_json import canonical_json
from granivan_core.content_id import (
    CONTENT_ID_DOMAIN_RESERVED,
    ContentIdError,
    content_id,
)


def test_the_id_is_sha256_over_tag_zero_byte_and_canonical_bytes() -> None:
    value = {"b": "1.50", "a": [1, True]}
    raw = b"granivan.proposal/1\x00" + canonical_json(value)
    assert content_id("granivan.proposal/1", value) == hashlib.sha256(raw).hexdigest()


@given(st.dictionaries(st.text(), st.integers(min_value=-1000, max_value=1000), max_size=3))
def test_two_kinds_never_share_an_id(value: dict[str, int]) -> None:
    assert content_id("granivan.proposal/1", value) != content_id("granivan.verdict/1", value)
    assert content_id("granivan.proposal/1", value) != content_id("granivan.proposal/2", value)


def test_every_version_of_the_ledger_record_kind_is_reserved() -> None:
    for domain in (
        "granivan.ledger-record/1",
        "granivan.ledger-record/2",
        "granivan.ledger-record/10",
    ):
        try:
            content_id(domain, {})
        except ContentIdError as exc:
            assert exc.code == CONTENT_ID_DOMAIN_RESERVED
        else:
            raise AssertionError(f"{domain} was not refused")
    assert len(content_id("granivan.ledger-records/1", {})) == 64
