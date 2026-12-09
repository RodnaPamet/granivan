"""secret_patterns: the Python reading of .secret-patterns.

The TypeScript matcher (scripts/ci/lib/secret-scan.ts) is what the pre-commit hook and
the CI guard run. Step 0f's logger and egress scanner match by rule id in Python too, so
this module reads the same file the same way: a line is `id | regex | flags`, the id
runs to the first `|` and the flags follow the last one; matching is per line (split on
\r\n, \r and \n), a line that ends in "=", ":", "=>" or "(" is also read joined with
the next one, and a line that ends with an allowlist comment is skipped.

Every regex is compiled with re.ASCII added. Without it Python's IGNORECASE folds a
Kelvin sign to k and a long s to s, which JavaScript (no u flag) does not, so the two
readers would disagree; evals/secret-patterns/vectors.json holds a vector for each.
A warning raised while compiling (a FutureWarning about a possible set operation) is
treated as a refusal.
"""

from __future__ import annotations

import re
import warnings
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
PATTERNS_FILE = REPO_ROOT / ".secret-patterns"
VECTORS_FILE = REPO_ROOT / "evals" / "secret-patterns" / "vectors.json"
ALLOWLIST_MARKER = "pragma: allowlist secret"
# The marker counts only as a comment that ends its line, as in scripts/ci/lib/secret-scan.ts.
_ALLOWLIST_COMMENT = re.compile(
    r"(?:#|//|/\*|--|<!--|;)[ \t]*pragma: allowlist secret[ \t]*(?:\*/|-->)?[ \t]*\Z"
)
_CONTINUES = re.compile(r"(?:[=:(]|=>)[ \t]*\Z")
_LINE_BREAK = re.compile(r"\r\n|\r|\n")

_ID = re.compile(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", re.ASCII)
_FLAG_BITS = {"i": re.IGNORECASE, "m": re.MULTILINE, "s": re.DOTALL}


class PatternFileError(ValueError):
    """The pattern file has a line this reader refuses."""


@dataclass(frozen=True)
class SecretPattern:
    id: str
    source: str
    flags: str
    regex: re.Pattern[str]


def compile_pattern(source: str, flags: str, *, ascii_only: bool = True) -> re.Pattern[str]:
    """Compiles one regex as the shared reading does: re.ASCII plus the line's flags.

    ascii_only=False exists so a test can show what re.ASCII prevents.
    """
    bits = re.ASCII if ascii_only else re.NOFLAG
    for flag in flags:
        bits |= _FLAG_BITS[flag]
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        return re.compile(source, bits)


def _flag_problems(flags: str) -> list[str]:
    problems: list[str] = []
    for i, flag in enumerate(flags):
        if flag not in _FLAG_BITS:
            problems.append(f'the flag "{flag}" is not one of i, m, s')
        elif flags.index(flag) != i:
            problems.append(f'the flag "{flag}" is repeated')
    return problems


def load_secret_patterns(text: str) -> list[SecretPattern]:
    """Parses the pattern file; raises PatternFileError listing every refused line."""
    patterns: list[SecretPattern] = []
    problems: list[str] = []
    seen: set[str] = set()
    for index, raw in enumerate(text.split("\n")):
        line = raw.strip()
        if line == "" or line.startswith("#"):
            continue
        where = f".secret-patterns:{index + 1}"
        first = line.find("|")
        last = line.rfind("|")
        if first < 0 or last == first:
            problems.append(f'{where}: expected "id | regex | flags"')
            continue
        rule_id = line[:first].strip()
        source = line[first + 1 : last].strip()
        flags = line[last + 1 :].strip()
        line_problems: list[str] = []
        if _ID.fullmatch(rule_id) is None:
            line_problems.append(f'the id "{rule_id}" is not lower-case words joined by "-"')
        elif rule_id in seen:
            line_problems.append(f'the id "{rule_id}" is used twice')
        if source == "":
            line_problems.append("the regex is empty")
        line_problems.extend(_flag_problems(flags))
        seen.add(rule_id)
        if line_problems:
            problems.extend(f"{where} ({rule_id}): {p}" for p in line_problems)
            continue
        try:
            regex = compile_pattern(source, flags)
        except (re.error, Warning) as err:
            problems.append(f"{where} ({rule_id}): Python refuses the regex: {err}")
            continue
        patterns.append(SecretPattern(rule_id, source, flags, regex))
    if problems:
        raise PatternFileError(".secret-patterns is not valid:\n" + "\n".join(problems))
    if not patterns:
        raise PatternFileError(".secret-patterns holds no pattern")
    return patterns


def is_allowlisted(line: str) -> bool:
    """True when the line ends with an allowlist comment; a marker anywhere else does not count."""
    return _ALLOWLIST_COMMENT.search(line) is not None


def split_lines(text: str) -> list[str]:
    """The lines of text, split on \\r\\n, \\r and \\n (str.splitlines splits on more)."""
    return _LINE_BREAK.split(text)


def scan_text(text: str, patterns: list[SecretPattern]) -> list[tuple[int, str]]:
    """Every (line number, rule id) hit in text. Never returns the matched text.

    A line is read alone, and, when it ends in "=", ":", "=>" or "(", joined with the
    next line; a rule that fires only on the joined text is reported on the next line.
    """
    lines = split_lines(text)

    def fired(line: str) -> set[str]:
        return {p.id for p in patterns if p.regex.search(line) is not None}

    alone = [set[str]() if is_allowlisted(line) else fired(line) for line in lines]
    hits: list[tuple[int, str]] = []
    for index, line in enumerate(lines):
        own = alone[index]
        hits.extend((index + 1, p.id) for p in patterns if p.id in own)
        if index + 1 >= len(lines):
            continue
        following = lines[index + 1]
        if _CONTINUES.search(line) is None or is_allowlisted(line) or is_allowlisted(following):
            continue
        joined = fired(f"{line.rstrip()} {following.lstrip()}")
        next_own = alone[index + 1]
        hits.extend(
            (index + 2, p.id)
            for p in patterns
            if p.id in joined and p.id not in own and p.id not in next_own
        )
    return sorted(hits, key=lambda hit: hit[0])
