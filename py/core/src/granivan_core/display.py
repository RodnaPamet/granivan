"""The display formatter (Step 0b2; architecture section 9.5); twin of
packages/core/src/display.ts. Both pass every vector of evals/display/vectors.json.

ASCII digits, "," groups from 1,000, "." the decimal point; minus is U+2212, plus "+", zero
never signed. money: "USD 125.00", a sign only when negative. pnl: signed, and a loss on a
table also in parentheses around the signed figure. price: at the tick table's scale, HALF_EVEN,
never snapped, no currency, negative refused. price_change: signed by the rounded value.
quantity: a signed integer. missing: "— " and the reason code. stale: "<x> · 4m 05s old"
when the age is more than stale_after; an as_of more than 1 s after now is
"— AS_OF_AFTER_NOW". Pure: ``now`` is an input, never a clock read.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Final, Literal

from granivan_core.decimals import Dec, RoundingMode
from granivan_core.instant import Instant
from granivan_core.money import CURRENCY_SCALE, Money, is_currency
from granivan_core.price import Price
from granivan_core.quantity import Quantity
from granivan_core.tick_table import TickTable, TickTableRegistry, parse_tick_table_ref

DISPLAY_INPUT_INVALID: Final = "DISPLAY_INPUT_INVALID"
DISPLAY_PRICE_ROUNDING: Final = RoundingMode.HALF_EVEN
DISPLAY_KINDS: Final = ("money", "pnl", "price", "price_change", "quantity")
Surface = Literal["table", "text"]
REASON_CODE_RE: Final = re.compile(r"[A-Z][A-Z_]{0,63}", re.ASCII)

_MINUS: Final = "\u2212"
_EM_DASH: Final = "\u2014"
_MIDDLE_DOT: Final = "\u00b7"
_SKEW_MICROS: Final = 1_000_000
_STALE_AFTER_RE: Final = re.compile(r"0|[1-9][0-9]{0,17}", re.ASCII)


class DisplayError(ValueError):
    code: Final = DISPLAY_INPUT_INVALID

    def __init__(self, reason: str) -> None:
        super().__init__(f"{DISPLAY_INPUT_INVALID}: {reason}")
        self.reason = reason


@dataclass(frozen=True, slots=True)
class Present[T]:
    value: T
    as_of: Instant | None


@dataclass(frozen=True, slots=True)
class Missing:
    reason: str


type DisplayValue[T] = Present[T] | Missing


@dataclass(frozen=True, slots=True)
class DisplayContext:
    surface: Surface
    now: Instant | None
    stale_after_micros: int | None


def _group(digits: str) -> str:
    out = ""
    while len(digits) > 3:
        out = "," + digits[-3:] + out
        digits = digits[:-3]
    return digits + out


def _magnitude(value: Dec, scale: int) -> str:
    whole, dot, fraction = value.abs().to_fixed(scale).partition(".")
    return _group(whole) + (dot + fraction)


def _sign_of(value: Dec) -> str:
    s = value.sign()
    return _MINUS if s < 0 else "+" if s > 0 else ""


def _check_context(ctx: DisplayContext) -> None:
    if ctx.surface not in ("table", "text"):
        raise DisplayError("SURFACE")
    if (ctx.now is None) != (ctx.stale_after_micros is None):
        raise DisplayError("STALE_CONTEXT_HALF")
    if ctx.stale_after_micros is not None and ctx.stale_after_micros < 0:
        raise DisplayError("STALE_AFTER")


def _age_text(micros: int) -> str:
    s = micros // 1_000_000
    if s < 60:
        return f"{s}s"
    if s < 3600:
        return f"{s // 60}m {s % 60:02d}s"
    if s < 86_400:
        return f"{s // 3600}h {s % 3600 // 60:02d}m"
    return f"{_group(str(s // 86_400))}d {s % 86_400 // 3600:02d}h"


def _render[T](v: DisplayValue[T], ctx: DisplayContext, body: Callable[[T], str]) -> str:
    _check_context(ctx)
    if isinstance(v, Missing):
        if type(v.reason) is not str or REASON_CODE_RE.fullmatch(v.reason) is None:
            raise DisplayError("REASON")
        return f"{_EM_DASH} {v.reason}"
    text = body(v.value)
    if ctx.now is None or ctx.stale_after_micros is None:
        return text
    if v.as_of is None:
        raise DisplayError("AS_OF_REQUIRED")
    age = ctx.now.micros_since(v.as_of)
    if age < -_SKEW_MICROS:
        return f"{_EM_DASH} AS_OF_AFTER_NOW"
    age = max(age, 0)
    return f"{text} {_MIDDLE_DOT} {_age_text(age)} old" if age > ctx.stale_after_micros else text


def _money_dec(m: Money) -> Dec:
    return Dec.from_unscaled(m.minor, CURRENCY_SCALE[m.currency])


def format_money(v: DisplayValue[Money], ctx: DisplayContext) -> str:
    def body(m: Money) -> str:
        d = _money_dec(m)
        sign = _MINUS if d.sign() < 0 else ""
        return f"{m.currency} {sign}{_magnitude(d, CURRENCY_SCALE[m.currency])}"

    return _render(v, ctx, body)


def format_pnl(v: DisplayValue[Money], ctx: DisplayContext) -> str:
    def body(m: Money) -> str:
        d = _money_dec(m)
        signed = _sign_of(d) + _magnitude(d, CURRENCY_SCALE[m.currency])
        if d.sign() < 0 and ctx.surface == "table":
            return f"{m.currency} ({signed})"
        return f"{m.currency} {signed}"

    return _render(v, ctx, body)


def format_price(v: DisplayValue[Price], table: TickTable, ctx: DisplayContext) -> str:
    def body(p: Price) -> str:
        if p.sign() < 0:  # refused before rounding: a price has no sign to lose
            raise DisplayError("NEGATIVE_PRICE")
        r = p.value.round_to(table.scale, mode=DISPLAY_PRICE_ROUNDING)
        return _magnitude(r, table.scale)

    return _render(v, ctx, body)


def format_price_change(v: DisplayValue[Price], table: TickTable, ctx: DisplayContext) -> str:
    def body(p: Price) -> str:
        r = p.value.round_to(table.scale, mode=DISPLAY_PRICE_ROUNDING)
        return _sign_of(r) + _magnitude(r, table.scale)

    return _render(v, ctx, body)


def format_quantity(v: DisplayValue[Quantity], ctx: DisplayContext) -> str:
    def body(q: Quantity) -> str:
        sign = _MINUS if q.count < 0 else "+" if q.count > 0 else ""
        return sign + _group(str(abs(q.count)))

    return _render(v, ctx, body)


# The vector runner's entry


def _object(value: object, reason: str, keys: tuple[str, ...]) -> dict[str, object]:
    if type(value) is not dict:
        raise DisplayError(reason)
    obj: dict[str, object] = value  # pyright: ignore[reportUnknownVariableType]
    if sorted(obj) != sorted(keys):
        raise DisplayError(reason)
    return obj


def _guard[T](reason: str, read: Callable[[], T]) -> T:
    try:
        return read()
    except DisplayError:
        raise
    except ValueError:
        raise DisplayError(reason) from None


def _context(json: object) -> DisplayContext:
    obj = _object(json, "CONTEXT", ("now", "stale_after_s", "surface"))
    surface = obj["surface"]
    if surface != "table" and surface != "text":
        raise DisplayError("SURFACE")
    now_json = obj["now"]
    now = None if now_json is None else _guard("NOW", lambda: Instant.parse(now_json))
    stale_json = obj["stale_after_s"]
    stale: int | None = None
    if stale_json is not None:
        if type(stale_json) is not str or _STALE_AFTER_RE.fullmatch(stale_json) is None:
            raise DisplayError("STALE_AFTER")
        stale = int(stale_json) * 1_000_000
    ctx = DisplayContext("table" if surface == "table" else "text", now, stale)
    _check_context(ctx)
    return ctx


def _value[T](json: object, inner: Callable[[object], T]) -> DisplayValue[T]:
    if type(json) is not dict:
        raise DisplayError("VALUE")
    obj: dict[str, object] = json  # pyright: ignore[reportUnknownVariableType]
    if obj.get("state") == "missing":
        reason = _object(obj, "VALUE", ("reason", "state"))["reason"]
        if type(reason) is not str or REASON_CODE_RE.fullmatch(reason) is None:
            raise DisplayError("REASON")
        return Missing(reason)
    if obj.get("state") != "present":
        raise DisplayError("VALUE")
    _object(obj, "VALUE", ("as_of", "state", "value"))
    as_of_json = obj["as_of"]
    as_of = None if as_of_json is None else _guard("AS_OF", lambda: Instant.parse(as_of_json))
    return Present(_guard("VALUE", lambda: inner(obj["value"])), as_of)


def format_display_vector(vector: object, tables: TickTableRegistry) -> str:
    """Parses one (value, instrument, kind, context) and formats it."""
    if type(vector) is not dict:
        raise DisplayError("VECTOR")
    obj: dict[str, object] = vector  # pyright: ignore[reportUnknownVariableType]
    kind = obj.get("kind")
    if kind not in DISPLAY_KINDS:
        raise DisplayError("KIND")
    ctx = _context(obj.get("context"))
    instrument = obj.get("instrument")
    if kind in ("price", "price_change"):
        inst = _object(instrument, "INSTRUMENT", ("currency", "tick_table"))
        currency = inst["currency"]
        if not is_currency(currency):
            raise DisplayError("INSTRUMENT_CURRENCY")
        table = _guard("TICK_TABLE", lambda: tables.get(parse_tick_table_ref(inst["tick_table"])))
        pv = _value(obj.get("value"), lambda j: Price.parse_as(currency, j))
        if kind == "price":
            return format_price(pv, table, ctx)
        return format_price_change(pv, table, ctx)
    if instrument is not None:
        raise DisplayError("INSTRUMENT")
    if kind == "quantity":
        return format_quantity(
            _value(obj.get("value"), lambda j: Quantity.parse("CONTRACT", j)), ctx
        )
    mv = _value(obj.get("value"), Money.parse)
    return format_money(mv, ctx) if kind == "money" else format_pnl(mv, ctx)
