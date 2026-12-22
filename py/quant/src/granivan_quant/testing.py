"""Test support: a Snapshot v0 built from stated quotes and a session-table document.

Used by py/quant's tests only, the way granivan_core.testing serves py/core's. The calendar
comes from the document through granivan_core.session_table, as the worker reads it; the
quotes are test values, not market data. Every market field carries the free plan's tags
(src alpaca, feed alpaca_indicative, licence ALPACA_MSA, quality indicative, plumbing-only).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import cast

from granivan_core.generated.snapshot import Snapshot
from granivan_core.instant import CalendarDate
from granivan_core.session_table import session_table_from_document
from granivan_quant.ids import snapshot_id

WINDOW_DAYS = 7
TAGS: dict[str, object] = {
    "src": "alpaca",
    "feed": "alpaca_indicative",
    "licence": "ALPACA_MSA",
    "quality": "indicative",
    "plumbing_only": True,
}


def spy_contract(expiry: str, strike: str, right: str = "PUT") -> dict[str, object]:
    """A SPY ContractId as alpaca-read writes it (py/broker_alpaca contract_specs)."""
    whole, _, frac = strike.partition(".")
    thousandths = int(whole) * 1000 + int((frac + "000")[:3])
    symbol = f"SPY{expiry[2:4]}{expiry[5:7]}{expiry[8:10]}{right[0]}{thousandths:08d}"
    return {
        "broker_ids": {"alpaca": symbol},
        "expiry": expiry,
        "multiplier": {"amount": "100.00", "currency": "USD"},
        "right": right,
        "root": "SPY",
        "settlement": "PHYSICAL",
        "settlement_time": "PM",
        "strike": {"currency": "USD", "price": f"{whole}.{(frac + '000')[:3]}"},
        "style": "AMERICAN",
        "tick_table": {"effective_from": "2026-11-16", "name": "penny-all-prices"},
        "underlying": "SPY",
    }


@dataclass(frozen=True)
class Put:
    expiry: str
    strike: str
    bid: str | None
    ask: str | None
    delta: str | None


@dataclass
class SnapshotSpec:
    as_of: str
    entry_date: str
    table: Mapping[str, object]
    puts: Sequence[Put]
    underlying_bid: str | None = "602.38"
    underlying_ask: str | None = "602.42"
    held: Sequence[dict[str, object]] = field(default_factory=lambda: [])
    working: Sequence[dict[str, object]] = field(default_factory=lambda: [])
    ex_dividend: list[dict[str, object]] | None = None


def _own(as_of: str) -> dict[str, object]:
    return {
        "src": "reconciler",
        "feed": "reconciled_state",
        "licence": "OWN",
        "quality": "ok",
        "plumbing_only": False,
        "event_time": as_of,
        "receipt_time": as_of,
    }


def _chain_entry(p: Put, as_of: str) -> dict[str, object]:
    return {
        "contract": spy_contract(p.expiry, p.strike),
        "currency": "USD",
        "bid": p.bid,
        "ask": p.ask,
        "bid_size": None if p.bid is None else "10",
        "ask_size": None if p.ask is None else "10",
        "quote_time": as_of,
        **TAGS,
        "receipt_time": as_of,
        "delta": p.delta,
        "implied_volatility": None,
    }


def build_snapshot(spec: SnapshotSpec) -> dict[str, object]:
    """A schema-valid Snapshot v0 (checked against the generated model before it returns)."""
    reader = session_table_from_document(spec.table)
    entry = CalendarDate.parse(spec.entry_date)
    window_to = entry.plus_days(WINDOW_DAYS)
    rows = cast(list[dict[str, object]], spec.table["sessions"])
    sessions = [
        r
        for r in rows
        if entry.compare(CalendarDate.parse(r["date"])) <= 0
        and CalendarDate.parse(r["date"]).compare(window_to) <= 0
    ]
    if spec.ex_dividend is None:
        found = reader.ex_dividend_dates("SPY", entry, window_to)
        ex_dividend: list[dict[str, object]] = []
        if found.kind == "COVERED" and found.covered_from and found.covered_to:
            ex_dividend.append(
                {
                    "underlying": "SPY",
                    "covered_from": str(found.covered_from),
                    "covered_to": str(found.covered_to),
                    "dates": [str(d) for d in found.dates],
                }
            )
    else:
        ex_dividend = spec.ex_dividend
    expiries = sorted({p.expiry for p in spec.puts})
    chain = [
        {
            "underlying": "SPY",
            "expiry": e,
            "as_of": spec.as_of,
            "entries": [_chain_entry(p, spec.as_of) for p in spec.puts if p.expiry == e],
        }
        for e in expiries
    ]
    snapshot: dict[str, object] = {
        "schema_version": 1,
        "as_of": spec.as_of,
        "binding": "paper",
        "account_alias": "paper-main",
        "entry_date": spec.entry_date,
        "strategy_instances": ["spy-put-credit-skeleton"],
        "session_table_hash": reader.table_hash,
        "decision_grade": False,
        "plumbing_only": True,
        "account": {
            "value": {
                "currency": "USD",
                "cash": {"amount": "25000.00", "currency": "USD"},
                "net_liquidation": {"amount": "25075.00", "currency": "USD"},
                "options_buying_power": {"amount": "12500.00", "currency": "USD"},
            },
            **_own(spec.as_of),
        },
        "positions": {
            "records": [
                {
                    "contract": c,
                    "quantity": "-1",
                    "average_price": {"currency": "USD", "price": "1.00"},
                }
                for c in spec.held
            ],
            **_own(spec.as_of),
        },
        "open_orders": {
            "records": [
                {
                    "client_order_id": f"test-order-{i}",
                    "status": "ACCEPTED",
                    "quantity": "1",
                    "legs": [
                        {
                            "contract": c,
                            "side": "SELL",
                            "ratio": 1,
                            "position_intent": "OPEN",
                        }
                    ],
                }
                for i, c in enumerate(spec.working)
            ],
            **_own(spec.as_of),
        },
        "underlying": {
            "symbol": "SPY",
            "currency": "USD",
            "bid": spec.underlying_bid,
            "ask": spec.underlying_ask,
            "bid_size": "100",
            "ask_size": "100",
            "quote_time": spec.as_of,
            **TAGS,
            "receipt_time": spec.as_of,
        },
        "chain": chain,
        "calendar": {
            "table_hash": reader.table_hash,
            "covered_from": str(reader.covered_from),
            "covered_to": str(reader.covered_to),
            "window_from": spec.entry_date,
            "window_to": str(window_to),
            "sessions": sessions,
            "ex_dividend": ex_dividend,
            "src": "session_table",
            "feed": "session_table",
            "licence": "PUBLIC",
            "quality": "ok",
            "plumbing_only": False,
            "event_time": str(reader.generated_at),
            "receipt_time": spec.as_of,
        },
    }
    Snapshot.model_validate(snapshot)
    return snapshot


def request_for(
    snapshot: dict[str, object], pin: dict[str, str], fee_row: dict[str, object]
) -> dict[str, object]:
    return {
        "schema_version": 1,
        "function": "skeleton.analyze",
        "strategy": pin,
        "snapshot_id": snapshot_id(snapshot),
        "snapshot": snapshot,
        "fee_row": fee_row,
    }


IB36_FEE_ROW: dict[str, object] = {
    "venue": "ibkr",
    "source": "IB-36",
    "per_contract": {"amount": "0.65", "currency": "USD"},
    "per_order_minimum": {"amount": "1.00", "currency": "USD"},
}
