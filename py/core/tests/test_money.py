"""Money, Price, Quantity, ContractId and tick tables beyond the shared vectors:
currency mismatch on every operator, fixtures (H4), the tick from the table (H5),
hypothesis properties, coercion refused."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st

from granivan_core.canonical_json import CanonicalJsonError, canonical_json
from granivan_core.contract_id import ContractId, ContractIdError, notional
from granivan_core.decimals import Dec, RoundingMode, ValueCoercionError
from granivan_core.instant import INSTANT_MAX, INSTANT_MIN, CalendarDate, Instant
from granivan_core.money import MONEY_MAX_MINOR, CurrencyError, Money
from granivan_core.price import Price
from granivan_core.quantity import Quantity, QuantityError
from granivan_core.tick_table import TickTableRef, TickTableRegistry, round_to_tick, tick_for

ROOT = Path(__file__).resolve().parents[3]
DOC: dict[str, Any] = json.loads((ROOT / "evals/money/vectors.json").read_text("utf-8"))
REGISTRY = TickTableRegistry.from_json(
    json.loads((ROOT / "evals/money/tick-tables.json").read_text("utf-8"))
)
FIX: dict[str, ContractId] = {
    f["fixture"]: ContractId.parse(f["canonical"]) for f in DOC["contract_id"]["fixtures"]
}

USD1 = Money.of_minor("USD", 100)
EUR1 = Money.of_minor("EUR", 100)


@pytest.mark.parametrize(
    "op",
    [
        lambda: USD1 + EUR1,
        lambda: USD1 - EUR1,
        lambda: USD1 == EUR1,
        lambda: USD1 < EUR1,
        lambda: USD1 <= EUR1,
        lambda: USD1 > EUR1,
        lambda: USD1 >= EUR1,
        lambda: USD1.compare(EUR1),
    ],
)
def test_usd_and_eur_never_mix(op: Any) -> None:
    with pytest.raises(CurrencyError) as e:
        op()
    assert e.value.code == "CURRENCY_MISMATCH"


def test_money_against_a_non_money_is_not_equal() -> None:
    assert (USD1 == 100) is False


@pytest.mark.parametrize(
    "value",
    [
        Dec.parse("1"),
        USD1,
        Price.parse({"currency": "USD", "price": "1.25"}),
        Quantity.contracts(1),
    ],
)
def test_coercion_to_bool_is_refused(value: object) -> None:
    with pytest.raises(ValueCoercionError):
        bool(value)


def test_bool_is_not_an_int_for_money_or_quantity() -> None:
    with pytest.raises(ValueError):
        Money.of_minor("USD", True)
    with pytest.raises(QuantityError):
        Quantity.contracts(True)


def test_canonical_json_refuses_the_instances() -> None:
    for v in (USD1, Dec.parse("1"), FIX["xsp"], INSTANT_MIN):
        with pytest.raises(CanonicalJsonError):
            canonical_json(v)
    canonical_json(FIX["xsp"].to_canonical())


def test_fixtures_differ_in_settlement_time() -> None:
    assert FIX["xsp"].settlement_time == "PM"
    assert FIX["spxMonthly"].settlement_time == "AM"


def test_xsp_one_contract_at_1_25_is_usd_125() -> None:
    p = Price.parse({"currency": "USD", "price": "1.25"})
    assert notional(FIX["xsp"], Quantity.contracts(1), p).to_canonical() == {
        "amount": "125.00",
        "currency": "USD",
    }
    assert notional(FIX["testMult10"], Quantity.contracts(1), p).amount() == "12.50"


@pytest.mark.parametrize("key", ["multiplier", "settlement_time", "style", "settlement"])
def test_a_required_field_has_no_default(key: str) -> None:
    j = FIX["xsp"].to_canonical()
    del j[key]
    with pytest.raises(ContractIdError) as e:
        ContractId.parse(j)
    assert (e.value.field, e.value.reason) == (key, "MISSING")


def test_contract_of_needs_every_field() -> None:
    x = FIX["xsp"]
    with pytest.raises(TypeError):
        ContractId.of(  # pyright: ignore[reportCallIssue]
            underlying=x.underlying,
            root=x.root,
            expiry=x.expiry,
            strike=x.strike,
            right=x.right,
            style=x.style,
            settlement=x.settlement,
            settlement_time=x.settlement_time,
            tick_table=x.tick_table,
            broker_ids={},
        )


def test_the_tick_comes_from_the_table() -> None:
    p = Price.parse({"currency": "USD", "price": "1.2549"})
    xsp = REGISTRY.get(FIX["xsp"].tick_table)
    assert str(tick_for(xsp, p, "SIMPLE")) == "0.01"
    assert round_to_tick(xsp, p, "SIMPLE", mode=RoundingMode.HALF_EVEN).text() == "1.25"
    repointed = REGISTRY.get(TickTableRef("test-tick-0005", CalendarDate.parse("2026-12-09")))
    assert str(tick_for(repointed, p, "SIMPLE")) == "0.005"
    assert round_to_tick(repointed, p, "SIMPLE", mode=RoundingMode.HALF_EVEN).text() == "1.255"


minors = st.integers(min_value=-(MONEY_MAX_MINOR // 4), max_value=MONEY_MAX_MINOR // 4)


@given(minors, minors, minors)
def test_money_plus_is_associative_and_commutative(a: int, b: int, c: int) -> None:
    x, y, z = (Money.of_minor("USD", m) for m in (a, b, c))
    assert (x + y) + z == x + (y + z)
    assert x + y == y + x


@given(
    st.integers(min_value=-MONEY_MAX_MINOR, max_value=MONEY_MAX_MINOR),
    st.sampled_from(["USD", "EUR"]),
)
def test_money_round_trips_through_its_string(m: int, c: str) -> None:
    money = Money.of_minor(c, m)
    assert Money.parse(money.to_canonical()) == money
    assert Money.parse_amount(c, money.amount()).minor == m


decimals = st.builds(
    Dec.from_unscaled,
    st.integers(min_value=-(10**30), max_value=10**30),
    st.integers(min_value=0, max_value=20),
)


@given(decimals)
def test_dec_parse_of_to_string_is_identity(d: Dec) -> None:
    assert Dec.parse(d.to_string()) == d


@given(st.integers(min_value=INSTANT_MIN.epoch_micros, max_value=INSTANT_MAX.epoch_micros))
def test_instant_round_trips(us: int) -> None:
    i = Instant.from_epoch_micros(us)
    assert Instant.parse(str(i)) == i
    assert len(str(i)) == 27


@given(st.integers(min_value=0, max_value=253402300799999999))
def test_instant_agrees_with_datetime(us: int) -> None:
    import datetime  # the oracle only

    d = datetime.datetime(1970, 1, 1, tzinfo=datetime.UTC) + datetime.timedelta(microseconds=us)
    assert str(Instant.from_epoch_micros(us)) == d.strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def test_currency_unknown() -> None:
    with pytest.raises(CurrencyError):
        Money.of_minor("GBP", 1)
