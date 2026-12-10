"""Money and FX (Step 0b2, G1); twin of packages/core/src/money.ts and currency.ts.

Money is integer minor units with its currency, |minor| <= 2^63 - 1 (a PostgreSQL bigint).
``+``, ``-``, ``==``, ``<``, ``<=``, ``>`` and ``>=`` across currencies raise
CURRENCY_MISMATCH, so a membership test in a mixed-currency list raises too: that is the
intent. On the wire: {"amount": "125.00", "currency": "USD"}, the amount at exactly the
currency's scale. A per-share price is not money; ``contract_id.notional`` is the only way
from a price to money (G2). There is no implicit FX rate: ``convert`` takes an explicit
``FxRate`` and a rounding mode.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final, Literal, TypeGuard, final

from granivan_core.decimal_string import DecimalString, assert_decimal_string
from granivan_core.decimals import Dec, RoundingMode, ValueCoercionError, round_quotient
from granivan_core.instant import Instant, TimeError

Currency = Literal["USD", "EUR"]
CURRENCIES: Final[tuple[Currency, ...]] = ("USD", "EUR")
CURRENCY_SCALE: Final[dict[Currency, int]] = {"USD": 2, "EUR": 2}

CURRENCY_UNKNOWN: Final = "CURRENCY_UNKNOWN"
CURRENCY_MISMATCH: Final = "CURRENCY_MISMATCH"
MONEY_INVALID: Final = "MONEY_INVALID"
MONEY_SCALE_INVALID: Final = "MONEY_SCALE_INVALID"
MONEY_OUT_OF_RANGE: Final = "MONEY_OUT_OF_RANGE"
FX_RATE_INVALID: Final = "FX_RATE_INVALID"

MONEY_MAX_MINOR: Final = 2**63 - 1


class CurrencyError(ValueError):
    def __init__(self, code: str, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code


class MoneyError(ValueError):
    def __init__(self, code: str, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code


def is_currency(value: object) -> TypeGuard[Currency]:
    return type(value) is str and value in CURRENCIES


def assert_currency(value: object) -> Currency:
    if not is_currency(value):
        raise CurrencyError(CURRENCY_UNKNOWN, f"{value!r} is not a known currency")
    return value


def assert_same_currency(a: str, b: str) -> None:
    if a != b:
        raise CurrencyError(CURRENCY_MISMATCH, f"{a} against {b}")


def _check_range(minor: int) -> int:
    if not -MONEY_MAX_MINOR <= minor <= MONEY_MAX_MINOR:
        raise MoneyError(MONEY_OUT_OF_RANGE, f"{minor} minor units")
    return minor


def _amount_to_minor(text: object, scale: int) -> int:
    s = assert_decimal_string(text)
    whole, _, fraction = s.partition(".")
    if len(fraction) != scale:
        raise MoneyError(MONEY_SCALE_INVALID, f"{s} is not written at scale {scale}")
    return _check_range(int(whole + fraction))


def _is_int(value: object) -> TypeGuard[int]:
    return type(value) is int


@final
@dataclass(frozen=True, slots=True, eq=False)
class Money:
    """Integer minor units with an ISO currency. No float, no implicit rounding."""

    currency: Currency
    minor: int

    @staticmethod
    def of_minor(currency: object, minor: int) -> Money:
        if not _is_int(minor):
            raise MoneyError(MONEY_INVALID, "minor units must be an int")
        return Money(assert_currency(currency), _check_range(minor))

    @staticmethod
    def zero(currency: Currency) -> Money:
        return Money.of_minor(currency, 0)

    @staticmethod
    def parse_amount(currency: object, amount: object) -> Money:
        c = assert_currency(currency)
        return Money(c, _amount_to_minor(amount, CURRENCY_SCALE[c]))

    @staticmethod
    def parse(json: object) -> Money:
        """{"amount", "currency"}: shape, currency, grammar, scale, range, in that order."""
        if type(json) is not dict:
            raise MoneyError(MONEY_INVALID, 'money is an object {"amount", "currency"}')
        obj: dict[str, object] = json  # pyright: ignore[reportUnknownVariableType]
        if (
            sorted(obj) != ["amount", "currency"]
            or type(obj["amount"]) is not str
            or type(obj["currency"]) is not str
        ):
            raise MoneyError(MONEY_INVALID, 'money has exactly "amount" and "currency"')
        c = assert_currency(obj["currency"])
        return Money(c, _amount_to_minor(obj["amount"], CURRENCY_SCALE[c]))

    @staticmethod
    def parse_as(currency: Currency, json: object) -> Money:
        m = Money.parse(json)
        assert_same_currency(currency, m.currency)
        return m

    def _same(self, other: object) -> Money:
        if not isinstance(other, Money):
            raise TypeError(f"Money against {type(other).__name__}")
        assert_same_currency(self.currency, other.currency)
        return other

    def __add__(self, other: Money) -> Money:
        return Money(self.currency, _check_range(self.minor + self._same(other).minor))

    def __sub__(self, other: Money) -> Money:
        return Money(self.currency, _check_range(self.minor - self._same(other).minor))

    def __neg__(self) -> Money:
        return Money(self.currency, -self.minor)

    def __abs__(self) -> Money:
        return Money(self.currency, abs(self.minor))

    def __mul__(self, n: int) -> Money:
        if not _is_int(n):
            return NotImplemented
        return Money(self.currency, _check_range(self.minor * n))

    def __rmul__(self, n: int) -> Money:
        return self.__mul__(n)

    def times_integer(self, n: int) -> Money:
        if not _is_int(n):
            raise MoneyError(MONEY_INVALID, "the factor must be an int")
        return self * n

    def scaled_by(self, factor: Dec, *, mode: RoundingMode) -> Money:
        """round(minor x factor) once, by ``mode``, in integers: never a Dec product."""
        k = factor.fraction_digits()
        n = self.minor * factor.to_unscaled(k)
        return Money(self.currency, _check_range(round_quotient(n, 10**k, mode)))

    def compare(self, other: Money) -> int:
        o = self._same(other)
        return -1 if self.minor < o.minor else 1 if self.minor > o.minor else 0

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, Money):
            return NotImplemented
        return self.compare(other) == 0

    def __lt__(self, other: Money) -> bool:
        return self.compare(other) < 0

    def __le__(self, other: Money) -> bool:
        return self.compare(other) <= 0

    def __gt__(self, other: Money) -> bool:
        return self.compare(other) > 0

    def __ge__(self, other: Money) -> bool:
        return self.compare(other) >= 0

    def __hash__(self) -> int:
        return hash((self.currency, self.minor))

    def __bool__(self) -> bool:
        raise ValueCoercionError("Money")

    def sign(self) -> int:
        return -1 if self.minor < 0 else 1 if self.minor > 0 else 0

    def is_zero(self) -> bool:
        return self.minor == 0

    def amount(self) -> DecimalString:
        scale = CURRENCY_SCALE[self.currency]
        return Dec.from_unscaled(self.minor, scale).to_fixed(scale)

    def to_canonical(self) -> dict[str, str]:
        return {"amount": self.amount(), "currency": self.currency}


class FxRateError(ValueError):
    """FX_RATE_INVALID with ``field`` and ``reason`` (MISSING, EXTRA or INVALID)."""

    code: Final = FX_RATE_INVALID

    def __init__(self, field: str, reason: str) -> None:
        super().__init__(f"{FX_RATE_INVALID}: {field} {reason}")
        self.field = field
        self.reason = reason


_FX_KEYS: Final = ("as_of", "from", "rate", "source", "to")


def _valid_source(source: object) -> bool:
    if type(source) is not str:
        return False
    units = sum(2 if ord(c) > 0xFFFF else 1 for c in source)
    return 1 <= units <= 128


@final
@dataclass(frozen=True, slots=True)
class FxRate:
    """1 ``from_`` = ``rate`` ``to``, with its source and as-of instant."""

    from_: Currency
    to: Currency
    rate: Dec
    source: str
    as_of: Instant

    @staticmethod
    def of(from_: object, to: object, rate: Dec, source: str, as_of: Instant) -> FxRate:
        if not is_currency(from_):
            raise FxRateError("from", "INVALID")
        if not is_currency(to):
            raise FxRateError("to", "INVALID")
        if not isinstance(rate, Dec) or rate.sign() <= 0:  # pyright: ignore[reportUnnecessaryIsInstance]
            raise FxRateError("rate", "INVALID")
        if not _valid_source(source):
            raise FxRateError("source", "INVALID")
        if not isinstance(as_of, Instant):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise FxRateError("as_of", "INVALID")
        if from_ == to:
            raise FxRateError("to", "INVALID")
        return FxRate(from_, to, rate, source, as_of)

    @staticmethod
    def parse(json: object) -> FxRate:
        """Missing (key order), extra (sorted), as_of, from, to, rate, source, from != to."""
        if type(json) is not dict:
            raise FxRateError("$", "INVALID")
        obj: dict[str, object] = json  # pyright: ignore[reportUnknownVariableType]
        for k in _FX_KEYS:
            if k not in obj:
                raise FxRateError(k, "MISSING")
        extra = sorted(k for k in obj if k not in _FX_KEYS)
        if extra:
            raise FxRateError(extra[0], "EXTRA")
        try:
            as_of = Instant.parse(obj["as_of"])
        except TimeError:
            raise FxRateError("as_of", "INVALID") from None
        from_, to = obj["from"], obj["to"]
        if not is_currency(from_):
            raise FxRateError("from", "INVALID")
        if not is_currency(to):
            raise FxRateError("to", "INVALID")
        try:
            rate = Dec.parse(obj["rate"])
        except ValueError:
            raise FxRateError("rate", "INVALID") from None
        # Minimal form only, so a parse and write round trip is byte-exact.
        if rate.sign() <= 0 or rate.to_string() != obj["rate"]:
            raise FxRateError("rate", "INVALID")
        source = obj["source"]
        if not _valid_source(source) or type(source) is not str:
            raise FxRateError("source", "INVALID")
        if from_ == to:
            raise FxRateError("to", "INVALID")
        return FxRate(from_, to, rate, source, as_of)

    def to_canonical(self) -> dict[str, str]:
        return {
            "as_of": str(self.as_of),
            "from": self.from_,
            "rate": self.rate.to_string(),
            "source": self.source,
            "to": self.to,
        }


def _shifted(n: int, d: int, shift: int) -> tuple[int, int]:
    return (n * 10**shift, d) if shift >= 0 else (n, d * 10 ** (-shift))


def convert(m: Money, fx: FxRate, *, mode: RoundingMode) -> Money:
    """m (in from_) to ``to``: round(minor x rate x 10^(scale_to - scale_from)) once."""
    assert_same_currency(fx.from_, m.currency)
    k = fx.rate.fraction_digits()
    n, d = _shifted(
        m.minor * fx.rate.to_unscaled(k),
        10**k,
        CURRENCY_SCALE[fx.to] - CURRENCY_SCALE[fx.from_],
    )
    return Money.of_minor(fx.to, round_quotient(n, d, mode))


def convert_back(m: Money, fx: FxRate, *, mode: RoundingMode) -> Money:
    """m (in ``to``) back to from_: round(minor ÷ rate x 10^(scale_from - scale_to)) once."""
    assert_same_currency(fx.to, m.currency)
    k = fx.rate.fraction_digits()
    n, d = _shifted(
        m.minor * 10**k,
        fx.rate.to_unscaled(k),
        CURRENCY_SCALE[fx.from_] - CURRENCY_SCALE[fx.to],
    )
    return Money.of_minor(fx.from_, round_quotient(n, d, mode))
