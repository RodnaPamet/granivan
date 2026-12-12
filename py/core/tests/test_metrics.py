"""Step 1a (Step 0f's deferral): the Python metrics hold T24's rules, and the table is the
TypeScript one. Metric names, label keys and label values are closed: a name outside the
table, a key the metric does not declare, a declared key left out, a wrong kind or a value
that is not an int is refused and counted; a label value outside its set is recorded as
``other`` and counted."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from typing import Any, cast, get_args

import pytest

from granivan_core.metrics import (
    DEFAULT_LABEL_VALUES,
    LABEL_KEYS,
    METRICS,
    NOOP_METRICS,
    OTHER_LABEL_VALUE,
    InMemoryMetrics,
    LabelsRefused,
    MetricName,
    MetricSink,
    check_sample,
)

ROOT = Path(__file__).resolve().parents[3]


def test_a_metric_name_outside_the_table_is_refused() -> None:
    m = InMemoryMetrics()
    m.counter(cast(MetricName, "job.unknown"), 1, {"job": "x"})
    m.counter(cast(MetricName, "__class__"), 1, {})
    assert m.records == ()
    assert m.refused == 2
    assert check_sample("toString", "counter", 1, {}) == LabelsRefused("unknown-metric")
    assert check_sample(None, "counter", 1, {}) == LabelsRefused("unknown-metric")


def test_a_label_key_outside_the_definition_or_left_out_is_refused() -> None:
    m = InMemoryMetrics()
    m.counter("job.runs", 1, {"job": "x", "outcome": "ok", "account": "x"})
    m.counter("job.runs", 1, {"job": "x"})
    m.counter("job.runs", 1, cast(Any, None))
    assert m.records == ()
    assert m.refused == 3
    assert check_sample("job.runs", "counter", 1, None) == LabelsRefused("label-keys")


def test_a_sample_of_the_wrong_kind_or_a_value_that_is_not_an_int_is_refused() -> None:
    m = InMemoryMetrics()
    m.histogram("job.runs", 1, {"job": "x", "outcome": "ok"})
    m.counter("job.runs", cast(int, True), {"job": "x", "outcome": "ok"})
    m.counter("job.runs", cast(int, "1"), {"job": "x", "outcome": "ok"})
    m.counter("job.runs", 2**53, {"job": "x", "outcome": "ok"})
    assert m.records == ()
    assert m.refused == 4


def test_a_label_value_outside_its_set_becomes_other_and_is_counted() -> None:
    m = InMemoryMetrics({"job": ("sample-daily-seal",)})
    m.counter("job.runs", 1, {"job": "sample-daily-seal", "outcome": "ok"})
    m.counter("job.runs", 1, {"job": "U1234567", "outcome": "order-42"})
    m.counter("log.lines_dropped", 1, {"rule": "alpaca-key-id"})
    m.counter("log.lines_dropped", 1, {"rule": "an-invented-rule"})
    m.counter("job.runs", 1, {"job": cast(str, 7), "outcome": "ok"})
    assert [dict(r.labels) for r in m.records] == [
        {"job": "sample-daily-seal", "outcome": "ok"},
        {"job": OTHER_LABEL_VALUE, "outcome": OTHER_LABEL_VALUE},
        {"rule": "alpaca-key-id"},
        {"rule": OTHER_LABEL_VALUE},
        {"job": OTHER_LABEL_VALUE, "outcome": "ok"},
    ]
    assert m.replaced["job"] == 2
    assert m.replaced["outcome"] == 1
    assert m.replaced["rule"] == 1
    assert m.refused == 0


def test_job_and_stage_are_empty_sets_until_the_process_names_them() -> None:
    m = InMemoryMetrics()
    m.counter("shutdown.stages", 1, {"stage": "drain", "outcome": "ok"})
    assert dict(m.records[0].labels) == {"stage": OTHER_LABEL_VALUE, "outcome": "ok"}
    named = InMemoryMetrics({"stage": ("drain",)})
    named.counter("shutdown.stages", 1, {"stage": "drain", "outcome": "timeout"})
    assert dict(named.records[0].labels) == {"stage": "drain", "outcome": "timeout"}


def test_sum_adds_the_values_of_matching_samples() -> None:
    m = InMemoryMetrics()
    m.counter("queue.errors", 2, {"kind": "enqueue"})
    m.counter("queue.errors", 3, {"kind": "fetch"})
    m.histogram("job.duration_ms", 40, {"job": "x"})
    m.gauge("queue.errors", 9, {"kind": "fetch"})
    assert m.refused == 1
    assert m.sum("queue.errors") == 5
    assert m.sum("queue.errors", {"kind": "fetch"}) == 3


def test_the_noop_sink_accepts_every_call_and_records_nothing() -> None:
    sink: MetricSink = NOOP_METRICS
    sink.counter("job.runs", 1, {"job": "x", "outcome": "ok"})
    sink.gauge("queue.errors", 1, {"kind": "x"})
    sink.histogram(cast(MetricName, "job.unknown"), 1, {})
    assert vars(sink) == {}


def test_no_metric_declares_an_id_bearing_key_and_the_literal_matches_the_table() -> None:
    assert set(get_args(MetricName)) == set(METRICS)
    for definition in METRICS.values():
        for key in definition.labels:
            assert key in LABEL_KEYS
            for word in ("id", "account", "acct", "alias", "order", "name", "user", "key"):
                assert word not in key.lower()


def _typescript_table() -> dict[str, Any]:
    node = shutil.which("node")
    if node is None:
        pytest.fail("node is not on PATH; the parity check needs it")
    metrics_ts = ROOT / "packages" / "core" / "src" / "observability" / "metrics.ts"
    script = (
        "const m = await import(process.argv[1]);"
        "process.stdout.write(JSON.stringify({metrics: m.METRICS, keys: m.LABEL_KEYS,"
        " values: m.DEFAULT_LABEL_VALUES, other: m.OTHER_LABEL_VALUE}));"
    )
    run = subprocess.run(  # noqa: S603 - a fixed command; no shell
        [
            node,
            "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
            "--import",
            str(ROOT / "tests" / "setup" / "network-guard.setup.ts"),
            "--input-type=module",
            "--eval",
            script,
            metrics_ts.as_uri(),
        ],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
        cwd=ROOT,
    )
    assert run.returncode == 0, run.stderr
    return cast(dict[str, Any], json.loads(run.stdout))


def test_the_table_and_the_default_value_sets_equal_the_typescript_ones() -> None:
    ts = _typescript_table()
    assert ts["keys"] == list(LABEL_KEYS)
    assert ts["other"] == OTHER_LABEL_VALUE
    assert ts["metrics"] == {
        name: {"kind": d.kind, "unit": d.unit, "labels": list(d.labels)}
        for name, d in METRICS.items()
    }
    assert list(ts["metrics"]) == list(METRICS)
    assert ts["values"] == {k: list(v) for k, v in DEFAULT_LABEL_VALUES.items()}
