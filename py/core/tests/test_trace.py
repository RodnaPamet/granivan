"""Step 1a (Step 0f's deferral): the Python traces hold the TypeScript tracer's rules. A
span carries random ids (never the clock), a child keeps its parent's trace and records
the parent span, a malformed parent starts a new trace, a span ends once, and the
carrier cannot be changed through the span."""

from __future__ import annotations

import dataclasses
import re
from typing import cast

import pytest

from granivan_core.clock import SteppingClock
from granivan_core.instant import Instant
from granivan_core.trace import (
    INVALID_SPAN_NAME,
    NOOP_TRACER,
    InMemoryTracer,
    SpanOutcome,
    TraceCarrier,
    is_trace_carrier,
)


def _clock() -> SteppingClock:
    return SteppingClock(Instant.parse("2026-12-10T16:00:00.000000Z"), 1000)


def test_a_root_span_has_random_hex_ids() -> None:
    a = NOOP_TRACER.start_span("job.run").carrier()
    b = NOOP_TRACER.start_span("job.run").carrier()
    assert is_trace_carrier(a)
    assert re.fullmatch(r"[0-9a-f]{32}", a.trace_id)
    assert re.fullmatch(r"[0-9a-f]{16}", a.span_id)
    assert a.trace_id != b.trace_id
    assert a.span_id != b.span_id


def test_a_span_records_its_parent_and_the_child_keeps_the_trace() -> None:
    t = InMemoryTracer(_clock())
    root = t.start_span("job.run")
    child = t.start_span("ledger.seal", root.carrier())
    child.end("ok")
    root.end("failed")
    c, r = t.spans
    assert c.name == "ledger.seal"
    assert c.trace_id == r.trace_id
    assert c.parent_span_id == r.span_id
    assert c.span_id != r.span_id
    assert r.parent_span_id is None
    assert r.outcome == "failed"
    assert c.duration_ns > 0
    assert r.duration_ns > c.duration_ns


def test_a_malformed_parent_starts_a_new_trace() -> None:
    t = InMemoryTracer(_clock())
    for parent in (
        TraceCarrier("U1234567", "0" * 16),
        TraceCarrier("0" * 32, "1" * 16),
        TraceCarrier("a" * 32, "0" * 16),
        TraceCarrier("A" * 32, "1" * 16),
        TraceCarrier(cast(str, 7), "1" * 16),
    ):
        assert not is_trace_carrier(parent)
        span = t.start_span("job.run", parent)
        assert span.carrier().trace_id != parent.trace_id
        span.end("ok")
    assert all(s.parent_span_id is None for s in t.spans)
    assert not is_trace_carrier({"trace_id": "a" * 32, "span_id": "1" * 16})


def test_a_span_ends_once_and_its_carrier_cannot_be_changed() -> None:
    t = InMemoryTracer(_clock())
    s = t.start_span("Not a name!")
    carrier = s.carrier()
    with pytest.raises(dataclasses.FrozenInstanceError):
        carrier.trace_id = "changed"  # type: ignore[misc]  # pyright: ignore[reportAttributeAccessIssue]
    s.end("ok")
    s.end("failed")
    assert len(t.spans) == 1
    assert t.spans[0].name == INVALID_SPAN_NAME
    assert t.spans[0].outcome == "ok"


def test_an_outcome_outside_the_set_is_failed() -> None:
    t = InMemoryTracer(_clock())
    t.start_span("job.run").end(cast(SpanOutcome, "U1234567"))
    assert t.spans[0].outcome == "failed"


def test_the_noop_tracer_records_nothing_and_still_carries_ids() -> None:
    root = NOOP_TRACER.start_span("job.run")
    child = NOOP_TRACER.start_span("ledger.seal", root.carrier())
    assert child.carrier().trace_id == root.carrier().trace_id
    child.end("ok")
    root.end("ok")
    assert vars(NOOP_TRACER) == {}
