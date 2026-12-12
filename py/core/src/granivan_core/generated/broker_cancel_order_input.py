# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated

from pydantic import ConfigDict, Field, StrictStr

from granivan_core.schema_base import GeneratedModel


class CancelOrderInput(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    client_order_id: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]
