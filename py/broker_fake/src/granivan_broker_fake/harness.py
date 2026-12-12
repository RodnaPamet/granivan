"""The contract suite's harness over the fake broker (granivan_core.testing.broker_contract).

In process: every connection is an InProcessTransport to one FakeBroker, so a test is fast
and still passes JSON text both ways; the control channel is a connection of its own.
"""

from __future__ import annotations

from granivan_broker_fake.broker import EXTENSION_PREFIX, FakeBroker, Personality
from granivan_core.mcp.broker import BrokerClient
from granivan_core.mcp.server import JsonObject
from granivan_core.mcp.transport import ClientTransport
from granivan_core.testing.broker_contract import FakeControl

# Each broker's own id for a test contract: an OSI symbol for Alpaca (MK-28) and a made-up
# integer for IBKR's contract id. Neither is checked beyond its presence.
_IBKR_CONID_BASE = 700_000_000


def fake_contract(strike: int, right: str = "PUT", *, underlying: str = "SPY") -> JsonObject:
    """A full ContractIdForm for SPY 2026-12-18 with both brokers' ids."""
    occ = f"{underlying}261218{right[0]}{strike * 1000:08d}"
    conid = _IBKR_CONID_BASE + strike * 10 + (0 if right == "CALL" else 1)
    return {
        "broker_ids": {"alpaca": occ, "ibkr": str(conid)},
        "expiry": "2026-12-18",
        "multiplier": {"amount": "100", "currency": "USD"},
        "right": right,
        "root": underlying,
        "settlement": "PHYSICAL",
        "settlement_time": "PM",
        "strike": {"currency": "USD", "price": str(strike)},
        "style": "AMERICAN",
        "tick_table": {"effective_from": "2026-01-01", "name": "penny-nickel"},
        "underlying": underlying,
    }


class FakeHarness:
    """A BrokerHarness over one in-process FakeBroker in control mode."""

    def __init__(self, personality: Personality) -> None:
        self.fake = FakeBroker(personality, control=True)
        self._control: FakeControl | None = None

    @property
    def personality(self) -> str:
        return self.fake.personality

    @property
    def account_ref(self) -> str:
        return str(self.fake.account["account_ref"])

    def contract(self, strike: int, right: str = "PUT") -> JsonObject:
        return fake_contract(strike, right)

    def transport(self) -> ClientTransport:
        return self.fake.transport()

    def control(self) -> FakeControl | None:
        if self._control is None:
            client = BrokerClient(
                self.fake.transport(),
                client_name="granivan-fake-control",
                extension_prefixes=(EXTENSION_PREFIX,),
            )
            self._control = FakeControl(client.start())
        return self._control
