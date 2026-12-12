"""T21 (Step 0f, spec 2.5.4): the Python logger does what T20 holds the TypeScript one to,
and writes the generated LogLine's field names. Planted secrets are built from parts, so
this file does not match .secret-patterns itself."""

from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any

import pytest

from granivan_core.clock import FixedClock
from granivan_core.errors import GranivanError
from granivan_core.generated.log_line import LogLine
from granivan_core.instant import Instant
from granivan_core.log import Logger, LogLevel, Redactor, error_fields, is_sensitive_key
from granivan_core.metrics import InMemoryMetrics, MetricName

AT = Instant.parse("2026-12-10T16:00:00.000000Z")
ALPACA_LINE = "".join(["APCA_API_K", "EY_ID=PKFAKE0KEYID0EXAMPLE"])
ALPACA_VALUE = "PKFAKE0KEYID0EXAMPLE"
IBKR_ACCOUNT = "".join(["DU000", "0001"])
PEM = "".join(["-----BEGIN PRIV", "ATE KEY-----"])
HEX_KEY = "".join(["0123456789abcdef0123456789abcdef", "0123456789abcdef0123456789abcdef"])


class _Sink:
    def __init__(self) -> None:
        self.lines: list[str] = []

    def write(self, line: str) -> None:
        self.lines.append(line)

    def parsed(self) -> list[dict[str, Any]]:
        return [json.loads(line) for line in self.lines]


def _logger(
    *,
    known: tuple[str, ...] = (),
    redactor: Redactor | None = None,
    level: LogLevel = "debug",
) -> tuple[Logger, _Sink]:
    sink = _Sink()
    log = Logger(
        clock=FixedClock(AT),
        sink=sink,
        process="worker-paper",
        binding="paper",
        level=level,
        known_secret_values=known,
        redactor=redactor,
    )
    return log, sink


def test_planted_secrets_are_redacted_and_absent_from_the_sink() -> None:
    log, sink = _logger()
    log.info(
        "test.redaction",
        note=ALPACA_LINE,
        IBKR_ACCOUNT_ID=IBKR_ACCOUNT,
        accountId=IBKR_ACCOUNT,
        blob=PEM,
        material=f'signing_key = "{HEX_KEY}"',
        private_key=HEX_KEY,
    )
    assert sink.parsed()[0]["fields"] == {
        "note": "[REDACTED:alpaca-key-id]",
        "IBKR_ACCOUNT_ID": "[REDACTED]",
        "accountId": "[REDACTED:ibkr-account-number]",
        "blob": "[REDACTED:pem-private-key]",
        "material": "[REDACTED:ed25519-private-key-hex]",
        "private_key": "[REDACTED]",
    }
    text = "\n".join(sink.lines)
    for secret in (ALPACA_VALUE, IBKR_ACCOUNT, HEX_KEY, "BEGIN PRIV"):
        assert secret not in text


@pytest.mark.parametrize(
    ("key", "expected"),
    [
        ("password", True),
        ("dbPassword", True),
        ("client_secret", True),
        ("refresh_token", True),
        ("Authorization", True),
        ("cookie", True),
        ("seed", True),
        ("ApiKey", True),
        ("private_key", True),
        ("broker_account_number", True),
        ("acct", True),
        ("ALPACA_ACCOUNT_NUMBER", True),
        ("IBKR_ACCOUNT_ID", True),
        ("accountCode", True),
        ("password_file", False),
        ("public_key", False),
        ("secret_sha256", False),
        ("account_id", False),
        ("accountName", False),
        ("tokens", False),
        ("note", False),
        ("isin", False),
    ],
)
def test_sensitive_keys_match_typescript(key: str, expected: bool) -> None:
    assert is_sensitive_key(key) is expected


def test_known_values_under_unrelated_keys_and_inside_text() -> None:
    log, sink = _logger(known=("U1234567",))
    log.info(
        "test.known",
        note="U1234567",
        text="account U1234567 filled",
        hidden="U123\u200b4567",
        other="U7654321",
    )
    assert sink.parsed()[0]["fields"] == {
        "note": "[REDACTED:known-value]",
        "text": "[REDACTED:known-value]",
        "hidden": "[REDACTED:known-value]",
        "other": "U7654321",
    }
    log.child(job="sample-daily-seal", job_id="run-U1234567").info("test.job")
    assert sink.parsed()[1]["job_id"] == "[REDACTED:known-value]"


def test_without_known_values_the_value_is_not_redacted() -> None:
    log, sink = _logger()
    log.info("test.known", note="U1234567")
    assert sink.parsed()[0]["fields"] == {"note": "U1234567"}


def test_a_short_known_value_is_config_refused() -> None:
    with pytest.raises(GranivanError) as caught:
        _logger(known=("U12",))
    assert caught.value.code == "CONFIG_REFUSED"
    assert "U12" not in str(caught.value)


