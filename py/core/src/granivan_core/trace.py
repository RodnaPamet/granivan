"""Traces (Step 1a, finishing Step 0f's deferral); twin of
packages/core/src/observability/trace.ts.

A carrier of two ids, a tracer that starts spans, a span that ends with an outcome. No
exporter and no network endpoint: Step 7f picks the store. The ids come from
``secrets.token_hex``, never from the clock (G3): a trace id is 16 random bytes (32 hex),
a span id 8 (16 hex), as W3C trace context writes them. A span's duration comes from the
injected clock's monotonic reading and is never stored outside the process.

A carrier is a frozen value, so code that holds a span can pass its carrier on
(``span.carrier()``) but cannot change it. A parent that is not well-formed (a carrier
read from outside, such as a job envelope) starts a new trace instead of joining one.
"""

from __future__ import annotations

import re
import secrets
from collections.abc import Callable
from dataclasses import dataclass
from typing import Final, Protocol, TypeGuard

from granivan_core.clock import Clock
from granivan_core.metrics import OUTCOME_VALUES, Outcome

SpanOutcome = Outcome

SPAN_NAME_MAX_LENGTH: Final = 80
INVALID_SPAN_NAME: Final = "span.name_invalid"

_TRACE_ID: Final = re.compile(r"[0-9a-f]{32}", re.ASCII)
_SPAN_ID: Final = re.compile(r"[0-9a-f]{16}", re.ASCII)
_NOT_ALL_ZERO: Final = re.compile(r"[1-9a-f]", re.ASCII)
_SPAN_NAME: Final = re.compile(r"[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)*", re.ASCII)


@dataclass(frozen=True, slots=True)
class TraceCarrier:
    trace_id: str
    span_id: str


def is_trace_carrier(x: object) -> TypeGuard[TraceCarrier]:
    """Well-formed, and not the all-zero ids W3C reserves."""
    return (
        isinstance(x, TraceCarrier)
        and isinstance(x.trace_id, str)  # pyright: ignore[reportUnnecessaryIsInstance] - built from outside
        and isinstance(x.span_id, str)  # pyright: ignore[reportUnnecessaryIsInstance]
        and _TRACE_ID.fullmatch(x.trace_id) is not None
        and _SPAN_ID.fullmatch(x.span_id) is not None
        and _NOT_ALL_ZERO.search(x.trace_id) is not None
        and _NOT_ALL_ZERO.search(x.span_id) is not None
    )


def new_trace_id() -> str:
    return secrets.token_hex(16)


def new_span_id() -> str:
    return secrets.token_hex(8)


def _child_carrier(parent: TraceCarrier | None) -> tuple[TraceCarrier, str | None]:
    """The child's carrier and its parent span id: the parent's trace when the parent is
    well-formed, else a new trace with no parent."""
    if parent is not None and is_trace_carrier(parent):
        return TraceCarrier(parent.trace_id, new_span_id()), parent.span_id
    return TraceCarrier(new_trace_id(), new_span_id()), None


def _span_name(name: object) -> str:
    if (
        isinstance(name, str)
        and len(name) <= SPAN_NAME_MAX_LENGTH
        and _SPAN_NAME.fullmatch(name) is not None
    ):
        return name
    return INVALID_SPAN_NAME


class Span(Protocol):
    @property
    def name(self) -> str: ...

    def carrier(self) -> TraceCarrier: ...

    def end(self, outcome: SpanOutcome) -> None: ...


class Tracer(Protocol):
    def start_span(self, name: str, parent: TraceCarrier | None = None) -> Span: ...


class _BasicSpan:
    __slots__ = ("_carrier", "_ended", "_name", "_on_end")

    def __init__(
        self, name: str, carrier: TraceCarrier, on_end: Callable[[SpanOutcome], None] | None
    ) -> None:
        self._name = name
        self._carrier = carrier
        self._on_end = on_end
        self._ended = False

    @property
    def name(self) -> str:
        return self._name

    def carrier(self) -> TraceCarrier:
        return self._carrier

    def end(self, outcome: SpanOutcome) -> None:
        """The first end counts, a later one is ignored; an unknown outcome is ``failed``."""
        if self._ended:
            return
        self._ended = True
        if self._on_end is not None:
            self._on_end(outcome if outcome in OUTCOME_VALUES else "failed")


class _NoopTracer:
    def start_span(self, name: str, parent: TraceCarrier | None = None) -> Span:
        return _BasicSpan(_span_name(name), _child_carrier(parent)[0], None)


NOOP_TRACER: Final[Tracer] = _NoopTracer()
"""Ids are made and carried, and nothing is recorded."""


@dataclass(frozen=True, slots=True)
class SpanRecord:
    name: str
    trace_id: str
    span_id: str
    parent_span_id: str | None
    outcome: SpanOutcome
    duration_ns: int
    """From the clock's monotonic reading; never stored outside the process."""


class InMemoryTracer:
    """Records every ended span; for tests."""

    def __init__(self, clock: Clock) -> None:
        self._clock = clock
        self._spans: list[SpanRecord] = []

    @property
    def spans(self) -> tuple[SpanRecord, ...]:
        return tuple(self._spans)

    def start_span(self, name: str, parent: TraceCarrier | None = None) -> Span:
        carrier, parent_span_id = _child_carrier(parent)
        started = self._clock.monotonic_ns()
        checked = _span_name(name)

        def on_end(outcome: SpanOutcome) -> None:
            self._spans.append(
                SpanRecord(
                    name=checked,
                    trace_id=carrier.trace_id,
                    span_id=carrier.span_id,
                    parent_span_id=parent_span_id,
                    outcome=outcome,
                    duration_ns=self._clock.monotonic_ns() - started,
                )
            )

        return _BasicSpan(checked, carrier, on_end)
