"""Metrics (Step 1a, finishing Step 0f's deferral); twin of
packages/core/src/observability/metrics.ts.

The closed table of metric names, their label keys and the closed sets of label values,
an interface and two sinks: a no-op one and an in-memory one for tests. There is no
exporter; metrics live in Postgres from Step 7f.

Why closed: a label value is stored and shown with every sample, so an open one is a
channel for an account id, an alias or an order id. No label key names an id, and every
key accepts only the values of its set; a value outside it is recorded as ``other`` and
the replacement is counted. A metric name outside the table, a sample of the wrong kind,
a label key the metric does not declare or a declared key left out is refused: the sample
is not recorded, and the refusal is counted.

The table is the TypeScript one, not a second source: tests/test_metrics.py imports
metrics.ts with node and compares every name, kind, unit, label key and default value
set, so a one-sided change turns it red. A value is an ``int`` (G1: no float), within the
range both languages hold exactly.

The values of ``job`` and ``stage`` are not known here; a process passes them when it
builds its sink (``label_values``). Until then every value of those keys is ``other``.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Final, Literal, Protocol, get_args

from granivan_core.binding_token import BINDINGS
from granivan_core.egress_scan import EGRESS_RULE_IDS

LabelKey = Literal["job", "outcome", "process", "binding", "stage", "rule", "kind"]
LABEL_KEYS: Final[tuple[LabelKey, ...]] = get_args(LabelKey)

MetricKind = Literal["counter", "histogram", "gauge"]
MetricUnit = Literal["1", "ms", "s"]
MetricName = Literal[
    "job.runs",
    "job.duration_ms",
    "queue.enqueued",
    "queue.errors",
    "ledger.records_sealed",
    "log.lines_dropped",
    "shutdown.stages",
]


@dataclass(frozen=True, slots=True)
class MetricDef:
    kind: MetricKind
    unit: MetricUnit
    labels: tuple[LabelKey, ...]


METRICS: Final[Mapping[MetricName, MetricDef]] = {
    "job.runs": MetricDef("counter", "1", ("job", "outcome")),
    "job.duration_ms": MetricDef("histogram", "ms", ("job",)),
    "queue.enqueued": MetricDef("counter", "1", ("job", "outcome")),
    "queue.errors": MetricDef("counter", "1", ("kind",)),
    "ledger.records_sealed": MetricDef("counter", "1", ("kind",)),
    "log.lines_dropped": MetricDef("counter", "1", ("rule",)),
    "shutdown.stages": MetricDef("counter", "1", ("stage", "outcome")),
}

OTHER_LABEL_VALUE: Final = "other"
"""The value a label takes when the given one is outside its set."""

Outcome = Literal["ok", "failed", "refused", "skipped", "duplicate", "timeout", "cancelled"]
OUTCOME_VALUES: Final[tuple[Outcome, ...]] = get_args(Outcome)
"""The outcomes of a run, an enqueue, a stage or a span."""

KIND_VALUES: Final[tuple[str, ...]] = (
    "spool",
    "transaction",
    "enqueue",
    "fetch",
    "complete",
    "schedule",
    "start",
    "stop",
    "heartbeat",
)
"""The kinds of queue.errors and ledger.records_sealed. A new kind is added in both languages."""

PROCESS_VALUES: Final[tuple[str, ...]] = (
    "desk",
    "executor-live",
    "executor-paper",
    "validator-live",
    "validator-paper",
    "validator-review-live",
    "validator-review-paper",
    "worker-live",
    "worker-paper",
)
"""The names of packages/core's process registry, sorted (Python has no registry of its own)."""

LabelValues = Mapping[LabelKey, tuple[str, ...]]

DEFAULT_LABEL_VALUES: Final[LabelValues] = {
    "job": (),
    "outcome": OUTCOME_VALUES,
    "process": PROCESS_VALUES,
    "binding": BINDINGS,
    "stage": (),
    "rule": EGRESS_RULE_IDS,
    "kind": KIND_VALUES,
}

SAFE_INTEGER: Final = 2**53 - 1
"""A value is an int in [-SAFE_INTEGER, SAFE_INTEGER]: a JavaScript number holds it exactly."""

RefusalReason = Literal["unknown-metric", "wrong-kind", "label-keys", "value"]


@dataclass(frozen=True, slots=True)
class LabelsAccepted:
    labels: Mapping[str, str]
    replaced: tuple[LabelKey, ...]


