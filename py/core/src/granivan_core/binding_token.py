"""Whole-token binding matching (Step 0e, spec 2.5.3); twin of packages/core binding-token.ts.

A name's tokens are its lower-cased runs of ``[a-z0-9]``: "delivery" is one token and
carries no binding, while "signing-key-live" ends in the token "live". Underscore
separates too: db-validator_review-paper has the tokens db, validator, review, paper.
"""

from __future__ import annotations

import re
from typing import Final, Literal

type Binding = Literal["paper", "live"]

BINDINGS: Final[tuple[Binding, ...]] = ("paper", "live")

_SEPARATOR: Final = re.compile(r"[^a-z0-9]+")


def tokens_of(text: str) -> list[str]:
    """The lower-cased runs of [a-z0-9] in ``text``, in order; empties dropped."""
    return [t for t in _SEPARATOR.split(text.lower()) if t != ""]


def binding_tokens_in(text: str) -> list[Binding]:
    """The binding tokens ``text`` carries, in order of first appearance, each once."""
    out: list[Binding] = []
    for t in tokens_of(text):
        if t == "paper" and "paper" not in out:
            out.append("paper")
        elif t == "live" and "live" not in out:
            out.append("live")
    return out


def ends_in_binding(name: str, binding: Binding) -> bool:
    """True when the last token of ``name`` is ``binding``."""
    t = tokens_of(name)
    return len(t) > 0 and t[-1] == binding


def other_binding(binding: Binding) -> Binding:
    return "live" if binding == "paper" else "paper"
