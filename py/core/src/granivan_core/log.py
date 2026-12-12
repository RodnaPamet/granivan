"""The logger (Step 0f, spec 2.5.4); twin of packages/core/src/observability/log.ts and
redact.ts.

One JSON object per line, validated as the generated ``LogLine`` (so the field names are
the TypeScript logger's by construction). ``ts`` comes from the injected ``Clock``: this
module does not use ``logging.LogRecord``, whose ``created`` reads the wall clock (G3).

Per call: build the line, redact ``fields``, ``job`` and ``job_id`` (a key that names a
secret -> "[REDACTED]"; a value a rule of .secret-patterns fires on ->
"[REDACTED:<rule ids>]"; a value holding a known secret value -> "[REDACTED:known-value]"),
serialise, and scan the whole line with ``egress_scan.scan``. A line that still fires is
dropped, ``dropped_lines[rule]`` and the ``log.lines_dropped{rule}`` metric are counted
once per rule id, and a fixed replacement line with the event name and the rule ids is
written instead. Logging never raises; ``Logger(...)`` raises CONFIG_REFUSED for a known
value shorter than five characters.

Metrics and traces are ``metrics.py`` and ``trace.py`` (Step 1a). ``StdlibBridge`` is a
``logging.Handler`` that routes the standard ``logging`` module's records (third-party
libraries) through a ``Logger``, so they are redacted, scanned and written as log lines
like any other; ``install_stdlib_bridge`` makes it the root logger's only handler.
"""

from __future__ import annotations

import json
import logging
import re
from collections import Counter
from collections.abc import Callable, Mapping
from typing import Final, Literal, Protocol, get_args, override

from granivan_core.binding_token import Binding
from granivan_core.clock import Clock
from granivan_core.egress_scan import normalise_for_scan, scan
from granivan_core.errors import ErrorCodeLiteral, GranivanError
from granivan_core.generated.log_line import LogLine
from granivan_core.metrics import NOOP_METRICS, MetricSink

LogLevel = Literal["debug", "info", "warn", "error", "page"]
FieldValue = str | int | bool | None

LOG_LEVELS: Final[tuple[LogLevel, ...]] = ("debug", "info", "warn", "error", "page")
EVENT_NAME_MAX_LENGTH: Final = 80
INVALID_EVENT: Final = "log.event_invalid"
DROPPED_EVENT: Final = "log.line_dropped"
FAILED_EVENT: Final = "log.line_failed"
INVALID_VALUE: Final = "[INVALID_VALUE]"
MIN_KNOWN_SECRET_LENGTH: Final = 5
REDACTED: Final = "[REDACTED]"
REDACTED_KNOWN_VALUE: Final = "[REDACTED:known-value]"

_EVENT_NAME: Final = re.compile(r"[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)*", re.ASCII)
_RANK: Final[dict[LogLevel, int]] = {"debug": 0, "info": 1, "warn": 2, "error": 3, "page": 4}
_SAFE_INTEGER: Final = 2**53 - 1
_CODES: Final[frozenset[str]] = frozenset(get_args(ErrorCodeLiteral))

_SECRET_WORDS: Final = frozenset(
    {
        "password",
        "passwd",
        "pwd",
        "passphrase",
        "secret",
        "token",
        "credential",
        "credentials",
        "cookie",
        "authorization",
        "seed",
        "apikey",
        "privatekey",
    }
)
_SECRET_PAIRS: Final = frozenset(
    {
        "api key",
        "private key",
        "signing key",
        "secret key",
        "access key",
        "auth key",
        "session key",
    }
)
_ACCOUNT_NUMBER_WORDS: Final = frozenset({"number", "no", "num", "code"})
_BROKER_WORDS: Final = frozenset({"ibkr", "ib", "ibc", "tws", "alpaca", "apca", "broker"})
_DESCRIBING_WORDS: Final = frozenset(
    {
        "id",
        "ids",
        "kid",
        "count",
        "hash",
        "digest",
        "sha256",
        "fingerprint",
        "fpr",
        "len",
        "length",
        "file",
        "path",
        "name",
        "type",
        "kind",
        "version",
        "expiry",
        "expires",
        "ttl",
        "pub",
        "public",
        "commitment",
        "present",
        "configured",
    }
)


class LineSink(Protocol):
    def write(self, line: str) -> None: ...