@dataclass(frozen=True, slots=True)
class LabelsRefused:
    reason: RefusalReason


LabelCheck = LabelsAccepted | LabelsRefused


def check_sample(
    name: object,
    kind: MetricKind,
    value: object,
    labels: object,
    sets: LabelValues = DEFAULT_LABEL_VALUES,
) -> LabelCheck:
    """The labels a sample may carry: exactly the metric's keys, each value in its set or
    replaced by ``other``; an int value. A wrong metric, kind, key set or value is refused."""
    if not isinstance(name, str) or name not in METRICS:
        return LabelsRefused("unknown-metric")
    definition = METRICS[name]  # pyright: ignore[reportArgumentType] - checked membership above
    if definition.kind != kind:
        return LabelsRefused("wrong-kind")
    if (
        not isinstance(value, int)
        or isinstance(value, bool)
        or not -SAFE_INTEGER <= value <= SAFE_INTEGER
    ):
        return LabelsRefused("value")
    if not isinstance(labels, Mapping):
        return LabelsRefused("label-keys")
    given: Mapping[object, object] = labels  # pyright: ignore[reportUnknownVariableType]
    if set(given) != set(definition.labels):
        return LabelsRefused("label-keys")
    out: dict[str, str] = {}
    replaced: list[LabelKey] = []
    for key in definition.labels:
        v = given[key]
        if isinstance(v, str) and v in sets[key]:
            out[key] = v
        else:
            out[key] = OTHER_LABEL_VALUE
            replaced.append(key)
    return LabelsAccepted(out, tuple(replaced))


class MetricSink(Protocol):
    def counter(self, name: MetricName, value: int, labels: Mapping[str, str]) -> None: ...

    def histogram(self, name: MetricName, value: int, labels: Mapping[str, str]) -> None: ...

    def gauge(self, name: MetricName, value: int, labels: Mapping[str, str]) -> None: ...


class _NoopMetrics:
    def counter(self, name: MetricName, value: int, labels: Mapping[str, str]) -> None:
        del name, value, labels

    def histogram(self, name: MetricName, value: int, labels: Mapping[str, str]) -> None:
        del name, value, labels

    def gauge(self, name: MetricName, value: int, labels: Mapping[str, str]) -> None:
        del name, value, labels


NOOP_METRICS: Final[MetricSink] = _NoopMetrics()
"""Accepts every call and records nothing: the process sink until Step 7f."""


@dataclass(frozen=True, slots=True)
class MetricRecord:
    name: MetricName
    kind: MetricKind
    value: int
    labels: Mapping[str, str]


class InMemoryMetrics:
    """Records every accepted sample; for tests. ``refused`` and ``replaced`` count what
    ``check_sample`` turned away or rewrote."""

    def __init__(self, label_values: Mapping[LabelKey, tuple[str, ...]] | None = None) -> None:
        self._sets: dict[LabelKey, tuple[str, ...]] = {
            **DEFAULT_LABEL_VALUES,
            **(label_values or {}),
        }
        self._records: list[MetricRecord] = []
        self._refused = 0
        self._replaced: dict[LabelKey, int] = dict.fromkeys(LABEL_KEYS, 0)

    @property
    def records(self) -> tuple[MetricRecord, ...]:
        return tuple(self._records)

    @property
    def refused(self) -> int:
        return self._refused

    @property
    def replaced(self) -> Mapping[LabelKey, int]:
        return dict(self._replaced)

    def sum(self, name: MetricName, where: Mapping[str, str] | None = None) -> int:
        """The sum of the metric's values whose labels include every pair of ``where``."""
        pairs = (where or {}).items()
        return sum(
            r.value
            for r in self._records
            if r.name == name and all(r.labels.get(k) == v for k, v in pairs)
        )

    def counter(self, name: MetricName, value: int, labels: Mapping[str, str]) -> None:
        self._record(name, "counter", value, labels)

    def histogram(self, name: MetricName, value: int, labels: Mapping[str, str]) -> None:
        self._record(name, "histogram", value, labels)

    def gauge(self, name: MetricName, value: int, labels: Mapping[str, str]) -> None:
        self._record(name, "gauge", value, labels)

    def _record(self, name: MetricName, kind: MetricKind, value: int, labels: object) -> None:
        check = check_sample(name, kind, value, labels, self._sets)
        if isinstance(check, LabelsRefused):
            self._refused += 1
            return
        for key in check.replaced:
            self._replaced[key] += 1
        self._records.append(MetricRecord(name, kind, value, check.labels))
