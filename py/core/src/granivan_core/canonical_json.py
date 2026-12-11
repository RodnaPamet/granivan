"""Canonical JSON (RFC 8785) for every hashed object (architecture section 4.1, G1).

The Python twin of packages/core/src/canonical-json.ts and json-parse.ts. Both produce
the same bytes for the same value, and refuse the same inputs with the same code; the
golden vectors in evals/canonical/vectors.json hold them to it.

Accepted values: None, bool, int with |n| < 2**53, str, list and dict with str keys,
by exact type. Everything else is refused with CANONICAL_VALUE_REFUSED: float,
Decimal, datetime, tuple, set, bytes, and any subclass (an IntEnum is not an int here).
bool is checked before int, so True is written ``true`` and never ``1``. A string
holding a surrogate code point is refused: UTF-8 cannot encode it, and replacing it
would let two strings hash alike. Containers nest at most MAX_DEPTH deep, which also
refuses a cycle. Keys are sorted by UTF-16 code units, RFC 8785's order.
"""

from __future__ import annotations

from typing import Final, NoReturn, cast

CANONICAL_VALUE_REFUSED: Final = "CANONICAL_VALUE_REFUSED"
CANONICAL_TEXT_INVALID: Final = "CANONICAL_TEXT_INVALID"

MAX_DEPTH: Final = 128
MAX_CANONICAL_INTEGER: Final = 2**53 - 1

_ESCAPES: Final = {
    '"': '\\"',
    "\\": "\\\\",
    "\b": "\\b",
    "\f": "\\f",
    "\n": "\\n",
    "\r": "\\r",
    "\t": "\\t",
}


class CanonicalJsonError(ValueError):
    """A value or text that has no canonical form. ``code`` names the refusal."""

    def __init__(self, code: str, path: str, reason: str) -> None:
        where = path if path else "(root)"
        super().__init__(f"{code} at {where}: {reason}")
        self.code = code
        self.path = path


def utf16_key(key: str) -> bytes:
    """Sort key for RFC 8785 order: UTF-16 code units, compared as big-endian bytes."""
    return key.encode("utf-16-be")


def _refuse(path: str, reason: str) -> NoReturn:
    raise CanonicalJsonError(CANONICAL_VALUE_REFUSED, path, reason)


def _quote(s: str, path: str) -> str:
    out = ['"']
    for ch in s:
        code = ord(ch)
        if 0xD800 <= code <= 0xDFFF:
            _refuse(path, "string holds a lone surrogate")
        escaped = _ESCAPES.get(ch)
        if escaped is not None:
            out.append(escaped)
        elif code < 0x20:
            out.append(f"\\u{code:04x}")
        else:
            out.append(ch)
    out.append('"')
    return "".join(out)


def _write(value: object, path: str, depth: int) -> str:
    if value is None:
        return "null"
    kind = type(value)
    # bool before int: bool is a subclass of int, and True must be written true, never 1.
    if kind is bool:
        return "true" if value else "false"
    if kind is int:
        n = cast(int, value)
        if abs(n) > MAX_CANONICAL_INTEGER:
            _refuse(path, "integer magnitude must be below 2**53")
        return str(n)
    if kind is str:
        return _quote(cast(str, value), path)
    if kind is list or kind is dict:
        if depth >= MAX_DEPTH:
            _refuse(path, f"nesting deeper than {MAX_DEPTH} (or a cycle)")
        if kind is list:
            items = cast("list[object]", value)
            parts = [_write(v, f"{path}/{i}", depth + 1) for i, v in enumerate(items)]
            return "[" + ",".join(parts) + "]"
        mapping = cast("dict[object, object]", value)
        keys: list[str] = []
        for key in mapping:
            if type(key) is not str:
                _refuse(path, f"object key {key!r} is not a str")
            if any(0xD800 <= ord(c) <= 0xDFFF for c in key):
                _refuse(f"{path}/{key!r}", "key holds a lone surrogate")
            keys.append(key)
        keys.sort(key=utf16_key)
        members = [
            f"{_quote(k, f'{path}/{k}')}:{_write(mapping[k], f'{path}/{k}', depth + 1)}"
            for k in keys
        ]
        return "{" + ",".join(members) + "}"
    if isinstance(value, float):
        _refuse(path, "float; write a decimal string or an int")
    _refuse(path, f"{kind.__name__} has no canonical JSON form")


