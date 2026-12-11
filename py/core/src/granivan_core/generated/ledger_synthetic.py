# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StrictInt, StrictStr

from granivan_core.schema_base import GeneratedModel


class LedgerSynthetic(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    kind: Literal["SYNTHETIC"]
    note: Annotated[StrictStr, Field(max_length=32768, min_length=1)]
    n: Annotated[StrictInt | None, Field(ge=0, le=9007199254740991)]
