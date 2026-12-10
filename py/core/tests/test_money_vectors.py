"""Runs every vector of evals/money/vectors.json through py/core.

packages/core reads the same file in src/money-vectors.test.ts, so TypeScript and Python
round, refuse and spell every value the same way (H7).
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, cast

import pytest

from granivan_core.contract_id import ContractId, notional
from granivan_core.decimals import Dec, RoundingMode
from granivan_core.instant import CalendarDate, Instant
from granivan_core.money import FxRate, Money, convert, convert_back
from granivan_core.occ_symbol import (
    OCC_SYMBOL_SOURCE_FORMS,
    OccSymbol,
    OccSymbolForm,
    OccSymbolSource,
    format_occ_symbol,
    parse_occ_symbol_from,
)
from granivan_core.price import Price
from granivan_core.quantity import Quantity
from granivan_core.tick_table import (
    OrderType,
    TickTable,
    TickTableRegistry,
    assert_on_tick,
    is_on_tick,
    parse_tick_table_ref,
    round_to_tick,
    tick_for,
)

ROOT = Path(__file__).resolve().parents[3]
DOC: dict[str, Any] = json.loads((ROOT / "evals/money/vectors.json").read_text("utf-8"))
REGISTRY = TickTableRegistry.from_json(
    json.loads((ROOT / "evals/money/tick-tables.json").read_text("utf-8"))
)
FIXTURES: dict[str, ContractId] = {
    f["fixture"]: ContractId.parse(f["canonical"]) for f in DOC["contract_id"]["fixtures"]
}

Vector = dict[str, Any]


def run(f: Callable[[], object]) -> dict[str, object]:
    try:
        return {"expected": f()}
    except (ValueError, TypeError) as e:
        code = getattr(e, "code", None)
        if not isinstance(code, str):
            raise
        out: dict[str, object] = {"refused": code}
        field: object = getattr(e, "field", None)
        reason: object = getattr(e, "reason", None)
        if isinstance(field, str):
            out["refused_field"] = field
        if isinstance(reason, str):
            out["refused_reason"] = reason
        return out


def check(v: Vector, f: Callable[[], object]) -> None:
    got = run(f)
    if "refused" in v:
        want: dict[str, object] = {"refused": v["refused"]}
        for k in ("refused_field", "refused_reason"):
            if k in v:
                want[k] = v[k]
            else:
                got.pop(k, None)
    else:
        want = {"expected": v["expected"]}
    assert got == want


def cases(*path: str) -> list[Any]:
    node: Any = DOC
    for p in path:
        node = node[p]
    return [pytest.param(v, id=v["name"]) for v in node]


def money_out(m: Money) -> dict[str, str]:
    return {**m.to_canonical(), "minor": str(m.minor)}


def price_out(p: Price) -> dict[str, str]:
    return {**p.to_canonical(), "scale": str(p.scale)}


def quantity_in(x: Any) -> Quantity:
    return Quantity.parse(x["unit"], x["count"])


def mode(x: Any) -> RoundingMode:
    return RoundingMode(x)


def symbol_out(s: OccSymbol) -> dict[str, str]:
    return {"expiry": str(s.expiry), "right": s.right, "root": s.root, "strike": str(s.strike)}


def test_the_file_holds_no_json_number() -> None:
    assert DOC["format"] == "granivan.money-vectors/1"
    numbers: list[str] = []

    def walk(x: object, path: str) -> None:
        if isinstance(x, (int, float)) and not isinstance(x, bool):
            numbers.append(path)
        elif isinstance(x, list):
            for i, y in enumerate(cast(list[object], x)):
                walk(y, f"{path}[{i}]")
        elif isinstance(x, dict):
            for k, y in cast(dict[str, object], x).items():
                walk(y, f"{path}.{k}")

    walk(DOC, "$")
    assert numbers == []


@pytest.mark.parametrize("v", cases("decimal", "parse"))
def test_decimal_parse(v: Vector) -> None:
    value = json.loads(v["input_json"]) if "input_json" in v else v["input"]
    check(v, lambda: Dec.parse(value).to_string())


@pytest.mark.parametrize("v", cases("decimal", "to_fixed"))
def test_decimal_to_fixed(v: Vector) -> None:
    check(v, lambda: Dec.parse(v["input"]).to_fixed(int(v["scale"])))


def exact(op: str, a: Dec, b: Dec) -> Dec:
    return a.plus(b) if op == "plus" else a.minus(b) if op == "minus" else a.times(b)


@pytest.mark.parametrize("v", cases("decimal", "exact"))
def test_decimal_exact(v: Vector) -> None:
    def f() -> str:
        a = Dec.parse(v["a"])
        if v["op"] == "negated":
            return a.negated().to_string()
        return exact(v["op"], a, Dec.parse(v["b"])).to_string()

    check(v, f)


@pytest.mark.parametrize("v", cases("decimal", "round"))
def test_decimal_round(v: Vector) -> None:
    scale = int(v["scale"])
    check(v, lambda: Dec.parse(v["value"]).round_to(scale, mode=mode(v["mode"])).to_fixed(scale))


@pytest.mark.parametrize("v", cases("decimal", "arith_round"))
def test_decimal_arith_round(v: Vector) -> None:
    def f() -> str:
        r = exact(v["op"], Dec.parse(v["a"]), Dec.parse(v["b"]))
        assert r.to_string() == v["exact"]
        scale = int(v["scale"])
        return r.round_to(scale, mode=mode(v["mode"])).to_fixed(scale)

    check(v, f)


@pytest.mark.parametrize("v", cases("decimal", "divide"))
def test_decimal_divide(v: Vector) -> None:
    scale = int(v["scale"])
    check(
        v,
        lambda: (
            Dec.parse(v["dividend"])
            .divided_by(Dec.parse(v["divisor"]), scale, mode=mode(v["mode"]))
            .to_fixed(scale)
        ),
    )


@pytest.mark.parametrize("v", cases("money", "parse"))
def test_money_parse(v: Vector) -> None:
    check(v, lambda: money_out(Money.parse(json.loads(v["input"]))))


@pytest.mark.parametrize("v", cases("money", "ops"))
def test_money_ops(v: Vector) -> None:
    def f() -> object:
        a = Money.parse(v["a"])
        op = v["op"]
        if op == "negated":
            return money_out(-a)
        if op == "times_integer":
            return money_out(a.times_integer(int(v["b"])))
        b = Money.parse(v["b"])
        if op == "plus":
            return money_out(a + b)
        if op == "minus":
            return money_out(a - b)
        if op == "compare":
            return str(a.compare(b))
        return a == b

    check(v, f)


@pytest.mark.parametrize("v", cases("money", "scaled_by"))
def test_money_scaled_by(v: Vector) -> None:
    check(
        v,
        lambda: money_out(
            Money.parse(v["money"]).scaled_by(Dec.parse(v["factor"]), mode=mode(v["mode"]))
        ),
    )


@pytest.mark.parametrize("v", cases("fx", "parse"))
def test_fx_parse(v: Vector) -> None:
    check(v, lambda: FxRate.parse(v["input"]).to_canonical())


@pytest.mark.parametrize("v", cases("fx", "convert"))
def test_fx_convert(v: Vector) -> None:
    def f() -> object:
        fx = FxRate.parse(v["fx"])
        m = Money.parse(v["money"])
        fn = convert if v["op"] == "convert" else convert_back
        return money_out(fn(m, fx, mode=mode(v["mode"])))

    check(v, f)


@pytest.mark.parametrize("v", cases("price", "parse"))
def test_price_parse(v: Vector) -> None:
    check(v, lambda: price_out(Price.parse(json.loads(v["input"]))))


@pytest.mark.parametrize("v", cases("price", "ops"))
def test_price_ops(v: Vector) -> None:
    def f() -> object:
        a, b = Price.parse(v["a"]), Price.parse(v["b"])
        if v["op"] == "compare":
            return str(a.compare(b))
        return price_out(a + b if v["op"] == "plus" else a - b)

    check(v, f)


@pytest.mark.parametrize("v", cases("quantity", "parse"))
def test_quantity_parse(v: Vector) -> None:
    check(v, lambda: Quantity.parse(v["unit"], v["input"]).to_canonical())


@pytest.mark.parametrize("v", cases("quantity", "ops"))
def test_quantity_ops(v: Vector) -> None:
    def f() -> object:
        a = quantity_in(v["a"])
        op = v["op"]
        if op == "negated":
            return (-a).to_canonical()
        if op == "times_ratio":
            return a.times_ratio(int(v["b"])).to_canonical()
        b = quantity_in(v["b"])
        return (a + b if op == "plus" else a - b).to_canonical()

    check(v, f)


def table(v: Vector) -> TickTable:
    return REGISTRY.get(parse_tick_table_ref(v["table"]))


def order(v: Vector) -> OrderType:
    return cast(OrderType, v["order_type"])


@pytest.mark.parametrize("v", cases("tick", "tick_for"))
def test_tick_for(v: Vector) -> None:
    def f() -> str:
        t = table(v)
        return tick_for(t, Price.parse(v["price"]), order(v)).to_fixed(t.scale)

    check(v, f)


@pytest.mark.parametrize("v", cases("tick", "on_tick"))
def test_on_tick(v: Vector) -> None:
    check(v, lambda: is_on_tick(table(v), Price.parse(v["price"]), order(v)))


@pytest.mark.parametrize("v", cases("tick", "assert_on_tick"))
def test_assert_on_tick(v: Vector) -> None:
    check(v, lambda: assert_on_tick(table(v), Price.parse(v["price"]), order(v)))


@pytest.mark.parametrize("v", cases("tick", "round_to_tick"))
def test_round_to_tick(v: Vector) -> None:
    check(
        v,
        lambda: round_to_tick(
            table(v), Price.parse(v["price"]), order(v), mode=mode(v["mode"])
        ).to_canonical(),
    )


@pytest.mark.parametrize("v", cases("tick", "resolve"))
def test_tick_resolve(v: Vector) -> None:
    check(v, lambda: table(v))


@pytest.mark.parametrize("v", cases("tick", "load"))
def test_tick_load(v: Vector) -> None:
    def f() -> bool:
        TickTableRegistry.from_tables(v["tables"] if "tables" in v else [v["table"]])
        return True

    check(v, f)


@pytest.mark.parametrize("v", cases("contract_id", "fixtures"))
def test_contract_fixtures(v: Vector) -> None:
    assert FIXTURES[v["fixture"]].to_canonical() == v["canonical"]


@pytest.mark.parametrize("v", cases("contract_id", "parse"))
def test_contract_parse(v: Vector) -> None:
    check(v, lambda: ContractId.parse(v["input"]).to_canonical())


@pytest.mark.parametrize("v", cases("notional"))
def test_notional(v: Vector) -> None:
    check(
        v,
        lambda: money_out(
            notional(FIXTURES[v["contract"]], quantity_in(v["quantity"]), Price.parse(v["price"]))
        ),
    )


@pytest.mark.parametrize("v", cases("occ", "parse"))
def test_occ_parse(v: Vector) -> None:
    def f() -> object:
        source = cast(OccSymbolSource, v["source"])
        symbol = parse_occ_symbol_from(source, v["input"])
        assert format_occ_symbol(symbol, OCC_SYMBOL_SOURCE_FORMS[source]) == v["input"]
        return symbol_out(symbol)

    check(v, f)


@pytest.mark.parametrize("v", cases("occ", "format"))
def test_occ_format(v: Vector) -> None:
    s = v["symbol"]
    check(
        v,
        lambda: format_occ_symbol(
            OccSymbol(
                s["root"], CalendarDate.parse(s["expiry"]), s["right"], Dec.parse(s["strike"])
            ),
            cast(OccSymbolForm, v["form"]),
        ),
    )


@pytest.mark.parametrize("v", cases("instant", "parse"))
def test_instant_parse(v: Vector) -> None:
    def f() -> str:
        if v["mode"] == "STRICT":
            return str(Instant.parse(v["input"]))
        return str(Instant.parse_rfc3339(v["input"], sub_micro=v["mode"]))

    check(v, f)


@pytest.mark.parametrize("v", cases("calendar_date", "parse"))
def test_calendar_date_parse(v: Vector) -> None:
    def f() -> str:
        d = CalendarDate.parse(v["input"])
        return str(d.plus_days(int(v["plus_days"])) if "plus_days" in v else d)

    check(v, f)
