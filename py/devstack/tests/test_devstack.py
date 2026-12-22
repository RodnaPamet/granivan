"""The dev stack's own services (Step 1a2): the recorded day, the replay clock service,
the fake model servers and the seed command, each on loopback."""

from __future__ import annotations

import json
import threading
from collections.abc import Callable, Iterator
from http.server import ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest
from repo_files import REPO_ROOT, repo_files

from granivan_broker_fake.broker import FakeBroker
from granivan_core.clock import FixedClock, ReplayClock, SteppingClock
from granivan_core.instant import CalendarDate, Instant
from granivan_core.mcp.transport import TcpServer
from granivan_core.replay_clock import ReplayClockSource
from granivan_devstack import model_fixtures, replay_clock_service, seed
from granivan_devstack.day import DayFileError, load_day, parse_day
from granivan_devstack.smoke import http_call

DAYS = sorted(
    REPO_ROOT / f for f in repo_files() if f.startswith("deploy/dev/days/") and f.endswith(".json")
)
FIXTURES = REPO_ROOT / "deploy/dev/fixtures"


def running(server: ThreadingHTTPServer) -> Iterator[int]:
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield server.server_address[1]
    server.shutdown()
    server.server_close()


# ---- the recorded day -----------------------------------------------------------------


def test_at_least_one_recorded_day_is_committed() -> None:
    assert [p.name for p in DAYS] != []


@pytest.mark.parametrize("path", DAYS, ids=lambda p: p.name)
def test_a_recorded_day_states_its_source_and_class_and_fits_the_fake(path: Path) -> None:
    day = load_day(path)
    assert day.header["vendor_bytes"] is False
    assert day.header["licence_class"] in ("OWN", "PUBLIC")
    assert path.name == f"{day.day.to_canonical()}.json"
    opens, _ = day.open_and_close()
    assert day.start.epoch_micros < opens.epoch_micros  # the replay starts before the open
    fake = FakeBroker("alpaca", control=True)
    assert fake._seed(day.seed) == {"seeded": True}  # pyright: ignore[reportPrivateUsage]


def _day(**over: object) -> str:
    doc = json.loads(DAYS[0].read_text("utf-8"))
    doc["header"].update(over)
    return json.dumps(doc)


@pytest.mark.parametrize(
    "header",
    [
        {"vendor_bytes": True},
        {"licence_class": "ALPACA_MSA"},
        {"licence_class": "IBKR"},
        {"source": ""},
    ],
)
def test_a_day_with_vendor_bytes_or_another_class_or_no_source_is_refused(
    header: dict[str, object],
) -> None:
    with pytest.raises(DayFileError):
        parse_day(_day(**header))


def _with_table(edit: Callable[[dict[str, Any]], None]) -> str:
    doc = json.loads(DAYS[0].read_text("utf-8"))
    edit(doc["session_table"])
    return json.dumps(doc)


def test_the_committed_day_holds_its_session_in_its_session_table() -> None:
    day = parse_day(DAYS[0].read_text("utf-8"))
    assert day.session_table is not None
    found = day.session_table.session(day.day)
    assert found.kind == "OPEN"
    assert found.day is not None
    assert found.day.expiries == frozenset()  # the day's SPY expiry is 2026-12-18


def _shift_open(t: dict[str, Any]) -> None:
    t["sessions"][0]["open"] = "2026-12-14T14:31:00.000000Z"


def _drop_day(t: dict[str, Any]) -> None:
    t["sessions"] = t["sessions"][1:]


def _not_public(t: dict[str, Any]) -> None:
    t["licence"] = "OWN"


def _out_of_order(t: dict[str, Any]) -> None:
    t["sessions"] = list(reversed(t["sessions"]))


@pytest.mark.parametrize("edit", [_shift_open, _drop_day, _not_public, _out_of_order])
def test_a_session_table_that_disagrees_with_the_day_or_is_refused_by_its_reader_is_refused(
    edit: Callable[[dict[str, Any]], None],
) -> None:
    with pytest.raises(DayFileError):
        parse_day(_with_table(edit))


def test_a_day_without_a_session_table_still_loads() -> None:
    doc = json.loads(DAYS[0].read_text("utf-8"))
    del doc["session_table"]
    assert parse_day(json.dumps(doc)).session_table is None


# ---- the replay clock service -----------------------------------------------------------


@pytest.fixture
def replay() -> Iterator[tuple[replay_clock_service.Replay, SteppingClock, int]]:
    mono = SteppingClock(Instant.parse("2000-01-01T00:00:00.000000Z"), 0)
    r = replay_clock_service.Replay(
        CalendarDate.parse("2026-12-14"),
        Instant.parse("2026-12-14T14:00:00.000000Z"),
        60,
        clock=mono,
    )
    for port in running(replay_clock_service.serve(r, "127.0.0.1", 0)):
        yield r, mono, port