Redactor = Callable[[dict[str, object]], dict[str, object]]


def key_words(key: str) -> list[str]:
    """The words of a key: snake_case, kebab-case, dotted and camelCase split, lower-cased."""
    spaced = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", key)
    spaced = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1_\2", spaced)
    return [w for w in re.split(r"[^a-z0-9]+", spaced.lower()) if w]


def is_sensitive_key(key: str) -> bool:
    """The key's name says its value is a secret or an account number (rule 1)."""
    words = key_words(normalise_for_scan(key))
    if not words:
        return False
    account = (
        "acct" in words
        or words == ["account"]
        or any(
            w == "account"
            and (
                (i + 1 < len(words) and words[i + 1] in _ACCOUNT_NUMBER_WORDS)
                or any(b in _BROKER_WORDS for b in words[:i])
            )
            for i, w in enumerate(words)
        )
    )
    if account:
        return True
    secret = any(w in _SECRET_WORDS for w in words) or any(
        f"{w} {words[i + 1]}" in _SECRET_PAIRS for i, w in enumerate(words[:-1])
    )
    if not secret:
        return False
    return not (words[-1] in _DESCRIBING_WORDS or words[0] in ("public", "pub"))


def _value_text(value: FieldValue) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def redact_value(key: str, value: FieldValue, known: tuple[str, ...]) -> FieldValue:
    """The first of rules 1, 2 and 3 that applies to the value, or the value unchanged."""
    if value is None:
        return None
    if is_sensitive_key(key):
        return REDACTED
    ids = scan({key: value})
    if ids:
        return f"[REDACTED:{','.join(ids)}]"
    if known:
        text = normalise_for_scan(_value_text(value))
        if any(k in text for k in known):
            return REDACTED_KNOWN_VALUE
    return value


def _checked_known(values: tuple[str, ...]) -> tuple[str, ...]:
    out: list[str] = []
    for v in values:
        n = normalise_for_scan(v)
        if len(n) < MIN_KNOWN_SECRET_LENGTH:
            raise GranivanError(
                "CONFIG_REFUSED",
                f"a known secret value must be at least {MIN_KNOWN_SECRET_LENGTH} characters",
            )
        out.append(n)
    return tuple(out)


def create_redactor(known_secret_values: tuple[str, ...] = ()) -> Redactor:
    known = _checked_known(known_secret_values)

    def redact(line: dict[str, object]) -> dict[str, object]:
        fields = line["fields"]
        assert isinstance(fields, dict)  # noqa: S101 - built by this module
        out = dict(line)
        out["fields"] = {
            str(k): redact_value(str(k), _field_value(v), known)  # pyright: ignore[reportUnknownArgumentType]
            for k, v in fields.items()  # pyright: ignore[reportUnknownVariableType]
        }
        for key in ("job", "job_id"):
            v = redact_value(key, _field_value(line[key]), known)
            out[key] = None if v is None else _value_text(v)
        return out

    return redact


def _field_value(v: object) -> FieldValue:
    if v is None or isinstance(v, (str, bool)):
        return v
    if isinstance(v, int) and -_SAFE_INTEGER <= v <= _SAFE_INTEGER:
        return v
    return INVALID_VALUE


def _text_or_none(v: object) -> str | None:
    return v if isinstance(v, str) else None


def _int_or_none(v: object) -> int | None:
    if isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= _SAFE_INTEGER:
        return v
    return None


def is_event_name(name: object) -> bool:
    return (
        isinstance(name, str)
        and len(name) <= EVENT_NAME_MAX_LENGTH
        and _EVENT_NAME.fullmatch(name) is not None
    )


def error_fields(err: object) -> dict[str, str | None]:
    """The class name and SQLSTATE of an error, never its message."""
    name = type(err).__name__
    error_class = name if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", name) else "unknown"
    sqlstate: str | None = None
    for attr in ("sqlstate", "pgcode", "code"):
        v = getattr(err, attr, None)
        if isinstance(v, str) and re.fullmatch(r"[0-9A-Z]{5}", v):
            sqlstate = v
            break
    return {"error_class": error_class, "sqlstate": sqlstate}


