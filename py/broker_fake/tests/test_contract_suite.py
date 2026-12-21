"""The broker contract suite and the fault suite on both personalities of the fake broker,
as a client over MCP (in process: JSON text both ways, the same gates as over a pipe)."""

from __future__ import annotations

import pytest

from granivan_broker_fake.broker import PERSONALITIES
from granivan_broker_fake.harness import FakeHarness
from granivan_core.testing.broker_contract import (
    BrokerContractSuite,
    FakeBrokerFaultSuite,
    MarketDataContractSuite,
)


@pytest.fixture(params=PERSONALITIES)
def harness(request: pytest.FixtureRequest) -> FakeHarness:
    return FakeHarness(request.param)


class TestFakeBrokerContract(BrokerContractSuite):
    pass


class TestFakeBrokerFaults(FakeBrokerFaultSuite):
    pass


class TestFakeBrokerMarketData(MarketDataContractSuite):
    pass
