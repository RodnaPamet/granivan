"""G31, OD-90: the Python live brake ``LIVE_BINDING_ENABLED`` is defined once, in
py/core/src/granivan_core/live_binding.py, as the literal False, and no other Python file
git lists assigns, rebinds, aliases or writes it. The twin of
tests/guards/live-binding-enabled-single-definition.test.ts; Step 7d removes both.
"""

from __future__ import annotations

import ast

import pytest
from repo_files import read_repo_file, repo_files

NAME = "LIVE_BINDING_ENABLED"
DEFINING_FILE = "py/core/src/granivan_core/live_binding.py"
TS_DEFINING_FILE = "packages/core/src/live-binding.ts"


def _defining_file_problems(text: str) -> list[str]:
    tree = ast.parse(text)
    body = [
        s for s in tree.body if not (isinstance(s, ast.Expr) and isinstance(s.value, ast.Constant))
    ]
    imports = [s for s in body if isinstance(s, ast.ImportFrom) and s.module == "typing"]
    rest = [s for s in body if s not in imports]
    ok = (
        len(rest) == 1
        and isinstance(rest[0], ast.AnnAssign)
        and isinstance(rest[0].target, ast.Name)
        and rest[0].target.id == NAME
        and ast.unparse(rest[0].annotation) == "Final[bool]"
        and isinstance(rest[0].value, ast.Constant)
        and rest[0].value.value is False
    )
    return [] if ok else [f"{DEFINING_FILE}: {NAME} is not its one statement, Final[bool] = False"]


def live_binding_problems(path: str, text: str) -> list[str]:
    if path == DEFINING_FILE:
        return _defining_file_problems(text)
    out: list[str] = []
    for node in ast.walk(ast.parse(text, filename=path)):
        line = getattr(node, "lineno", 0)
        targets: list[ast.expr] = []
        if isinstance(node, ast.Assign):
            targets = node.targets
        elif isinstance(node, ast.AnnAssign | ast.AugAssign | ast.NamedExpr):
            targets = [node.target]
        elif isinstance(node, ast.For | ast.AsyncFor):
            targets = [node.target]
        elif isinstance(node, ast.Delete):
            targets = node.targets
        for t in targets:
            for sub in ast.walk(t):
                if (isinstance(sub, ast.Name) and sub.id == NAME) or (
                    isinstance(sub, ast.Attribute) and sub.attr == NAME
                ):
                    out.append(f"{path}:{line}: assigns {NAME}")
        if isinstance(node, ast.ImportFrom | ast.Import):
            for a in node.names:
                if a.name == NAME and a.asname not in (None, NAME):
                    out.append(f"{path}:{line}: aliases {NAME}")
        if isinstance(node, ast.arg) and node.arg == NAME:
            out.append(f"{path}:{line}: declares {NAME}")
        if (
            isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef)
            and node.name == NAME
        ):
            out.append(f"{path}:{line}: declares {NAME}")
        if isinstance(node, ast.Global | ast.Nonlocal) and NAME in node.names:
            out.append(f"{path}:{line}: declares {NAME}")
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id in ("setattr", "delattr")
            and len(node.args) >= 2
            and isinstance(node.args[1], ast.Constant)
            and node.args[1].value == NAME
        ):
            out.append(f"{path}:{line}: writes {NAME}")
    return out


def test_the_repository() -> None:
    files = [f for f in repo_files() if f.endswith(".py")]
    assert DEFINING_FILE in files and len(files) > 100
    assert [p for f in files for p in live_binding_problems(f, read_repo_file(f))] == []


def test_both_languages_hold_the_brake() -> None:
    from granivan_core.live_binding import LIVE_BINDING_ENABLED

    assert LIVE_BINDING_ENABLED is False
    ts = read_repo_file(TS_DEFINING_FILE)
    assert f"export const {NAME}: boolean = false;" in ts


def test_reads_and_plain_imports_pass() -> None:
    text = (
        "from granivan_core.live_binding import LIVE_BINDING_ENABLED\n"
        "import granivan_core.live_binding as lb\n"
        "def f(enabled: bool = LIVE_BINDING_ENABLED) -> bool:\n"
        "    return enabled or lb.LIVE_BINDING_ENABLED\n"
    )
    assert live_binding_problems("py/broker_alpaca/src/x.py", text) == []


@pytest.mark.parametrize(
    ("text", "what"),
    [
        ("LIVE_BINDING_ENABLED = True\n", "assigns"),
        ("lb.LIVE_BINDING_ENABLED = True\n", "assigns"),
        ("LIVE_BINDING_ENABLED |= True\n", "assigns"),
        ("x: bool = (LIVE_BINDING_ENABLED := True)\n", "assigns"),
        ("from granivan_core.live_binding import LIVE_BINDING_ENABLED as on\n", "aliases"),
        ("def f(LIVE_BINDING_ENABLED=True):\n    pass\n", "declares"),
        ("setattr(lb, 'LIVE_BINDING_ENABLED', True)\n", "writes"),
        ("def g():\n    global LIVE_BINDING_ENABLED\n", "declares"),
        ("del lb.LIVE_BINDING_ENABLED\n", "assigns"),
    ],
)
def test_a_planted_write_is_reported(text: str, what: str) -> None:
    problems = live_binding_problems("py/broker_alpaca/src/x.py", text)
    assert len(problems) == 1 and f"{what} {NAME}" in problems[0]


@pytest.mark.parametrize(
    "text",
    [
        "from typing import Final\nLIVE_BINDING_ENABLED: Final[bool] = True\n",
        "from typing import Final\nLIVE_BINDING_ENABLED: Final[bool] = not True\n",
        "LIVE_BINDING_ENABLED: bool = False\n",
        "from typing import Final\nLIVE_BINDING_ENABLED: Final[bool] = False\nOTHER = 1\n",
    ],
)
def test_the_defining_file_out_of_shape_is_reported(text: str) -> None:
    assert len(live_binding_problems(DEFINING_FILE, text)) == 1
