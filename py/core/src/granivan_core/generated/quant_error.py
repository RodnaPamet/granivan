# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StrictStr

from granivan_core.schema_base import GeneratedModel


class Error(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    code: Literal["QUANT_REQUEST_INVALID", "STRATEGY_VERSION_MISMATCH", "SNAPSHOT_ID_MISMATCH"]
    detail: Annotated[StrictStr, Field(max_length=512)]


class QuantError(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    schema_version: Literal[1]
    error: Error
