"""P-YAML-1 (Step 0e, spec 2.4.2): every evals/config/vectors.json ``yaml`` case gives the
same result as packages/runtime strict-yaml.ts, and the same line where the vector pins
one, through ``SafeLoader`` and, when libyaml is present, ``CSafeLoader``. A refusal never
carries the text of the line it names.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
import yaml

from granivan_core.errors import ConfigRefusalError
from granivan_core.strict_yaml import parse_strict_yaml

VECTORS: list[dict[str, Any]] = json.loads(
    (Path(__file__).resolve().parents[3] / "evals/config/vectors.json").read_text("utf-8")
)["yaml"]

type Loader = type[yaml.SafeLoader] | type[yaml.CSafeLoader]

LOADERS: list[Any] = [pytest.param(yaml.SafeLoader, id="SafeLoader")]
if yaml.__with_libyaml__:
    LOADERS.append(pytest.param(yaml.CSafeLoader, id="CSafeLoader"))

PLANTED = "planted-0e-a7f3c9e1d5b2"


def test_the_vectors_hold_accepted_and_refused_cases() -> None:
    assert len([v for v in VECTORS if "expected" in v]) > 2
    assert len([v for v in VECTORS if "refused" in v]) > 30


@pytest.mark.parametrize("loader", LOADERS)
@pytest.mark.parametrize("vector", VECTORS, ids=[v["name"] for v in VECTORS])
def test_yaml_vector(vector: dict[str, Any], loader: Loader) -> None:
    if "expected" in vector:
        got = parse_strict_yaml(vector["text"], "v.yaml", loader=loader)
        assert got == vector["expected"]
        # JSON has one number type: a parsed integer must be an int, a flag a bool.
        assert json.dumps(got, sort_keys=True) == json.dumps(vector["expected"], sort_keys=True)
        return
    with pytest.raises(ConfigRefusalError) as caught:
        parse_strict_yaml(vector["text"], "v.yaml", loader=loader)
    err = caught.value
    assert err.code == vector["refused"]
    assert err.line is not None
    assert str(err) == f"CONFIG_REFUSED: v.yaml: line {err.line}: not in the configuration subset"
    if "line" in vector:
        assert err.line == vector["line"]


def test_the_loaders_agree_on_every_line_when_libyaml_is_present() -> None:
    if not yaml.__with_libyaml__:
        pytest.skip("libyaml is not installed")
    for v in VECTORS:
        lines: list[int | None] = []
        for loader in (yaml.SafeLoader, yaml.CSafeLoader):
            try:
                parse_strict_yaml(v["text"], "v.yaml", loader=loader)
                lines.append(None)
            except ConfigRefusalError as e:
                lines.append(e.line)
        assert lines[0] == lines[1], v["name"]


@pytest.mark.parametrize("loader", LOADERS)
@pytest.mark.parametrize(
    "text",
    [
        pytest.param(f'a: "{PLANTED}"\na: "{PLANTED}"\n', id="a duplicate key"),
        pytest.param(f'a:\n  b: "{PLANTED}"\n c: 2\n', id="a bad indent"),
        pytest.param(f'a: "{PLANTED}\n', id="an unterminated quote"),
        pytest.param(f"a: {PLANTED}\n", id="a bare word"),
        pytest.param(f"a: '{PLANTED}'\n", id="a single-quoted value"),
        pytest.param(f'a: "{PLANTED}\t"\n', id="a TAB beside the value"),
        pytest.param(f"a: {PLANTED}: x\n", id="a mapping in a plain scalar"),
        pytest.param(f'a: "{PLANTED}" "x"\n', id="text after a quoted value"),
    ],
)
def test_a_refusal_never_carries_the_planted_value(text: str, loader: Loader) -> None:
    with pytest.raises(ConfigRefusalError) as caught:
        parse_strict_yaml(text, "v.yaml", loader=loader)
    err = caught.value
    for shown in (str(err), repr(err), repr(err.args), repr(vars(err))):
        assert PLANTED not in shown
    # The library's error is not chained to the refusal (a traceback would print it).
    assert err.__context__ is None
    assert err.__cause__ is None
