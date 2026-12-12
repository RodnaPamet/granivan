"""Step 1a (Step 0f's deferral): a record of the standard ``logging`` module (a third-party
library's) is written through the granivan logger, so it is redacted exactly as a field
of ``Logger.info`` is, a line that still hits the scanner is dropped and counted, and
nothing reaches stderr. Planted secrets are built from parts, so this file does not match
.secret-patterns itself."""

from __future__ import annotations

import json
import logging
from collections.abc import Iterator
from typing import Any

import pytest

from granivan_core.clock import FixedClock
from granivan_core.generated.log_line import LogLine
from granivan_core.instant import Instant
from granivan_core.log import (
    STDLIB_EVENT,
    Logger,
    LogLevel,
    Redactor,
    StdlibBridge,
    install_stdlib_bridge,
    stdlib_level,
)
from granivan_core.metrics import InMemoryMetrics

AT = Instant.parse("2026-12-10T16:00:00.000000Z")
ALPACA_LINE = "".join(["APCA_API_K", "EY_ID=PKFAKE0KEYID0EXAMPLE"])
ALPACA_VALUE = "PKFAKE0KEYID0EXAMPLE"
IBKR_ACCOUNT = "".join(["DU000", "0001"])


class _Sink:
    def __init__(self) -> None:
        self.lines: list[str] = []

    def write(self, line: str) -> None:
        self.lines.append(line)

    def parsed(self) -> list[dict[str, Any]]:
        return [json.loads(line) for line in self.lines]


def _logger(
    *, redactor: Redactor | None = None, known: tuple[str, ...] = (), level: LogLevel = "debug"
) -> tuple[Logger, _Sink, InMemoryMetrics]:
    sink = _Sink()
    metrics = InMemoryMetrics()
    log = Logger(
        clock=FixedClock(AT),
        sink=sink,
        process="worker-paper",
        binding="paper",
        level=level,
        known_secret_values=known,
        redactor=redactor,
        metrics=metrics,
    )
    return log, sink, metrics


@pytest.fixture
def library() -> Iterator[logging.Logger]:
    """A library's logger with the bridge as its only handler; restored afterwards."""
    lib = logging.getLogger("thirdparty.client")
    saved = (lib.handlers[:], lib.level, lib.propagate)
    yield lib
    lib.handlers[:], lib.level, lib.propagate = saved[0], saved[1], saved[2]


def _attach(lib: logging.Logger, log: Logger) -> None:
    lib.handlers[:] = [StdlibBridge(log)]
    lib.setLevel(logging.DEBUG)
    lib.propagate = False


def test_a_record_is_written_as_a_log_line_with_the_shared_fields(
    library: logging.Logger,
) -> None:
    log, sink, _ = _logger()
    _attach(library, log)
    library.info("connected to %s after %d tries", "gateway", 3)
    [line] = sink.parsed()
    LogLine.model_validate(line)
    assert line == {
        "ts": "2026-12-10T16:00:00.000000Z",
        "level": "info",
        "event": STDLIB_EVENT,
        "process": "worker-paper",
        "binding": "paper",
        "code": None,
        "job": None,
        "job_id": None,
        "attempt": None,
        "trace_id": None,
        "span_id": None,
        "fields": {"logger": "thirdparty.client", "message": "connected to gateway after 3 tries"},
    }


def test_a_secret_shaped_value_is_redacted_exactly_as_the_logger_redacts_it(
    library: logging.Logger,
) -> None:
    log, sink, _ = _logger(known=("U1234567",))
    _attach(library, log)
    library.warning("login %s", ALPACA_LINE)
    library.warning("account=%s", IBKR_ACCOUNT)
    library.warning("filled for U1234567")
    log.warn(STDLIB_EVENT, logger="thirdparty.client", message=f"login {ALPACA_LINE}")
    log.warn(STDLIB_EVENT, logger="thirdparty.client", message=f"account={IBKR_ACCOUNT}")
    log.warn(STDLIB_EVENT, logger="thirdparty.client", message="filled for U1234567")
    bridged, direct = sink.lines[:3], sink.lines[3:]
    assert bridged == direct
    assert [json.loads(x)["fields"]["message"] for x in bridged] == [
        "[REDACTED:alpaca-key-id]",
        "[REDACTED:ibkr-account-number]",
        "[REDACTED:known-value]",
    ]
    text = "\n".join(sink.lines)
    assert ALPACA_VALUE not in text
    assert IBKR_ACCOUNT not in text