class _Bound:
    __slots__ = ("attempt", "fields", "job", "job_id", "span_id", "trace_id")

    def __init__(
        self,
        job: str | None = None,
        job_id: str | None = None,
        attempt: int | None = None,
        trace_id: str | None = None,
        span_id: str | None = None,
        fields: Mapping[str, FieldValue] | None = None,
    ) -> None:
        self.job = job
        self.job_id = job_id
        self.attempt = attempt
        self.trace_id = trace_id
        self.span_id = span_id
        self.fields: dict[str, FieldValue] = dict(fields or {})


class _Shared:
    """What a logger and its children share: options, the redactor and the drop counter."""

    def __init__(
        self,
        clock: Clock,
        sink: LineSink,
        process: str,
        binding: Binding | None,
        level: LogLevel,
        redactor: Redactor,
        metrics: MetricSink,
    ) -> None:
        self.clock = clock
        self.sink = sink
        self.process = process
        self.binding: Binding | None = binding
        self.threshold = _RANK[level]
        self.redactor = redactor
        self.metrics = metrics
        self.dropped_lines: Counter[str] = Counter()


class Logger:
    """Write with ``info(event, **fields)``; ``error`` and ``page`` take a code first.

    ``metrics`` receives ``log.lines_dropped{rule}``; it is the no-op sink when omitted,
    and ``dropped_lines`` counts the drops either way."""

    def __init__(
        self,
        *,
        clock: Clock,
        sink: LineSink,
        process: str,
        binding: Binding | None,
        level: LogLevel,
        known_secret_values: tuple[str, ...] = (),
        redactor: Redactor | None = None,
        metrics: MetricSink = NOOP_METRICS,
        _shared: _Shared | None = None,
        _bound: _Bound | None = None,
    ) -> None:
        self._shared = _shared or _Shared(
            clock,
            sink,
            process,
            binding,
            level,
            redactor if redactor is not None else create_redactor(known_secret_values),
            metrics,
        )
        self._bound = _bound or _Bound()

    @property
    def dropped_lines(self) -> Counter[str]:
        """Lines dropped by the scan, by rule id (shared with every child)."""
        return self._shared.dropped_lines

    def debug(self, event: str, **fields: FieldValue) -> None:
        self._emit("debug", event, None, fields)

    def info(self, event: str, **fields: FieldValue) -> None:
        self._emit("info", event, None, fields)

    def warn(self, event: str, **fields: FieldValue) -> None:
        self._emit("warn", event, None, fields)

    def error(self, event: str, code: ErrorCodeLiteral, **fields: FieldValue) -> None:
        self._emit("error", event, code, fields)

    def page(self, event: str, code: ErrorCodeLiteral, **fields: FieldValue) -> None:
        self._emit("page", event, code, fields)

    def child(
        self,
        *,
        job: str | None = None,
        job_id: str | None = None,
        attempt: int | None = None,
        trace_id: str | None = None,
        span_id: str | None = None,
        fields: Mapping[str, FieldValue] | None = None,
    ) -> Logger:
        b = self._bound
        bound = _Bound(
            job=_text_or_none(job) if job is not None else b.job,
            job_id=_text_or_none(job_id) if job_id is not None else b.job_id,
            attempt=_int_or_none(attempt) if attempt is not None else b.attempt,
            trace_id=_text_or_none(trace_id) if trace_id is not None else b.trace_id,
            span_id=_text_or_none(span_id) if span_id is not None else b.span_id,
            fields={**b.fields, **{k: _field_value(v) for k, v in (fields or {}).items()}},
        )
        s = self._shared
        return Logger(
            clock=s.clock,
            sink=s.sink,
            process=s.process,
            binding=s.binding,
            level="debug",
            _shared=s,
            _bound=bound,
        )

    def _write(self, text: str) -> None:
        try:
            self._shared.sink.write(text)
        except Exception:  # noqa: S110 - a sink that raises loses the line; logging never raises
            pass

    def _fixed_line(self, event: str, level: LogLevel, fields: dict[str, str]) -> str:
        s = self._shared
        try:
            ts = s.clock.now().to_canonical()
        except Exception:
            ts = ""
        line: dict[str, object] = {
            "ts": ts,
            "level": level,
            "event": event,
            "process": s.process,
            "binding": s.binding,
            "code": None,
            "job": None,
            "job_id": None,
            "attempt": None,
            "trace_id": None,
            "span_id": None,
            "fields": fields,
        }
        return json.dumps(line, separators=(",", ":"), ensure_ascii=False)

    def _emit(
        self, level: LogLevel, event: str, code: str | None, fields: Mapping[str, object]
    ) -> None:
        s = self._shared
        if _RANK[level] < s.threshold:
            return
        event_name = INVALID_EVENT
        try:
            event_name = event if is_event_name(event) else INVALID_EVENT
            b = self._bound
            built: dict[str, object] = {
                "ts": s.clock.now().to_canonical(),
                "level": level,
                "event": event_name,
                "process": s.process,
                "binding": s.binding,
                "code": code if code in _CODES else None,
                "job": b.job,
                "job_id": b.job_id,
                "attempt": b.attempt,
                "trace_id": b.trace_id,
                "span_id": b.span_id,
                "fields": {**b.fields, **{k: _field_value(v) for k, v in fields.items()}},
            }
            line = s.redactor(built)
            LogLine.model_validate(line)
            text = json.dumps(line, separators=(",", ":"), ensure_ascii=False)
            hits = scan(line)
            if not hits:
                self._write(text)
                return
            for rule in hits:
                s.dropped_lines[rule] += 1
                try:
                    s.metrics.counter("log.lines_dropped", 1, {"rule": rule})
                except Exception:  # noqa: S110 - a metric sink that raises does not stop the line
                    pass
            self._write(
                self._fixed_line(
                    DROPPED_EVENT, level, {"dropped_event": event_name, "rules": ",".join(hits)}
                )
            )
        except Exception:
            self._write(self._fixed_line(FAILED_EVENT, level, {"dropped_event": event_name}))


