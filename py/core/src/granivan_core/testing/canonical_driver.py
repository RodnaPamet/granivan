"""The Python side of the cross-language canonical-JSON attack (Step 0H-review). Tests only.

Started by tests/helpers/python-child.ts through tests/py/guarded_main.py (network guard
first), once per batch. It reads one JSON command from stdin and writes one JSON reply to
stdout:

- ``{"op": "evaluate", "cases": [{"text", "domain", "decimal"}, ...]}`` evaluates each
  case and replies ``{"results": [...]}``.
- ``{"op": "corpus", "seed": n, "count": n}`` generates ``count`` JSON texts with
  hypothesis (seeded, generate phase only), evaluates them as ``evaluate`` would, and
  replies ``{"cases": [...], "results": [...]}``, so the TypeScript side can evaluate the
  same texts and compare.

A case's result is ``{"parse", "domain", "id", "decimal"}``: ``parse`` is the canonical
bytes in hex or a refusal code, ``domain`` and ``decimal`` are ``OK`` or a refusal code,
``id`` is the content id when both the text and the domain are accepted. An exception
that is not one of the typed refusals is reported as ``UNEXPECTED:<type>``, never
swallowed into a code: that is itself a disagreement.

The transport is stdlib ``json``: a lone surrogate the TypeScript side escapes as
``\\udXXX`` arrives here as the same lone code point, so both sides read the same text.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable
from typing import cast

from granivan_core.canonical_json import CanonicalJsonError, canonical_json, parse_json
from granivan_core.content_id import ContentIdError, assert_content_id_domain, content_id
from granivan_core.decimal_string import DecimalStringError, assert_decimal_string

Result = dict[str, object]


def _code(run: Callable[[], object]) -> str:
    try:
        run()
    except (CanonicalJsonError, ContentIdError, DecimalStringError) as exc:
        return str(exc.code)
    except Exception as exc:  # an untyped failure is reported, not hidden
        return f"UNEXPECTED:{type(exc).__name__}"
    return "OK"


def evaluate(text: str, domain: str, decimal: str) -> Result:
    value: object = None
    parsed = False
    try:
        value = parse_json(text)
        parse: str = canonical_json(value).hex()
        parsed = True
    except CanonicalJsonError as exc:
        parse = str(exc.code)
    except Exception as exc:  # an untyped failure is reported, not hidden
        parse = f"UNEXPECTED:{type(exc).__name__}"
    domain_code = _code(lambda: assert_content_id_domain(domain))
    cid: str | None = None
    if parsed and domain_code == "OK":
        cid = content_id(domain, value)
    return {
        "parse": parse,
        "domain": domain_code,
        "id": cid,
        "decimal": _code(lambda: assert_decimal_string(decimal)),
    }


def _evaluate_cases(cases: list[dict[str, str]]) -> list[Result]:
    return [evaluate(c["text"], c["domain"], c["decimal"]) for c in cases]


def hypothesis_corpus(seed: int, count: int) -> list[dict[str, str]]:
    """``count`` cases whose JSON text hypothesis wrote from a grammar of its own."""
    from hypothesis import HealthCheck, Phase, given, settings
    from hypothesis import seed as hypothesis_seed
    from hypothesis import strategies as st

    hexdigit = st.sampled_from("0123456789abcdefABCDEF")
    surrogate = st.integers(0xD800, 0xDFFF).map(lambda c: f"\\u{c:04x}")
    escape = st.one_of(
        st.sampled_from(['\\"', "\\\\", "\\/", "\\b", "\\f", "\\n", "\\r", "\\t"]),
        st.lists(hexdigit, min_size=4, max_size=4).map(lambda h: "\\u" + "".join(h)),
        surrogate,
        st.sampled_from(["\\x", "\\u12", "\\", "\\U0041"]),
    )
    raw = st.characters(exclude_characters='"\\')
    # A surrogate pair as two code points joins into one character, as in TypeScript.
    odd = st.sampled_from(["\U0001f600", "\ud83d\ude00", "\ud800", "\udfff", "\x00"])
    piece = st.one_of(raw, escape, odd)
    string = st.lists(piece, max_size=12).map(lambda p: '"' + "".join(p) + '"')

    def join(parts: tuple[str, ...]) -> str:
        return "".join(parts)

    def concat(*parts: st.SearchStrategy[str]) -> st.SearchStrategy[str]:
        return st.tuples(*parts).map(join)

    def one(*values: str) -> st.SearchStrategy[str]:
        return st.sampled_from(values)

    digits = st.text("0123456789", min_size=1, max_size=24)
    number = st.one_of(
        st.integers(-(2**54), 2**54).map(str),
        concat(
            one("", "-", "+", "--"),
            digits,
            one("", ".", ".0", ".5", ".05e1"),
            one("", "e1", "E+2", "e-3", "e"),
        ),
        st.integers(4290, 4400).map(lambda n: "9" * n),
        one("-0", "01", "NaN", "Infinity", "-Infinity", "0x1"),
    )
    literal = one("true", "false", "null", "tru", "nul", "True")
    ws = one("", "", "", " ", "\n", "\t", "\r\n", "\u00a0", "\ufeff")

    def wrap(open_: str, close: str) -> Callable[[list[str]], str]:
        return lambda xs: open_ + ",".join(xs) + close

    def containers(children: st.SearchStrategy[str]) -> st.SearchStrategy[str]:
        member = concat(string, ws, st.just(":"), children)
        same_key = concat(one('"a"', '"\\u0061"', '"b"'), st.just(":"), children)
        return st.one_of(
            st.lists(children, max_size=5).map(wrap("[", "]")),
            st.lists(member, max_size=5).map(wrap("{", "}")),
            st.lists(same_key, max_size=4).map(wrap("{", "}")),
        )

    value = st.recursive(st.one_of(string, number, literal), containers, max_leaves=30)

    def nest(n: int, inner: str, arrays: bool) -> str:
        return "[" * n + inner + "]" * n if arrays else '{"k":' * n + inner + "}" * n

    deep = st.builds(nest, st.integers(120, 135), value, st.booleans())

    def damaged(body: str, cut: int | None, junk: str) -> str:
        return (body if cut is None else body[:cut]) + junk

    text = st.builds(
        damaged,
        concat(ws, st.one_of(value, deep), ws),
        st.one_of(st.none(), st.none(), st.none(), st.integers(0, 40)),
        one("", "", "", "", ",", "]", "}", " x", "\x00"),
    )
    domain = st.one_of(
        one("granivan.vector-a/1", "granivan.proposal.leg/12"),
        concat(
            st.just("granivan."),
            st.text("abcz09-.A_", min_size=0, max_size=8),
            st.just("/"),
            one("1", "0", "01", "2", "", "1\n", "9" * 20),
        ),
        one("granivan.ledger-record/1", "granivan.ledger-record/7", ""),
    )
    decimal = concat(
        one("", "-", "+", "\u2212"),
        one("", "0", "00", "01", "1", "10", "9" * 30, "\u0661"),
        one("", ".", ".0", ".00", ".5", ".050", ".0001"),
        one("", "", "", "e3", "E-1"),
        one("", "", "", " ", "\n", "\x00"),
    )

    out: list[dict[str, str]] = []

    @hypothesis_seed(seed)
    @settings(
        max_examples=count,
        database=None,
        deadline=None,
        phases=[Phase.generate],
        suppress_health_check=[
            HealthCheck.too_slow,
            HealthCheck.data_too_large,
            HealthCheck.filter_too_much,
            HealthCheck.large_base_example,
        ],
    )
    @given(text, domain, decimal)
    def collect(t: str, d: str, x: str) -> None:
        out.append({"text": t, "domain": d, "decimal": x})

    collect()
    return out


def main() -> None:
    command = cast("dict[str, object]", json.loads(sys.stdin.read()))
    op = command.get("op")
    if op == "evaluate":
        cases = cast("list[dict[str, str]]", command["cases"])
        reply: dict[str, object] = {"results": _evaluate_cases(cases)}
    elif op == "corpus":
        seed = cast(int, command["seed"])
        count = cast(int, command["count"])
        cases = hypothesis_corpus(seed, count)
        reply = {"cases": cases, "results": _evaluate_cases(cases)}
    else:
        sys.stderr.write(f"unknown op {op!r}\n")
        raise SystemExit(64)
    sys.stdout.write(json.dumps(reply))
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