def canonical_json_text(value: object) -> str:
    """The canonical JSON text of a value. Raises CanonicalJsonError for anything refused."""
    return _write(value, "", 0)


def canonical_json(value: object) -> bytes:
    """The canonical JSON bytes (UTF-8) of a value. Raises CanonicalJsonError if refused."""
    return canonical_json_text(value).encode("utf-8")


# The digits of 2**53 - 1 (16).
_MAX_CANONICAL_INTEGER_DIGITS: Final = len(str(MAX_CANONICAL_INTEGER))
_WHITESPACE: Final = frozenset(" \t\n\r")
_SIMPLE_ESCAPES: Final = {
    '"': '"',
    "\\": "\\",
    "/": "/",
    "b": "\b",
    "f": "\f",
    "n": "\n",
    "r": "\r",
    "t": "\t",
}
_HEX: Final = frozenset("0123456789abcdefABCDEF")
_DIGITS: Final = frozenset("0123456789")


class _Reader:
    """A mirror of the TypeScript Reader in packages/core/src/json-parse.ts, check for check.

    It is hand-written rather than json.loads with hooks so that both languages meet the
    refusals in the same order: a text that is broken in two ways is refused with the
    same code in both.
    """

    def __init__(self, text: str) -> None:
        self.text = text
        self.i = 0

    def invalid(self, reason: str) -> NoReturn:
        raise CanonicalJsonError(CANONICAL_TEXT_INVALID, f"@{self.i}", reason)

    def refused(self, reason: str) -> NoReturn:
        raise CanonicalJsonError(CANONICAL_VALUE_REFUSED, f"@{self.i}", reason)

    def peek(self) -> str | None:
        return self.text[self.i] if self.i < len(self.text) else None

    def skip_whitespace(self) -> None:
        while self.i < len(self.text) and self.text[self.i] in _WHITESPACE:
            self.i += 1

    def document(self) -> object:
        self.skip_whitespace()
        value = self.value(0)
        self.skip_whitespace()
        if self.i != len(self.text):
            self.invalid("trailing data after the JSON value")
        return value

    def value(self, depth: int) -> object:
        c = self.peek()
        if c == "{":
            return self.object(depth)
        if c == "[":
            return self.array(depth)
        if c == '"':
            return self.string()
        if c == "t":
            return self.literal("true", True)
        if c == "f":
            return self.literal("false", False)
        if c == "n":
            return self.literal("null", None)
        if c == "-" or (c is not None and c in _DIGITS):
            return self.number()
        self.invalid("unexpected end of text" if c is None else f"unexpected character {c!r}")

    def literal(self, word: str, value: object) -> object:
        if not self.text.startswith(word, self.i):
            self.invalid(f"expected {word}")
        self.i += len(word)
        return value

    def _digits(self, at: int) -> int:
        while at < len(self.text) and self.text[at] in _DIGITS:
            at += 1
        return at

    def number(self) -> int:
        start = self.i
        at = start + 1 if self.text[start] == "-" else start
        if at >= len(self.text) or self.text[at] not in _DIGITS:
            self.invalid("malformed number")
        at = at + 1 if self.text[at] == "0" else self._digits(at)
        int_end = at
        fraction = exponent = False
        if at + 1 < len(self.text) and self.text[at] == "." and self.text[at + 1] in _DIGITS:
            fraction = True
            at = self._digits(at + 1)
        if at < len(self.text) and self.text[at] in "eE":
            sign = at + 2 if at + 1 < len(self.text) and self.text[at + 1] in "+-" else at + 1
            if sign < len(self.text) and self.text[sign] in _DIGITS:
                exponent = True
                at = self._digits(sign)
        lexeme = self.text[start:at]
        if fraction or exponent:
            self.refused(f"number {lexeme} has a fraction or exponent; write a decimal string")
        lexeme = self.text[start:int_end]
        if lexeme == "-0":
            self.refused("-0")
        # Bound the digits before int() (Step 0H-review): int() refuses more than 4,300
        # digits with an untyped ValueError, and more digits than 2**53 - 1 has is out of
        # range anyway (no leading zero is possible here). TypeScript checks the same first.
        if len(lexeme) - (1 if lexeme.startswith("-") else 0) > _MAX_CANONICAL_INTEGER_DIGITS:
            self.refused("integer magnitude must be below 2**53")
        n = int(lexeme)
        if abs(n) > MAX_CANONICAL_INTEGER:
            self.refused("integer magnitude must be below 2**53")
        self.i = int_end
        return n

    def string(self) -> str:
        self.i += 1  # opening quote
        out: list[str] = []
        while True:
            if self.i >= len(self.text):
                self.invalid("unterminated string")
            ch = self.text[self.i]
            if ch == '"':
                self.i += 1
                break
            if ord(ch) < 0x20:
                self.invalid("unescaped control character in string")
            if ch != "\\":
                out.append(ch)
                self.i += 1
                continue
            e = self.text[self.i + 1] if self.i + 1 < len(self.text) else None
            self.i += 2
            simple = _SIMPLE_ESCAPES.get(e) if e is not None else None
            if simple is not None:
                out.append(simple)
            elif e == "u":
                hex4 = self.text[self.i : self.i + 4]
                if len(hex4) != 4 or any(h not in _HEX for h in hex4):
                    self.invalid("malformed \\u escape")
                out.append(chr(int(hex4, 16)))
                self.i += 4
            else:
                self.invalid("invalid escape")
        # A UTF-16 pair written as two escapes is one character, as in TypeScript.
        joined = (
            "".join(out).encode("utf-16-le", "surrogatepass").decode("utf-16-le", "surrogatepass")
        )
        if any(0xD800 <= ord(c) <= 0xDFFF for c in joined):
            self.refused("string holds a lone surrogate")
        return joined

    def array(self, depth: int) -> list[object]:
        if depth >= MAX_DEPTH:
            self.refused(f"nesting deeper than {MAX_DEPTH}")
        self.i += 1
        out: list[object] = []
        self.skip_whitespace()
        if self.peek() == "]":
            self.i += 1
            return out
        while True:
            self.skip_whitespace()
            out.append(self.value(depth + 1))
            self.skip_whitespace()
            c = self.peek()
            self.i += 1
            if c == "]":
                return out
            if c != ",":
                self.invalid("expected , or ]")

    def object(self, depth: int) -> dict[str, object]:
        if depth >= MAX_DEPTH:
            self.refused(f"nesting deeper than {MAX_DEPTH}")
        self.i += 1
        out: dict[str, object] = {}
        self.skip_whitespace()
        if self.peek() == "}":
            self.i += 1
            return out
        while True:
            self.skip_whitespace()
            if self.peek() != '"':
                self.invalid("expected a string key")
            key = self.string()
            if key in out:
                self.invalid(f"duplicate key {key!r}")
            self.skip_whitespace()
            if self.peek() != ":":
                self.invalid("expected :")
            self.i += 1
            self.skip_whitespace()
            out[key] = self.value(depth + 1)
            self.skip_whitespace()
            c = self.peek()
            self.i += 1
            if c == "}":
                return out
            if c != ",":
                self.invalid("expected , or }")


def parse_json(text: str) -> object:
    """Read JSON text into a canonical value, refusing what parseJson refuses, with its code."""
    value = _Reader(text).document()
    canonical_json_text(value)  # the same refusals as the writer, so the two cannot disagree
    return value