STDLIB_EVENT: Final = "log.stdlib"
"""The event of every line the bridge writes; the library's logger name is a field."""

_TO_STDLIB: Final[dict[LogLevel, int]] = {
    "debug": logging.DEBUG,
    "info": logging.INFO,
    "warn": logging.WARNING,
    "error": logging.ERROR,
    "page": logging.CRITICAL,
}


def stdlib_level(levelno: int) -> LogLevel:
    """A standard ``logging`` level as a log-line level. A library never pages and has no
    granivan code: ERROR and CRITICAL are ``error`` with ``code`` null."""
    if levelno >= logging.ERROR:
        return "error"
    if levelno >= logging.WARNING:
        return "warn"
    if levelno >= logging.INFO:
        return "info"
    return "debug"


class StdlibBridge(logging.Handler):
    """Routes a standard ``logging`` record through a ``Logger``: one line, event
    ``log.stdlib``, fields ``logger`` (the record's logger name) and ``message`` (the
    formatted message), plus ``error_class`` and ``sqlstate`` when it carries an
    exception. The traceback, the exception's message, the stack and the record's
    ``created`` (a wall-clock reading, G3) are never written; ``ts`` is the logger's clock.
    The line is redacted and scanned like any other, so a hit is redacted, and a line that
    still hits is dropped and counted. The bridge never raises and never writes to stderr."""

    def __init__(self, logger: Logger) -> None:
        super().__init__(logging.NOTSET)
        self._logger = logger

    @override
    def emit(self, record: logging.LogRecord) -> None:
        try:
            try:
                message: FieldValue = record.getMessage()
            except Exception:
                message = INVALID_VALUE
            fields: dict[str, FieldValue] = {"logger": record.name, "message": message}
            exc = record.exc_info[1] if record.exc_info else None
            if exc is not None:
                fields.update(error_fields(exc))
            self._logger._emit(stdlib_level(record.levelno), STDLIB_EVENT, None, fields)  # pyright: ignore[reportPrivateUsage] - the bridge is the logger's own entry point
        except Exception:  # noqa: S110 - logging never raises
            pass

    @override
    def handleError(self, record: logging.LogRecord) -> None:
        """The base class prints a traceback, which can carry a value, to stderr."""
        del record


def install_stdlib_bridge(logger: Logger, *, level: LogLevel) -> StdlibBridge:
    """Make a bridge the root logger's only handler and the last-resort handler, so no
    library record reaches stderr unredacted; set the root level to ``level``."""
    bridge = StdlibBridge(logger)
    root = logging.getLogger()
    for handler in list(root.handlers):
        root.removeHandler(handler)
    root.addHandler(bridge)
    root.setLevel(_TO_STDLIB[level])
    logging.lastResort = bridge
    return bridge
