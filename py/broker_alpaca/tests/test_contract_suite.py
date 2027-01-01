"""The broker contract's market-data suite against alpaca-read, replaying a cassette (G49:
no request leaves the process)."""

from __future__ import annotations

from pathlib import Path

import pytest

from granivan_broker_alpaca.testing import AlpacaReadHarness, load_cassette
from granivan_core.clock import FixedClock
from granivan_core.instant import Instant
from granivan_core.testing.broker_contract import MarketDataContractSuite

CASSETTE = Path(__file__).parent / "cassettes" / "contract_suite.json"
SPY_600_PUT = {
    "broker_ids": {"alpaca": "SPY261218P00600000"},
    "expiry": "2026-12-18",
    "multiplier": {"amount": "100.00", "currency": "USD"},
    "right": "PUT",
    "root": "SPY",
    "settlement": "PHYSICAL",
    "settlement_time": "PM",
    "strike": {"currency": "USD", "price": "600.000"},
    "style": "AMERICAN",
    "tick_table": {"effective_from": "2026-11-16", "name": "penny-all-prices"},
    "underlying": "SPY",
}


@pytest.fixture
def harness() -> AlpacaReadHarness:
    clock = FixedClock(Instant.parse("2026-12-14T15:31:05.000000Z"))
    return AlpacaReadHarness(clock, load_cassette(CASSETTE), dict(SPY_600_PUT))


class TestAlpacaReadMarketData(MarketDataContractSuite):
    pass
