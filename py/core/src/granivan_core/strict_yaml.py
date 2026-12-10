"""The configuration subset of YAML (Step 0e, spec 2.4.2); twin of packages/runtime
src/config/strict-yaml.ts, with the same decisions and the same line numbers.

Neither side trusts its library's defaults: PyYAML's safe_load keeps the last of two
duplicate keys and puts the line's text (a value) in its error messages. So this module
walks the event stream of ``yaml.parse`` (never ``safe_load``) and accepts only:

- printable ASCII and LF (a BOM, CR or TAB refuses), checked before PyYAML sees the text;
- one document, no directive, no ``---`` or ``...``;
- block mappings at most 3 deep; keys ``^[a-z][a-z0-9_]*$`` at their line's first
  non-space column, each once;
- values: a double-quoted string without a backslash, a plain decimal integer
  ``^(0|[1-9][0-9]{0,14})$``, plain ``true`` or ``false``.

No tag, anchor, alias, flow collection, sequence, single-quoted or block scalar. A
refusal names the file and the line only; the library's message is discarded, and the
refusal is raised outside the ``except`` block so the library error is not its context.

``SafeLoader`` reports a plain scalar's style as ``None`` and ``CSafeLoader`` as ``''``;
both are read as plain, so the loader cannot change a decision.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from typing import Final, NoReturn

import yaml

from granivan_core.errors import ConfigRefusalError

type YamlValue = str | int | bool | YamlMap
type YamlMap = dict[str, YamlValue]

KEY_RE: Final = re.compile(r"[a-z][a-z0-9_]*")
INT_RE: Final = re.compile(r"0|[1-9][0-9]{0,14}")
MAX_DEPTH: Final = 3

_PLAIN_STYLES: Final[tuple[str | None, ...]] = (None, "")


def _refuse(file: str, line: int) -> NoReturn:
    raise ConfigRefusalError(
        "CONFIG_REFUSED",
        f"{file}: line {line}: not in the configuration subset",
        file=file,
        line=line,
    )


def _line_of(event: yaml.Event, fallback: int) -> int:
    mark = event.start_mark
    return fallback if mark is None else mark.line + 1


def _events(
    src: str, loader: type[yaml.SafeLoader] | type[yaml.CSafeLoader]
) -> list[yaml.Event] | int:
    """The whole event stream, or the 1-based line of the library's first error."""
    try:
        return list(yaml.parse(src, Loader=loader))
    except yaml.MarkedYAMLError as err:
        mark = err.problem_mark if err.problem_mark is not None else err.context_mark
        return 1 if mark is None else mark.line + 1
    except yaml.YAMLError:
        return 1


def parse_strict_yaml(
    src: str,
    file: str,
    *,
    loader: type[yaml.SafeLoader] | type[yaml.CSafeLoader] = yaml.SafeLoader,
) -> YamlMap:
    """Parse ``src`` in the configuration subset, or raise ``ConfigRefusalError`` naming a line."""
    # Bytes first, before the library sees the text.
    line = 1
    for ch in src:
        if ch == "\n":
            line += 1
            continue
        if not 0x20 <= ord(ch) <= 0x7E:
            _refuse(file, line)

    events = _events(src, loader)
    if isinstance(events, int):
        _refuse(file, events)
    lines = src.split("\n")

    def first_non_space(line0: int) -> int:
        text = lines[line0] if line0 < len(lines) else ""
        return len(text) - len(text.lstrip(" "))

    it: Iterator[yaml.Event] = iter(events)
    if not isinstance(next(it, None), yaml.StreamStartEvent):
        _refuse(file, 1)
    start = next(it, None)
    if not isinstance(start, yaml.DocumentStartEvent):
        # No document at all (an empty file).
        _refuse(file, 1)
    if start.explicit or start.version is not None or start.tags is not None:
        _refuse(file, 1)

    def walk(first: yaml.Event | None, depth: int, at: int) -> YamlMap:
        if (
            not isinstance(first, yaml.MappingStartEvent)
            or first.flow_style is True
            or first.tag is not None
            or first.anchor is not None
        ):
            _refuse(file, at)
        if depth > MAX_DEPTH:
            _refuse(file, _line_of(first, at))
        out: YamlMap = {}
        while True:
            k = next(it, None)
            if isinstance(k, yaml.MappingEndEvent):
                return out
            if (
                not isinstance(k, yaml.ScalarEvent)
                or k.style not in _PLAIN_STYLES
                or k.tag is not None
                or k.anchor is not None
            ):
                _refuse(file, at)
            k_mark = k.start_mark
            k_line = _line_of(k, at)
            key = k.value
            if KEY_RE.fullmatch(key) is None or (
                k_mark is not None and k_mark.column != first_non_space(k_mark.line)
            ):
                _refuse(file, k_line)
            if key in out:
                _refuse(file, k_line)
            v = next(it, None)
            if isinstance(v, yaml.MappingStartEvent):
                out[key] = walk(v, depth + 1, k_line)
                continue
            if not isinstance(v, yaml.ScalarEvent) or v.tag is not None or v.anchor is not None:
                _refuse(file, k_line)
            plain = v.style in _PLAIN_STYLES
            if plain and v.value == "":
                # An empty value (``a:``): the library has no value node to place.
                _refuse(file, k_line)
            v_line = _line_of(v, k_line)
            if v.style == '"':
                s, e = v.start_mark, v.end_mark
                raw = src[s.index : e.index] if s is not None and e is not None else "\\"
                if "\\" in raw:
                    _refuse(file, v_line)
                out[key] = v.value
            elif plain:
                if INT_RE.fullmatch(v.value) is not None:
                    out[key] = int(v.value)
                elif v.value in ("true", "false"):
                    out[key] = v.value == "true"
                else:
                    _refuse(file, v_line)
            else:
                _refuse(file, v_line)

    result = walk(next(it, None), 1, 1)
    end = next(it, None)
    if not isinstance(end, yaml.DocumentEndEvent) or end.explicit:
        _refuse(file, 1)
    after = next(it, None)
    if not isinstance(after, yaml.StreamEndEvent):
        # A second document.
        _refuse(file, 1 if after is None else _line_of(after, 1))
    return result