def test_a_line_that_still_hits_is_dropped_and_counted(library: logging.Logger) -> None:
    log, sink, metrics = _logger(redactor=lambda line: line)
    _attach(library, log)
    library.error("login %s", ALPACA_LINE)
    [line] = sink.parsed()
    assert ALPACA_VALUE not in sink.lines[0]
    assert line["event"] == "log.line_dropped"
    assert line["level"] == "error"
    assert line["fields"] == {"dropped_event": STDLIB_EVENT, "rules": "alpaca-key-id"}
    assert log.dropped_lines == {"alpaca-key-id": 1}
    assert metrics.sum("log.lines_dropped", {"rule": "alpaca-key-id"}) == 1


def test_an_exception_writes_its_class_never_its_message_or_traceback(
    library: logging.Logger,
) -> None:
    log, sink, _ = _logger()
    _attach(library, log)

    class _PgError(Exception):
        sqlstate = "23505"

    try:
        raise _PgError(f"duplicate key ({IBKR_ACCOUNT})")
    except _PgError:
        library.exception("insert failed")
    [line] = sink.parsed()
    assert line["level"] == "error"
    assert line["code"] is None
    assert line["fields"] == {
        "logger": "thirdparty.client",
        "message": "insert failed",
        "error_class": "_PgError",
        "sqlstate": "23505",
    }
    assert "Traceback" not in sink.lines[0]
    assert IBKR_ACCOUNT not in sink.lines[0]


def test_levels_map_and_a_library_never_pages(library: logging.Logger) -> None:
    assert [stdlib_level(n) for n in (5, 10, 20, 30, 40, 50, 60)] == [
        "debug",
        "debug",
        "info",
        "warn",
        "error",
        "error",
        "error",
    ]
    log, sink, _ = _logger(level="warn")
    _attach(library, log)
    library.debug("d")
    library.info("i")
    library.critical("c")
    assert [(x["level"], x["fields"]["message"]) for x in sink.parsed()] == [("error", "c")]


def test_the_bridge_never_raises_and_never_writes_to_stderr(
    library: logging.Logger, capsys: pytest.CaptureFixture[str]
) -> None:
    class _Broken:
        def write(self, line: str) -> None:
            raise OSError("disk full")

    _attach(
        library,
        Logger(clock=FixedClock(AT), sink=_Broken(), process="p", binding=None, level="debug"),
    )
    library.warning("value %s")
    library.warning("value %d", "not a number")
    log, sink, _ = _logger()
    _attach(library, log)
    library.warning("value %d", "not a number")
    assert sink.parsed()[0]["fields"]["message"] == "[INVALID_VALUE]"
    assert capsys.readouterr().err == ""


def test_install_makes_the_bridge_the_only_root_handler_and_the_last_resort(
    capsys: pytest.CaptureFixture[str],
) -> None:
    root = logging.getLogger()
    saved = (root.handlers[:], root.level, logging.lastResort)
    try:
        log, sink, _ = _logger()
        bridge = install_stdlib_bridge(log, level="info")
        assert root.handlers == [bridge]
        assert root.level == logging.INFO
        assert logging.lastResort is bridge
        logging.getLogger("thirdparty.pool").debug("below the level")
        logging.getLogger("thirdparty.pool").warning("pool %s", ALPACA_LINE)
        orphan = logging.getLogger("thirdparty.orphan")
        orphan.propagate = False
        orphan.warning("no handler of its own")
        assert [x["fields"] for x in sink.parsed()] == [
            {"logger": "thirdparty.pool", "message": "[REDACTED:alpaca-key-id]"},
            {"logger": "thirdparty.orphan", "message": "no handler of its own"},
        ]
        assert capsys.readouterr().err == ""
    finally:
        root.handlers[:] = saved[0]
        root.setLevel(saved[1])
        logging.lastResort = saved[2]
        logging.getLogger("thirdparty.orphan").propagate = True
