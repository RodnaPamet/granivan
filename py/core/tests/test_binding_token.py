"""P-TOK-1 (Step 0e, spec 2.5.3): whole-token binding matching against the shared vectors
(packages/core binding-token.test.ts runs the same file), and the property of T-TOK-1.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st

from granivan_core.binding_token import (
    BINDINGS,
    binding_tokens_in,
    ends_in_binding,
    other_binding,
    tokens_of,
)

CASES: list[dict[str, Any]] = json.loads(
    (Path(__file__).resolve().parents[3] / "evals/config/vectors.json").read_text("utf-8")
)["tokens"]


def test_the_vectors_cover_the_named_cases() -> None:
    texts = {c["text"] for c in CASES}
    for t in ("delivery", "deliver-live", "live", "LIVE", "paper_live", "livestock", "alive"):
        assert t in texts
    for t in ("db-desk-live", "ticket-signing-key-live", "paperless", ""):
        assert t in texts


@pytest.mark.parametrize("case", CASES, ids=[json.dumps(c["text"]) for c in CASES])
def test_token_vector(case: dict[str, Any]) -> None:
    assert tokens_of(case["text"]) == case["tokens"]
    assert binding_tokens_in(case["text"]) == case["bindings"]
    for b in BINDINGS:
        assert ends_in_binding(case["text"], b) is (case.get("ends_in") == b)


def test_other_binding() -> None:
    assert (other_binding("paper"), other_binding("live")) == ("live", "paper")


_WORD = st.from_regex(r"[a-z][a-z0-9]{0,8}", fullmatch=True).filter(
    lambda w: w not in ("paper", "live")
)


@given(st.lists(_WORD, min_size=1, max_size=5), st.sampled_from(["-", "_", "."]))
def test_non_binding_words_plus_paper_end_in_paper_and_carry_only_paper(
    words: list[str], sep: str
) -> None:
    name = f"{sep.join(words)}-paper"
    assert ends_in_binding(name, "paper")
    assert not ends_in_binding(name, "live")
    assert binding_tokens_in(name) == ["paper"]