def test_an_isin_is_not_redacted() -> None:
    log, sink = _logger()
    log.info("test.isin", isin="US0378331005", note="bought US0378331005")
    assert sink.parsed()[0]["fields"] == {"isin": "US0378331005", "note": "bought US0378331005"}


def test_a_redactor_that_passes_everything_through_still_drops_the_line() -> None:
    log, sink = _logger(redactor=lambda line: line)
    log.warn("test.leak", note=ALPACA_LINE, private_key=HEX_KEY)
    assert len(sink.lines) == 1
    assert ALPACA_VALUE not in sink.lines[0]
    assert HEX_KEY not in sink.lines[0]
    line = sink.parsed()[0]
    assert line["event"] == "log.line_dropped"
    assert line["fields"] == {
        "dropped_event": "test.leak",
        "rules": "alpaca-key-id,ed25519-private-key-hex",
    }
    assert log.dropped_lines == {"alpaca-key-id": 1, "ed25519-private-key-hex": 1}


def test_a_dropped_line_counts_log_lines_dropped_per_rule_and_a_raising_sink_is_ignored() -> None:
    metrics = InMemoryMetrics()
    sink = _Sink()
    log = Logger(
        clock=FixedClock(AT),
        sink=sink,
        process="worker-paper",
        binding="paper",
        level="debug",
        redactor=lambda line: line,
        metrics=metrics,
    )
    log.child(job="x").warn("test.leak", note=ALPACA_LINE, private_key=HEX_KEY)
    assert [(r.name, dict(r.labels), r.value) for r in metrics.records] == [
        ("log.lines_dropped", {"rule": "alpaca-key-id"}, 1),
        ("log.lines_dropped", {"rule": "ed25519-private-key-hex"}, 1),
    ]

    class _Raising:
        def counter(self, name: MetricName, value: int, labels: Mapping[str, str]) -> None:
            raise RuntimeError("store down")

        histogram = gauge = counter

    sink2 = _Sink()
    Logger(
        clock=FixedClock(AT),
        sink=sink2,
        process="p",
        binding=None,
        level="debug",
        redactor=lambda line: line,
        metrics=_Raising(),
    ).warn("test.leak", note=ALPACA_LINE)
    assert sink2.parsed()[0]["event"] == "log.line_dropped"


def test_every_line_has_the_generated_logline_fields_in_order() -> None:
    log, sink = _logger(redactor=lambda line: line)
    log.debug("test.a")
    log.info("test.b", n=3, ok=True, none=None, s="x")
    log.warn("test.c", note=ALPACA_LINE)
    log.error("test.d", "CONFIG_REFUSED", **error_fields(TypeError("boom")))
    log.page("test.e", "LEDGER_UNWRITABLE")
    log.child(job="j", job_id="k", attempt=2, trace_id="t", span_id="s", fields={"a": 1}).info(
        "test.f"
    )
    assert len(sink.lines) == 6
    for line in sink.parsed():
        assert list(line) == list(LogLine.model_fields)
        LogLine.model_validate(line)


def test_the_bytes_of_one_line_match_the_typescript_logger() -> None:
    log, sink = _logger()
    log.error("test.order", "CONFIG_REFUSED", a=1)
    assert sink.lines[0] == (
        '{"ts":"2026-12-10T16:00:00.000000Z","level":"error","event":"test.order",'
        '"process":"worker-paper","binding":"paper","code":"CONFIG_REFUSED","job":null,'
        '"job_id":null,"attempt":null,"trace_id":null,"span_id":null,"fields":{"a":1}}'
    )


def test_invalid_events_values_and_levels() -> None:
    log, sink = _logger(level="info")
    log.debug("test.hidden")
    log.info("Something happened")
    log.info("test.values", f=1.5, big=2**60, o={"a": 1})  # pyright: ignore[reportArgumentType]
    parsed = sink.parsed()
    assert [p["event"] for p in parsed] == ["log.event_invalid", "test.values"]
    assert parsed[1]["fields"] == {
        "f": "[INVALID_VALUE]",
        "big": "[INVALID_VALUE]",
        "o": "[INVALID_VALUE]",
    }


def test_logging_never_raises() -> None:
    class _Broken:
        def write(self, line: str) -> None:
            raise OSError("disk full")

    class _BadClock:
        def now(self) -> Instant:
            raise RuntimeError("clock")

        def monotonic_ns(self) -> int:
            return 0

    Logger(clock=FixedClock(AT), sink=_Broken(), process="p", binding=None, level="debug").info(
        "test.a"
    )
    sink = _Sink()
    Logger(clock=_BadClock(), sink=sink, process="p", binding=None, level="debug").info("test.b")
    assert sink.parsed()[0]["event"] == "log.line_failed"
    assert sink.parsed()[0]["fields"] == {"dropped_event": "test.b"}


def test_error_fields_never_carry_the_message() -> None:
    class _PgError(Exception):
        sqlstate = "23505"

    fields = error_fields(_PgError(f"duplicate key ({IBKR_ACCOUNT})"))
    assert fields == {"error_class": "_PgError", "sqlstate": "23505"}
