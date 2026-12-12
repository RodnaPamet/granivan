# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated

from pydantic import ConfigDict, Field, StrictStr

from granivan_core.schema_base import GeneratedModel


class GetOptionChainInput(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    underlying: Annotated[StrictStr, Field(pattern="^[A-Z0-9][A-Z0-9.]{0,15}$")]
    expiry: Annotated[StrictStr, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
