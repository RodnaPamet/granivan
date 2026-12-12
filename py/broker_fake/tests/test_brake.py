"""The ported brake tests (granivan_core.testing.broker_brake, MIT, tradememory-protocol) on
both personalities of the fake broker. The mapping of all 45 source tests is in that
module's docstring."""

from __future__ import annotations

import pytest

from granivan_broker_fake.broker import PERSONALITIES
from granivan_broker_fake.harness import FakeHarness
from granivan_core.testing.broker_brake import BrakeCases


@pytest.fixture(params=PERSONALITIES)
def harness(request: pytest.FixtureRequest) -> FakeHarness:
    return FakeHarness(request.param)


class TestFakeBrokerBrake(BrakeCases):
    pass
