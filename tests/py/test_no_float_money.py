"""No float touches money on the Python money path (G1): a planted source turns the guard
red, and the real files git lists under py/core/src and py/broker_*/src are clean."""

from __future__ import annotations

from float_money import float_problems, in_scope
from repo_files import read_repo_file, repo_files

PLANTED = """
import decimal
from decimal import Decimal

def price(text):
    a = float(text)
    b = decimal.Decimal.from_float(1.5)
    c = Decimal(0.1)
    d = decimal.Decimal(2.5)
    return a, b, c, d
"""


def test_a_planted_float_is_refused_in_every_form() -> None:
    assert float_problems("py/core/src/granivan_core/planted.py", PLANTED) == [
        "py/core/src/granivan_core/planted.py:6: float() on the money path",
        "py/core/src/granivan_core/planted.py:7: .from_float() on the money path",
        "py/core/src/granivan_core/planted.py:8: Decimal() of a float literal",
        "py/core/src/granivan_core/planted.py:9: Decimal() of a float literal",
    ]


def test_a_type_test_is_not_a_float_use() -> None:
    source = "def f(x):\n    return isinstance(x, float) or type(x) is float\n"
    assert float_problems("py/core/src/granivan_core/planted.py", source) == []


def test_the_scope_is_core_and_the_brokers_source_only() -> None:
    assert in_scope("py/core/src/granivan_core/money.py")
    assert in_scope("py/broker_ibkr/src/granivan_broker_ibkr/orders.py")
    assert not in_scope("py/core/tests/test_money.py")
    assert not in_scope("py/quant/src/granivan_quant/model.py")


def test_the_money_path_git_lists_holds_no_float() -> None:
    files = [f for f in repo_files() if in_scope(f)]
    assert any(f.endswith("granivan_core/money.py") for f in files)
    problems = [p for f in files for p in float_problems(f, read_repo_file(f))]
    assert problems == []
