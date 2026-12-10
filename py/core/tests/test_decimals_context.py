"""The one module-level decimal context is exactly what the step asks for.

No operation relies on CONTEXT's rounding mode (every rounding names its own), so this
assertion is the only test that a mutation of it fails (mutation M1, recorded in the
0b2 implementation note). It imports decimal itself, so ruff's TID251 is ignored here.
"""

from __future__ import annotations

import decimal

from granivan_core import decimals


def test_context_is_precision_34_half_even_with_three_traps() -> None:
    c = decimals.CONTEXT
    assert c.prec == 34
    assert c.rounding == decimal.ROUND_HALF_EVEN
    trapped = {signal for signal, on in c.traps.items() if on}
    assert trapped == {decimal.InvalidOperation, decimal.DivisionByZero, decimal.Overflow}


def test_the_exact_context_is_the_same_plus_inexact() -> None:
    e = decimals._EXACT  # pyright: ignore[reportPrivateUsage]
    assert (e.prec, e.rounding) == (34, decimal.ROUND_HALF_EVEN)
    trapped = {signal for signal, on in e.traps.items() if on}
    assert trapped == {
        decimal.InvalidOperation,
        decimal.DivisionByZero,
        decimal.Overflow,
        decimal.Inexact,
    }


def test_the_thread_local_context_is_not_used() -> None:
    # A poisoned thread-local context: anything that used it would round to 2 digits.
    with decimal.localcontext(decimal.Context(prec=2, rounding=decimal.ROUND_DOWN)):
        a = decimals.Dec.parse("1.234567")
        assert a.plus(decimals.Dec.parse("1.111111")).to_string() == "2.345678"
        assert a.round_to(4, mode=decimals.RoundingMode.HALF_EVEN).to_string() == "1.2346"
