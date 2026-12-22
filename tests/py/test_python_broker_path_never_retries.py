"""No retrying client and no retry decorator on the Python broker path (G7): planted sources
turn the guard red, and the real files git lists under py/broker_*/src, py/broker_*/probes
and py/core/src/granivan_core/mcp are clean."""

from __future__ import annotations

import pytest
from no_retry import in_scope, retry_problems
from repo_files import read_repo_file, repo_files

PLANTED = "py/broker_ibkr/src/granivan_broker_ibkr/planted.py"

REFUSED = [
    ("import tenacity\n", "imports tenacity, a retrying library"),
    ("import backoff\n", "imports backoff, a retrying library"),
    ("from retrying import retry\n", "imports from retrying, a retrying library"),
    ("from tenacity.wait import wait_fixed\n", "imports from tenacity.wait, a retrying library"),
    (
        "from urllib3.util.retry import Retry\n",
        "imports from urllib3.util.retry, a retrying library",
    ),
    ("from urllib3 import Retry\n", "imports Retry from urllib3, which retries"),
    (
        "from requests.adapters import HTTPAdapter\n",
        "imports HTTPAdapter from requests.adapters, which retries",
    ),
    ("from ib_async import Watchdog\n", "imports Watchdog from ib_async, which retries"),
    ("import stamina\n", "imports stamina, a retrying library"),
    ("@retry\ndef place(): ...\n", "a retry decorator @retry"),
    ("@tenacity.retry(stop=3)\nasync def place(): ...\n", "a retry decorator @tenacity.retry"),
    ("@with_retries\ndef cancel(): ...\n", "a retry decorator @with_retries"),
    ("client = Client(max_retries=3)\n", "max_retries= turns a retry on"),
    ("client = Client(retry_attempts=attempts)\n", "retry_attempts= turns a retry on"),
    ("session.mount('https://', adapter_of(retries=True))\n", "retries= turns a retry on"),
    ("x = urllib3.util.Retry(total=2)\n", "urllib3.util.Retry() builds a retrying client"),
    ("self._retry = 2\n", "_retry is set to a value that may retry"),
    ("self._retry_codes = [429, 504]\n", "_retry_codes is set to a value that may retry"),
    ("MAX_RETRIES = 1\n", "MAX_RETRIES is set to a value that may retry"),
    ("retries += 1\n", "retries is set to a value that may retry"),
]


@pytest.mark.parametrize(("source", "what"), REFUSED)
def test_a_planted_retry_is_refused(source: str, what: str) -> None:
    assert [p.split(": ", 1)[1] for p in retry_problems(PLANTED, source)] == [what]


def test_a_setting_that_turns_retrying_off_is_allowed() -> None:
    # alpaca-read's rest.py turns alpaca-py's loop off exactly this way.
    source = (
        "c = RESTClient(retry_attempts=0, retry_wait_seconds=None, retry_exception_codes=[])\n"
        "self._retry = 0\n"
        "self._retry_codes = []\n"
        "max_retries: int\n"
        "@property\n"
        "def retry_attempts(self) -> int:\n"
        "    return self._retry\n"
    )
    assert retry_problems(PLANTED, source) == []


def test_the_scope_is_the_broker_path_and_never_its_tests() -> None:
    assert in_scope("py/broker_ibkr/src/granivan_broker_ibkr/orders.py")
    assert in_scope("py/broker_alpaca/src/granivan_broker_alpaca/rest.py")
    assert in_scope("py/broker_ibkr/probes/combo_price_sign.py")
    assert in_scope("py/core/src/granivan_core/mcp/broker.py")
    assert not in_scope("py/broker_ibkr/tests/test_orders.py")
    assert not in_scope("py/core/src/granivan_core/money.py")
    assert not in_scope("py/collector/src/granivan_collector/fetch.py")


def test_the_broker_path_git_lists_holds_no_retry() -> None:
    files = [f for f in repo_files() if in_scope(f)]
    assert any(f.endswith("granivan_broker_ibkr/orders.py") for f in files)
    assert any(f.endswith("granivan_broker_alpaca/rest.py") for f in files)
    assert any(f.startswith("py/broker_ibkr/probes/") for f in files)
    problems = [p for f in files for p in retry_problems(f, read_repo_file(f))]
    assert problems == []
