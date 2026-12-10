"""Dated tick tables and their references (Step 0b2; MK-1, MK-2, MK-7); twin of
packages/core/src/tick-table.ts.

A contract names a dated table, never a tick. The registry resolves a reference exactly,
never the latest table and never a constant. Tiers are [from, below), contiguous from 0,
the last with below None; every increment is positive with at most ``scale`` fraction
digits, and every boundary a multiple of both adjacent increments. The tier is chosen by
|price|; rounding works on the signed count of increments.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final, Literal

from granivan_core.canonical_json import canonical_json
from granivan_core.decimals import DECIMAL_MAX_SCALE, Dec, RoundingMode, round_quotient
from granivan_core.instant import CalendarDate, TimeError
from granivan_core.price import Price

TICK_TABLE_INVALID: Final = "TICK_TABLE_INVALID"
TICK_TABLE_UNKNOWN: Final = "TICK_TABLE_UNKNOWN"
TICK_TABLE_CONFLICT: Final = "TICK_TABLE_CONFLICT"
PRICE_OFF_TICK: Final = "PRICE_OFF_TICK"

OrderType = Literal["SIMPLE", "COMPLEX"]
ORDER_TYPES: Final[tuple[OrderType, ...]] = ("SIMPLE", "COMPLEX")

_NAME_RE: Final = re.compile(r"[a-z0-9][a-z0-9-]{0,63}", re.ASCII)
_SCALE_RE: Final = re.compile(r"0|[1-9][0-9]?", re.ASCII)


class TickTableError(ValueError):
    def __init__(self, code: str, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code


def _invalid(detail: str) -> TickTableError:
    return TickTableError(TICK_TABLE_INVALID, detail)


@dataclass(frozen=True, slots=True)
class TickTableRef:
    name: str
    effective_from: CalendarDate


@dataclass(frozen=True, slots=True)
class TickTier:
    from_: Dec
    below: Dec | None
    increment: Dec


@dataclass(frozen=True, slots=True)
class TickTable:
    name: str
    effective_from: CalendarDate
    scale: int
    source_fact: str
    source_read_on: CalendarDate
    simple: tuple[TickTier, ...]
    complex: tuple[TickTier, ...]

    def tiers(self, order_type: OrderType) -> tuple[TickTier, ...]:
        if order_type == "SIMPLE":
            return self.simple
        if order_type == "COMPLEX":
            return self.complex
        raise _invalid(f"{order_type!r} is not an order type")


def _object(value: object, where: str, keys: tuple[str, ...]) -> dict[str, object]:
    if type(value) is not dict:
        raise _invalid(f"{where} is not an object")
    obj: dict[str, object] = value  # pyright: ignore[reportUnknownVariableType]
    if sorted(obj) != sorted(keys):
        raise _invalid(f"{where} has keys {sorted(obj)}; want {sorted(keys)}")
    return obj


def _date(value: object, where: str) -> CalendarDate:
    try:
        return CalendarDate.parse(value)
    except TimeError:
        raise _invalid(f"{where} is not a calendar date") from None


def _dec(value: object, where: str) -> Dec:
    try:
        return Dec.parse(value)
    except ValueError:
        raise _invalid(f"{where} is not a decimal") from None


def _is_multiple(a: Dec, b: Dec) -> bool:
    k = max(a.fraction_digits(), b.fraction_digits())
    return a.to_unscaled(k) % b.to_unscaled(k) == 0


def parse_tick_table_ref(json: object) -> TickTableRef:
    obj = _object(json, "a tick table reference", ("effective_from", "name"))
    name = obj["name"]
    if type(name) is not str or _NAME_RE.fullmatch(name) is None:
        raise _invalid(f"{name!r} is not a tick table name")
    return TickTableRef(name, _date(obj["effective_from"], "effective_from"))


def tick_table_ref_to_canonical(ref: TickTableRef) -> dict[str, str]:
    return {"effective_from": str(ref.effective_from), "name": ref.name}


def _tiers(value: object, scale: int, where: str) -> tuple[TickTier, ...]:
    if type(value) is not list or not value:
        raise _invalid(f"{where} is not a non-empty list of tiers")
    raw_list: list[object] = value  # pyright: ignore[reportUnknownVariableType]
    tiers: list[TickTier] = []
    for i, raw in enumerate(raw_list):
        obj = _object(raw, f"{where}[{i}]", ("below", "from", "increment"))
        from_ = _dec(obj["from"], f"{where}[{i}].from")
        below = None if obj["below"] is None else _dec(obj["below"], f"{where}[{i}].below")
        increment = _dec(obj["increment"], f"{where}[{i}].increment")
        if increment.sign() <= 0 or increment.fraction_digits() > scale:
            raise _invalid(f"{where}[{i}] increment {increment} is not positive at scale {scale}")
        previous = tiers[-1] if tiers else None
        if previous is None:
            if not from_.is_zero():
                raise _invalid(f"{where}[0] does not start at 0")
        elif previous.below is None or previous.below.compare(from_) != 0:
            raise _invalid(f"{where}[{i}] does not start where the tier before it ends")
        if below is not None and below.compare(from_) <= 0:
            raise _invalid(f"{where}[{i}] is empty")
        if previous is not None and not (
            _is_multiple(from_, previous.increment) and _is_multiple(from_, increment)
        ):
            raise _invalid(f"{where}[{i}] boundary {from_} is not a multiple of both increments")
        tiers.append(TickTier(from_, below, increment))
    if tiers[-1].below is not None:
        raise _invalid(f"{where}: the last tier has an upper bound")
    return tuple(tiers)


def _table(json: object) -> TickTable:
    obj = _object(json, "a tick table", ("effective_from", "name", "scale", "source", "tiers"))
    ref = parse_tick_table_ref({"effective_from": obj["effective_from"], "name": obj["name"]})
    scale_text = obj["scale"]
    if type(scale_text) is not str or _SCALE_RE.fullmatch(scale_text) is None:
        raise _invalid(f"{ref.name}: scale")
    scale = int(scale_text)
    if scale > DECIMAL_MAX_SCALE:
        raise _invalid(f"{ref.name}: scale")
    source = _object(obj["source"], f"{ref.name}: source", ("fact", "read_on"))
    fact = source["fact"]
    if type(fact) is not str or not fact:
        raise _invalid(f"{ref.name}: source.fact")
    read_on = _date(source["read_on"], f"{ref.name}: source.read_on")
    tiers = _object(obj["tiers"], f"{ref.name}: tiers", ("complex", "simple"))
    return TickTable(
        name=ref.name,
        effective_from=ref.effective_from,
        scale=scale,
        source_fact=fact,
        source_read_on=read_on,
        simple=_tiers(tiers["simple"], scale, f"{ref.name}: simple"),
        complex=_tiers(tiers["complex"], scale, f"{ref.name}: complex"),
    )


def _key(name: str, effective_from: CalendarDate) -> str:
    return f"{name}@{effective_from}"


class TickTableRegistry:
    """Tables by exact reference. TICK_TABLE_CONFLICT for one reference with two contents."""

    def __init__(self, tables: dict[str, TickTable]) -> None:
        self._tables = dict(tables)

    @staticmethod
    def from_json(doc: object) -> TickTableRegistry:
        if type(doc) is not dict:
            raise _invalid("a tick table document is an object")
        obj: dict[str, object] = doc  # pyright: ignore[reportUnknownVariableType]
        tables = obj.get("tables")
        if obj.get("format") != "granivan.tick-tables/1" or type(tables) is not list:
            raise _invalid('a tick table document is {"format", "tables": [...]}')
        listed: list[object] = tables  # pyright: ignore[reportUnknownVariableType]
        return TickTableRegistry.from_tables(listed)

    @staticmethod
    def from_tables(tables: list[object]) -> TickTableRegistry:
        by_ref: dict[str, TickTable] = {}
        written: dict[str, bytes] = {}
        for json in tables:
            table = _table(json)
            key = _key(table.name, table.effective_from)
            canonical = canonical_json(json)
            if key in written and written[key] != canonical:
                raise TickTableError(TICK_TABLE_CONFLICT, f"{key} is defined twice")
            written[key] = canonical
            by_ref[key] = table
        return TickTableRegistry(by_ref)

    def get(self, ref: TickTableRef) -> TickTable:
        table = self._tables.get(_key(ref.name, ref.effective_from))
        if table is None:
            raise TickTableError(
                TICK_TABLE_UNKNOWN, f"no tick table {ref.name}@{ref.effective_from}"
            )
        return table

    def refs(self) -> list[TickTableRef]:
        return [TickTableRef(t.name, t.effective_from) for t in self._tables.values()]


def tick_for(table: TickTable, price: Price, order_type: OrderType) -> Dec:
    magnitude = price.value.abs()
    for tier in table.tiers(order_type):
        if tier.below is None or magnitude.compare(tier.below) < 0:
            return tier.increment
    raise _invalid(f"{table.name}: no tier holds {price.value}")


def is_on_tick(table: TickTable, price: Price, order_type: OrderType) -> bool:
    return _is_multiple(price.value, tick_for(table, price, order_type))


def assert_on_tick(table: TickTable, price: Price, order_type: OrderType) -> None:
    if not is_on_tick(table, price, order_type):
        raise TickTableError(PRICE_OFF_TICK, f"{price.value} is not on the {table.name} tick")


def round_to_tick(
    table: TickTable, price: Price, order_type: OrderType, *, mode: RoundingMode
) -> Price:
    """The price rounded to a whole, signed number of increments, at the table's scale."""
    increment = tick_for(table, price, order_type)
    k = max(price.value.fraction_digits(), increment.fraction_digits())
    count = round_quotient(price.value.to_unscaled(k), increment.to_unscaled(k), mode)
    value = Dec.from_unscaled(count * increment.to_unscaled(table.scale), table.scale)
    return Price.of(price.currency, value, table.scale)
