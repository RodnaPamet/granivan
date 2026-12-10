"""The egress scanner (Step 0f, spec 2.8.2; G28); twin of packages/core/src/egress-scan.ts.

``scan(value)`` returns the ids of the rules of .secret-patterns that fire on a value about
to leave a process, sorted and each once; ``()`` means clean. It never returns or logs the
matched text. Both languages pass evals/egress-scan/vectors.json.

1. Walk the value. A ``dict`` with ``str`` keys, a ``list`` or ``tuple``, a ``str``, an
   ``int``, a ``float``, a ``bool`` and ``None`` are scannable. Nesting deeper than
   ``EGRESS_SCAN_MAX_DEPTH`` containers returns ``(EGRESS_DEPTH_RULE,)``; a cycle or any
   other type returns ``(EGRESS_UNSCANNABLE_RULE,)``. Each is a hit, never a pass.
2. Every key and string leaf is normalised: the invisible and bidirectional controls are
   removed, the text is NFKC-folded, and the controls are removed again.
3. The texts tested: every key alone; every leaf alone; and every leaf with the nearest
   key above it, as ``"<key>": "<leaf>"`` (JSON-quoted, as JavaScript's JSON.stringify
   writes them). A number or boolean leaf is written as its JSON text. Each text is split
   into lines on \\r\\n, \\r and \\n, and a line that ends in "=", ":", "=>" or "(" is also
   read joined with the next one.
4. Every rule runs over every line, compiled with re.ASCII added to its flags. Leaves are
   never joined into one string, and nothing is base64-decoded.
"""

from __future__ import annotations

import json
import re
import unicodedata
from typing import Final

from granivan_core.generated.secret_patterns import SECRET_RULES

EGRESS_SCAN_MAX_DEPTH: Final = 32
EGRESS_DEPTH_RULE: Final = "egress-depth-exceeded"
EGRESS_UNSCANNABLE_RULE: Final = "egress-unscannable"

_FLAG_BITS: Final = {"i": re.IGNORECASE, "m": re.MULTILINE, "s": re.DOTALL}


def _compile(source: str, flags: str) -> re.Pattern[str]:
    bits = re.ASCII
    for flag in flags:
        bits |= _FLAG_BITS[flag]
    return re.compile(source, bits)


_COMPILED: Final[tuple[tuple[str, re.Pattern[str]], ...]] = tuple(
    (rule.id, _compile(rule.source, rule.flags)) for rule in SECRET_RULES
)

EGRESS_RULE_IDS: Final[tuple[str, ...]] = (
    *(rule.id for rule in SECRET_RULES),
    EGRESS_DEPTH_RULE,
    EGRESS_UNSCANNABLE_RULE,
)

# U+00AD, U+200B-U+200F, U+202A-U+202E, U+2060-U+2064, U+2066-U+2069, U+FEFF and U+180E.
_INVISIBLE: Final = re.compile(
    "[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]"
)
_LINE_BREAK: Final = re.compile(r"\r\n|\r|\n")
_CONTINUES: Final = re.compile(r"(?:[=:(]|=>)[ \t]*\Z")


def normalise_for_scan(text: str) -> str:
    """The text a rule is run on: controls removed, NFKC-folded, controls removed again."""
    return _INVISIBLE.sub("", unicodedata.normalize("NFKC", _INVISIBLE.sub("", text)))


class _UnscannableError(Exception):
    def __init__(self, rule: str) -> None:
        super().__init__(rule)
        self.rule = rule


def _json_text(text: str) -> str:
    return json.dumps(text, ensure_ascii=False)


def _leaf_text(value: object) -> str | None:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        # No float is money (G1); one is still scanned, written as JavaScript's String() would.
        return str(int(value)) if value.is_integer() and abs(value) < 1e21 else repr(value)
    if isinstance(value, str):
        return normalise_for_scan(value)
    return None


def _collect(
    value: object, key: str | None, depth: int, ancestors: set[int], texts: list[str]
) -> None:
    if value is None:
        return
    leaf = _leaf_text(value)
    if leaf is not None:
        texts.append(leaf)
        if key is not None:
            texts.append(f"{_json_text(key)}: {_json_text(leaf)}")
        return
    if type(value) not in (dict, list, tuple):
        raise _UnscannableError(EGRESS_UNSCANNABLE_RULE)
    if id(value) in ancestors:
        raise _UnscannableError(EGRESS_UNSCANNABLE_RULE)
    if depth + 1 > EGRESS_SCAN_MAX_DEPTH:
        raise _UnscannableError(EGRESS_DEPTH_RULE)
    identity = id(value)
    ancestors.add(identity)
    if isinstance(value, dict):
        for k, v in value.items():  # pyright: ignore[reportUnknownVariableType]
            if not isinstance(k, str):
                raise _UnscannableError(EGRESS_UNSCANNABLE_RULE)
            nk = normalise_for_scan(k)
            texts.append(nk)
            _collect(v, nk, depth + 1, ancestors, texts)  # pyright: ignore[reportUnknownArgumentType]
    else:
        for item in value:  # pyright: ignore[reportUnknownVariableType, reportGeneralTypeIssues]
            _collect(item, key, depth + 1, ancestors, texts)  # pyright: ignore[reportUnknownArgumentType]
    ancestors.discard(identity)


def _lines_of(text: str, out: list[str]) -> None:
    lines = _LINE_BREAK.split(text)
    for i, line in enumerate(lines):
        out.append(line)
        if i + 1 < len(lines) and _CONTINUES.search(line) is not None:
            out.append(f"{line.rstrip(' \t')} {lines[i + 1].lstrip(' \t')}")


def scan(value: object) -> tuple[str, ...]:
    """The ids of the rules that fire on ``value``, sorted, each once; () when clean."""
    texts: list[str] = []
    try:
        _collect(value, None, 0, set(), texts)
    except _UnscannableError as err:
        return (err.rule,)
    lines: list[str] = []
    for text in texts:
        _lines_of(text, lines)
    found = {rule_id for rule_id, regex in _COMPILED if any(regex.search(line) for line in lines)}
    return tuple(sorted(found))
