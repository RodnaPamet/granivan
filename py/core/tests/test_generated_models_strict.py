"""Step 0d2, spec 2.12: every pydantic model generated from packages/core/schemas is strict at
every ``int``, ``str`` and ``bool`` node, RootModels included. A constrained nullable field is
emitted as a RootModel that does not inherit GeneratedModel's strict config; without the
pipeline's ``--strict-types`` it would coerce ``"5"`` and ``true`` to ``5`` and ``1`` where Zod
refuses both, and the two languages would accept different ledger payloads.

The population is every module under ``granivan_core/generated/``; the walker reads each
class's ``__pydantic_core_schema__``. Planted: a module written at run time with a plain
``RootModel[int]`` is flagged.
"""

from __future__ import annotations

import importlib
import importlib.util
import inspect
import pkgutil
import sys
from pathlib import Path
from types import ModuleType
from typing import cast

import pydantic
import pytest

import granivan_core.generated as generated
from granivan_core.generated.ledger_synthetic import LedgerSynthetic

SCALARS = frozenset({"int", "str", "bool"})


def non_strict_nodes(schema: object, strict: bool = False, where: str = "$") -> list[str]:
    """Paths of int/str/bool nodes with neither their own strict flag nor a strict model config."""
    out: list[str] = []
    if isinstance(schema, dict):
        node = cast("dict[str, object]", schema)
        # A schema node's kind is a string; a model's `fields` mapping can hold a field
        # named "type" (the broker contract's Activity, Step 1a), whose value is a dict.
        raw_kind = node.get("type")
        kind = raw_kind if isinstance(raw_kind, str) else None
        if kind == "model":
            config = node.get("config")
            settings = cast("dict[str, object]", config) if isinstance(config, dict) else {}
            strict = settings.get("strict") is True
        if kind in SCALARS and node.get("strict") is not True and not strict:
            out.append(f"{where}:{kind}")
        for k, v in node.items():
            out.extend(non_strict_nodes(v, strict, f"{where}.{k}"))
    elif isinstance(schema, list):
        for i, v in enumerate(cast("list[object]", schema)):
            out.extend(non_strict_nodes(v, strict, f"{where}[{i}]"))
    return out


def models_of(module: ModuleType) -> list[type[pydantic.BaseModel]]:
    return [
        obj
        for _, obj in inspect.getmembers(module, inspect.isclass)
        if issubclass(obj, pydantic.BaseModel) and obj.__module__ == module.__name__
    ]


def generated_modules() -> list[ModuleType]:
    return [
        importlib.import_module(f"{generated.__name__}.{m.name}")
        for m in pkgutil.iter_modules(generated.__path__)
    ]


def test_the_population_holds_the_ledger_models() -> None:
    names = {m.__name__.rsplit(".", 1)[1] for m in generated_modules()}
    assert {"ledger_synthetic", "licence_class", "log_line", "ledger_record_types"} <= names
    synthetic = importlib.import_module("granivan_core.generated.ledger_synthetic")
    assert LedgerSynthetic in models_of(synthetic)


@pytest.mark.parametrize("module", generated_modules(), ids=lambda m: m.__name__)
def test_every_generated_model_is_strict_at_every_scalar(module: ModuleType) -> None:
    for model in models_of(module):
        assert non_strict_nodes(model.__pydantic_core_schema__) == [], model.__name__


def test_the_nullable_int_of_ledger_synthetic_refuses_coercion() -> None:
    for bad in ('"5"', "true"):
        with pytest.raises(pydantic.ValidationError):
            LedgerSynthetic.model_validate_json(f'{{"kind":"SYNTHETIC","note":"x","n":{bad}}}')
    assert LedgerSynthetic.model_validate_json('{"kind":"SYNTHETIC","note":"x","n":null}').n is None


def test_planted_a_plain_root_model_is_flagged(tmp_path: Path) -> None:
    src = tmp_path / "planted_models.py"
    src.write_text(
        "from pydantic import RootModel\n\nclass N(RootModel[int]):\n    root: int\n",
        encoding="utf-8",
    )
    spec = importlib.util.spec_from_file_location("planted_models", src)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["planted_models"] = module
    try:
        spec.loader.exec_module(module)
        flagged = [
            n for m in models_of(module) for n in non_strict_nodes(m.__pydantic_core_schema__)
        ]
        assert flagged != []
    finally:
        del sys.modules["planted_models"]
