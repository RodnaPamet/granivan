"""alpaca-read reaches only market data and the account check (Step 1b item 7(c); §14, AL-32).

Whether Alpaca offers a key that reads market data and cannot trade is not yet measured
(probe (c)); the free account's key pair can place paper orders (AL-32). So the service's
own code is what keeps it from an order, position, account-history or activity endpoint,
whatever the probe finds. Three walls, each held here:

1. The endpoint table (granivan_broker_alpaca.endpoints): GET only, two hosts, and no path
   it allows reaches a forbidden endpoint.
2. The source git lists under py/broker_alpaca/src: no import of alpaca-py's trading,
   broker or streaming clients, no call of a writing HTTP method or of ``request``, and no
   string naming a forbidden endpoint.
3. Behaviour: the guarded session refuses each forbidden endpoint with nothing sent.

Each wall has a planted failure below.
"""

from __future__ import annotations

import ast
import re
from collections.abc import Iterable

import pytest
from repo_files import read_repo_file, repo_files

from granivan_broker_alpaca.endpoints import ALLOWED_HOSTS, ENDPOINTS, Endpoint
from granivan_broker_alpaca.http import EgressRefusedError
from granivan_broker_alpaca.testing import cassette_session
from granivan_core.clock import FixedClock
from granivan_core.instant import Instant

SCOPE = "py/broker_alpaca/src/"

# Alpaca's trading paths that alpaca-read must never reach (docs.alpaca.markets/us/reference),
# on either trading host, and the hosts it must never reach at all.
FORBIDDEN_PATHS = (
    "/v2/orders",
    "/v2/orders/abc",
    "/v2/orders:by_client_order_id",
    "/v2/positions",
    "/v2/positions/SPY",
    "/v2/account/activities",
    "/v2/account/activities/FILL",
    "/v2/account/portfolio/history",
    "/v2/account/configurations",
    "/v2/watchlists",
    "/v2/options/contracts",
    "/v2/options/exercise",
    "/mcp",
    "/v1/trading/accounts",
)
FORBIDDEN_HOSTS = ("api.alpaca.markets", "broker-api.alpaca.markets", "stream.data.alpaca.markets")
FORBIDDEN_IMPORTS = (
    "alpaca.trading",
    "alpaca.broker",
    "alpaca.data.live",
    "alpaca.data.historical",
)
WRITING_CALLS = frozenset({"post", "put", "patch", "delete", "request", "head", "options"})
_FORBIDDEN_TEXT = re.compile(
    r"/(orders|positions|activities|portfolio/history|watchlists|exercise)\b"
)


def endpoint_problems(endpoints: Iterable[Endpoint]) -> list[str]:
    out: list[str] = []
    for e in endpoints:
        if e.method != "GET":
            out.append(f"{e.name}: method {e.method}")
        if e.host not in ALLOWED_HOSTS or e.host in FORBIDDEN_HOSTS:
            out.append(f"{e.name}: host {e.host}")
        out.extend(f"{e.name}: reaches {p}" for p in FORBIDDEN_PATHS if e.path.fullmatch(p))
    return out


def source_problems(path: str, text: str) -> list[str]:
    out: list[str] = []
    tree = ast.parse(text, filename=path)
    for node in ast.walk(tree):
        line: int = getattr(node, "lineno", 0)
        names: list[str] = []
        if isinstance(node, ast.Import):
            names = [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom) and node.module is not None:
            names = [node.module, *(f"{node.module}.{a.name}" for a in node.names)]
        for n in names:
            if any(n == f or n.startswith(f + ".") for f in FORBIDDEN_IMPORTS):
                out.append(f"{path}:{line}: imports {n}")
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr in WRITING_CALLS
        ):
            out.append(f"{path}:{line}: calls .{node.func.attr}()")
        if (
            isinstance(node, ast.Constant)
            and isinstance(node.value, str)
            and _FORBIDDEN_TEXT.search(node.value) is not None
            and not _is_docstring(tree, node)
        ):
            out.append(f"{path}:{line}: names a forbidden endpoint")
    return out


def _is_docstring(tree: ast.Module, node: ast.Constant) -> bool:
    for owner in ast.walk(tree):
        if isinstance(owner, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef):
            body = owner.body
            if body and isinstance(body[0], ast.Expr) and body[0].value is node:
                return True
    return False


def _population() -> list[str]:
    return [f for f in repo_files() if f.startswith(SCOPE) and f.endswith(".py")]


# ---- the real repository -------------------------------------------------------------------


def test_the_endpoint_table_reaches_no_forbidden_endpoint() -> None:
    assert len(ENDPOINTS) == 5
    assert endpoint_problems(ENDPOINTS) == []


def test_the_service_source_imports_no_trading_client_and_calls_no_writing_method() -> None:
    files = _population()
    assert "py/broker_alpaca/src/granivan_broker_alpaca/service.py" in files
    assert [p for f in files for p in source_problems(f, read_repo_file(f))] == []


@pytest.mark.parametrize("host", ["paper-api.alpaca.markets", *FORBIDDEN_HOSTS])
@pytest.mark.parametrize("path", FORBIDDEN_PATHS)
def test_the_session_refuses_every_forbidden_endpoint_with_nothing_sent(
    host: str, path: str
) -> None:
    session, adapter = cassette_session(
        FixedClock(Instant.parse("2026-12-14T15:31:05.000000Z")), []
    )
    from requests import Request

    for method in ("GET", "POST", "DELETE"):
        with session.call(deadline_ms=1000, max_requests=5), pytest.raises(EgressRefusedError):
            session.send(Request(method, f"https://{host}{path}").prepare())
    assert adapter.seen == []


# ---- planted failures --------------------------------------------------------------------


def test_a_planted_order_endpoint_in_the_table_is_reported() -> None:
    planted = [
        *ENDPOINTS,
        Endpoint("account", "GET", "paper-api.alpaca.markets", re.compile(r"/v2/(account|orders)")),
        Endpoint("account", "GET", "api.alpaca.markets", re.compile(r"/v2/account")),
    ]
    assert endpoint_problems(planted) == [
        "account: reaches /v2/orders",
        "account: host api.alpaca.markets",
    ]


def test_planted_source_is_reported() -> None:
    planted = (
        '"""A docstring may say /v2/orders."""\n'
        "from alpaca.trading.client import TradingClient\n"
        "import alpaca.broker\n"
        "def f(rest):\n"
        '    rest.post("/v2/orders", {})\n'
        '    rest.get("/positions", {})\n'
    )
    assert source_problems("py/broker_alpaca/src/x.py", planted) == [
        "py/broker_alpaca/src/x.py:2: imports alpaca.trading.client",
        "py/broker_alpaca/src/x.py:2: imports alpaca.trading.client.TradingClient",
        "py/broker_alpaca/src/x.py:3: imports alpaca.broker",
        "py/broker_alpaca/src/x.py:5: calls .post()",
        "py/broker_alpaca/src/x.py:5: names a forbidden endpoint",
        "py/broker_alpaca/src/x.py:6: names a forbidden endpoint",
    ]
