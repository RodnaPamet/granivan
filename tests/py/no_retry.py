"""The no-retry rule on the Python broker path (G7), read from source with ``ast``.

The TypeScript rule ``local/no-retrying-http`` does not reach Python. This walks every
git-listed ``.py`` file of the broker services (``py/broker_*/src``, ``py/broker_*/probes``)
and of the shared broker client (``py/core/src/granivan_core/mcp``), and refuses:

- an import of a retrying library (tenacity, backoff, retrying, stamina, aiohttp_retry,
  httpx_retries, urllib3's ``Retry``, requests' ``HTTPAdapter`` and ``Retry``, google's
  ``api_core.retry``, ib_async's ``Watchdog``, which reconnects on its own);
- a decorator whose name holds ``retr`` (``@retry``, ``@tenacity.retry(...)``,
  ``@with_retries``; ``@backoff.on_exception`` is caught by its import);
- a keyword argument whose name holds ``retr`` (``max_retries=3``, ``retry_attempts=2``,
  ``retries=...``) or an assignment to a name or attribute that holds ``retr``, unless the
  value is a literal that turns retrying off: ``0``, ``False``, ``None`` or an empty
  list, tuple or dict. alpaca-read's ``rest.py`` sets its library's loop to 0 that way.

Tests are out of scope: they plant retrying code to prove this rule, and the cassette
tests prove at run time that no request is sent twice.
"""

from __future__ import annotations

import ast
import re

SCOPE = re.compile(
    r"^py/broker_[a-z0-9_]+/(src|probes)/.+\.py$|^py/core/src/granivan_core/mcp/.+\.py$"
)

BANNED_MODULES = (
    "tenacity",
    "backoff",
    "retrying",
    "stamina",
    "aiohttp_retry",
    "httpx_retries",
    "urllib3.util.retry",
    "google.api_core.retry",
)
# (module, name): a name imported from a module that is otherwise allowed.
BANNED_NAMES = (
    ("urllib3", "Retry"),
    ("urllib3.util", "Retry"),
    ("requests.adapters", "HTTPAdapter"),
    ("requests.adapters", "Retry"),
    ("ib_async", "Watchdog"),
    ("ib_async.ibcontroller", "Watchdog"),
)
RETRY_WORD = re.compile(r"retr", re.IGNORECASE)


def in_scope(rel: str) -> bool:
    return SCOPE.match(rel) is not None


def _banned_module(name: str) -> bool:
    return any(name == m or name.startswith(m + ".") for m in BANNED_MODULES)


def _turns_off(value: ast.expr) -> bool:
    if isinstance(value, ast.Constant):
        return value.value in (0, False, None) and not isinstance(value.value, float)
    if isinstance(value, ast.List | ast.Tuple | ast.Set):
        return not value.elts
    if isinstance(value, ast.Dict):
        return not value.keys
    return False


def _dotted(node: ast.expr) -> str:
    if isinstance(node, ast.Call):
        return _dotted(node.func)
    if isinstance(node, ast.Attribute):
        return f"{_dotted(node.value)}.{node.attr}"
    if isinstance(node, ast.Name):
        return node.id
    return ""


def _target_names(target: ast.expr) -> list[str]:
    if isinstance(target, ast.Name):
        return [target.id]
    if isinstance(target, ast.Attribute):
        return [target.attr]
    if isinstance(target, ast.Tuple | ast.List):
        return [n for e in target.elts for n in _target_names(e)]
    return []


def retry_problems(rel: str, source: str) -> list[str]:
    """One message per retry found in a file, as ``path:line: what``."""
    problems: list[str] = []

    def add(node: ast.AST, what: str) -> None:
        problems.append(f"{rel}:{getattr(node, 'lineno', 0)}: {what}")

    for node in ast.walk(ast.parse(source, filename=rel)):
        if isinstance(node, ast.Import):
            for a in node.names:
                if _banned_module(a.name):
                    add(node, f"imports {a.name}, a retrying library")
        elif isinstance(node, ast.ImportFrom) and node.module is not None:
            if _banned_module(node.module):
                add(node, f"imports from {node.module}, a retrying library")
                continue
            for a in node.names:
                if (node.module, a.name) in BANNED_NAMES or _banned_module(
                    f"{node.module}.{a.name}"
                ):
                    add(node, f"imports {a.name} from {node.module}, which retries")
        elif isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
            for d in node.decorator_list:
                name = _dotted(d)
                if RETRY_WORD.search(name):
                    add(d, f"a retry decorator @{name}")
        elif isinstance(node, ast.Call):
            for k in node.keywords:
                if k.arg is not None and RETRY_WORD.search(k.arg) and not _turns_off(k.value):
                    add(k.value, f"{k.arg}= turns a retry on")
            name = _dotted(node.func)
            if name.rsplit(".", 1)[-1] in ("Retry", "HTTPAdapter", "Watchdog"):
                add(node, f"{name}() builds a retrying client")
        elif isinstance(node, ast.Assign | ast.AnnAssign | ast.AugAssign):
            if node.value is None:  # an annotation alone sets nothing
                continue
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            turned_off = not isinstance(node, ast.AugAssign) and _turns_off(node.value)
            for n in (n for t in targets for n in _target_names(t)):
                if RETRY_WORD.search(n) and not turned_off:
                    add(node, f"{n} is set to a value that may retry")
    return problems
