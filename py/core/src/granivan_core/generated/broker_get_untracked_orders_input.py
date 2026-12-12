# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated

from pydantic import ConfigDict, Field, RootModel, StrictStr

from granivan_core.schema_base import GeneratedModel


class KnownClientOrderId(RootModel[StrictStr]):
    root: Annotated[StrictStr, Field(pattern="^[A-Za-z0-9_.:-]{1,64}$")]


class GetUntrackedOrdersInput(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    known_client_order_ids: Annotated[list[KnownClientOrderId], Field(max_length=10000)]
