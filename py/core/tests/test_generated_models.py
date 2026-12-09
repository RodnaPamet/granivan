"""The schema pipeline end to end: the Zod sample, emitted, generated as pydantic, validates.

The same value the TypeScript schema accepts is accepted here, and dumps to the same
canonical bytes as the golden vector of the pipeline sample.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from granivan_core.canonical_json import canonical_json, parse_json
from granivan_core.generated.pipeline_sample import (
    PipelineSample,
    PipelineSampleNote,
    PipelineSampleQuote,
)

VECTORS: dict[str, Any] = json.loads(
    (Path(__file__).resolve().parents[3] / "evals/canonical/vectors.json").read_text("utf-8")
)
SAMPLE = next(
    v for v in VECTORS["canonical"]["accepted"] if v["name"].startswith("the pipeline sample")
)


def test_the_sample_validates_and_dumps_to_the_vector_bytes() -> None:
    model = PipelineSample.model_validate_json(SAMPLE["input"])
    assert isinstance(model.item, PipelineSampleQuote)
    dumped = model.model_dump(mode="json", exclude_unset=True)
    assert canonical_json(dumped).hex() == SAMPLE["canonical_hex"]
    assert parse_json(SAMPLE["input"]) == dumped


def test_the_discriminator_picks_the_branch() -> None:
    note = PipelineSample.model_validate_json(
        '{"schema_version":1,"account_alias":"a","item":{"kind":"note","text":"t","count":0}}'
    )
    assert isinstance(note.item, PipelineSampleNote)


@pytest.mark.parametrize(
    "text",
    [
        # a price typed as a JSON number
        '{"schema_version":1,"account_alias":"a","item":{"kind":"quote","bid":1.05,"ask":"1.10","size":"2"}}',
        # a negative-zero decimal string
        '{"schema_version":1,"account_alias":"a","item":{"kind":"quote","bid":"-0.00","ask":"1","size":"2"}}',
        # a kind no branch names
        '{"schema_version":1,"account_alias":"a","item":{"kind":"other"}}',
        # a field the schema does not name
        '{"schema_version":1,"account_alias":"a","extra":1,"item":{"kind":"note","text":"t","count":0}}',
        # a count given as a string: strict models do not coerce
        '{"schema_version":1,"account_alias":"a","item":{"kind":"note","text":"t","count":"1"}}',
        # a bool where an int belongs
        '{"schema_version":1,"account_alias":"a","item":{"kind":"note","text":"t","count":true}}',
        # another schema version
        '{"schema_version":2,"account_alias":"a","item":{"kind":"note","text":"t","count":0}}',
    ],
)
def test_the_generated_model_refuses(text: str) -> None:
    with pytest.raises(ValidationError):
        PipelineSample.model_validate_json(text)