def test_the_service_replays_at_its_rate_and_a_reader_follows_it(
    replay: tuple[replay_clock_service.Replay, SteppingClock, int],
) -> None:
    _, mono, port = replay
    source = ReplayClockSource("127.0.0.1", port, poll_interval_ms=1000, timeout_ms=2000)
    assert source.read().at == Instant.parse("2026-12-14T14:00:00.000000Z")
    mono.advance(30_000_000)  # 30 real seconds are 30 replayed minutes
    assert source.read().at == Instant.parse("2026-12-14T14:30:00.000000Z")


def test_advance_jumps_forward_and_never_back(
    replay: tuple[replay_clock_service.Replay, SteppingClock, int],
) -> None:
    _, _, port = replay
    later = "2026-12-14T14:31:00.000000Z"
    status, body = http_call("127.0.0.1", port, "POST", "/v1/advance", {"to": later})
    assert (status, json.loads(body)["at"]) == (200, later)
    back = {"to": "2026-12-14T14:00:00.000000Z"}
    assert http_call("127.0.0.1", port, "POST", "/v1/advance", back)[0] == 409
    assert http_call("127.0.0.1", port, "POST", "/v1/advance", {"to": "today"})[0] == 400
    assert http_call("127.0.0.1", port, "GET", "/v1/else")[0] == 404


# ---- the fake model servers -------------------------------------------------------------


@pytest.mark.parametrize("name", model_fixtures.NAMES)
def test_a_fake_model_answers_its_fixture_and_refuses_any_request_without_one(
    name: str,
) -> None:
    fixtures = model_fixtures.load_fixtures(FIXTURES / name)
    assert fixtures != {}
    server = model_fixtures.FixtureServer(name, fixtures)
    fixture = json.loads(sorted((FIXTURES / name).glob("*.json"))[0].read_text("utf-8"))
    req = fixture["request"]
    for port in running(model_fixtures.serve(server, "127.0.0.1", 0)):
        status, body = http_call("127.0.0.1", port, req["method"], req["path"], req["body"])
        assert (status, json.loads(body)) == (200, fixture["response"]["body"])
        # The same body with one value changed, another path, and no body: each refused.
        changed = json.loads(json.dumps(req["body"]))
        changed[next(iter(changed))] = "something else"
        for method, path, body_in in (
            (req["method"], req["path"], changed),
            (req["method"], "/v1/other", req["body"]),
            ("GET", req["path"], None),
        ):
            status, body = http_call("127.0.0.1", port, method, path, body_in)
            assert status == 404
            assert json.loads(body)["error"]["type"] == "no_fixture"
    assert server.refused == 3


def test_key_order_and_spacing_do_not_change_the_match() -> None:
    a = model_fixtures.request_key("POST", "/p", {"a": 1, "b": [1, 2]})
    assert a == model_fixtures.request_key("POST", "/p", json.loads('{ "b": [1,2], "a": 1 }'))
    assert a != model_fixtures.request_key("POST", "/p", {"a": 1, "b": [2, 1]})


def test_a_malformed_fixture_or_two_for_one_request_stops_the_server(tmp_path: Path) -> None:
    (tmp_path / "a.json").write_text('{"request": {}, "response": {}}')
    with pytest.raises(model_fixtures.FixtureError):
        model_fixtures.load_fixtures(tmp_path)
    one = '{"request": {"method": "POST", "path": "/p", "body": 1}, '
    one += '"response": {"status": 200, "body": 2}}'
    (tmp_path / "a.json").write_text(one)
    (tmp_path / "b.json").write_text(one)
    with pytest.raises(model_fixtures.FixtureError):
        model_fixtures.load_fixtures(tmp_path)


# ---- the seed command -------------------------------------------------------------------


def test_seed_loads_the_day_into_a_fake_broker_over_tcp() -> None:
    at = Instant.parse("2026-12-14T14:00:00.000000Z")
    fake = FakeBroker("ibkr", clock=ReplayClock(at, 60, monotonic=FixedClock(at)), control=True)
    tcp = TcpServer("127.0.0.1", 0)
    thread = threading.Thread(
        target=tcp.serve, args=(fake.handle_line, fake.server.new_session), daemon=True
    )
    thread.start()
    try:
        day = load_day(DAYS[0])
        assert seed.seed_broker("127.0.0.1", tcp.port, day) == "paper-dev-1"
        assert len(fake.chain) == len(day.seed["chain"])  # type: ignore[arg-type]
        assert len(fake.positions) == 2
    finally:
        tcp.close()
        thread.join(timeout=5)
