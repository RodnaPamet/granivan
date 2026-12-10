"""The no-float rule on the Python money path (G1), read from source with ``ast``.

ruff's TID251 cannot see the builtin ``float`` (a call to a builtin is not an import), so
this walks every git-listed ``.py`` file under ``py/core/src`` and ``py/broker_*/src`` and
refuses a call to ``float``, any ``.from_float(...)``, and ``Decimal(<float literal>)``.
``isinstance(x, float)`` and ``type(x) is float`` are allowed: they only test a type
(canonical_json.py refuses floats that way). Tests are out of scope.
"""

from __future__ import annotations

import ast
import re

SCOPE = re.compile(r"^py/(core|broker_[a-z0-9_]+)/src/.+\.py$")


def in_scope(rel: str) -> bool:
    return SCOPE.match(rel) is not None


def float_problems(rel: str, source: str) -> list[str]:
    """One message per float use in a file, as ``path:line: what``."""
    problems: list[str] = []
    for node in ast.walk(ast.parse(source, filename=rel)):
        if not isinstance(node, ast.Call):
            continue
        f = node.func
        if isinstance(f, ast.Name) and f.id == "float":
            problems.append(f"{rel}:{node.lineno}: float() on the money path")
        elif isinstance(f, ast.Attribute) and f.attr == "from_float":
            problems.append(f"{rel}:{node.lineno}: .from_float() on the money path")
        elif (
            (isinstance(f, ast.Name) and f.id == "Decimal")
            or (isinstance(f, ast.Attribute) and f.attr == "Decimal")
        ) and any(isinstance(a, ast.Constant) and isinstance(a.value, float) for a in node.args):
            problems.append(f"{rel}:{node.lineno}: Decimal() of a float literal")
    return problems
