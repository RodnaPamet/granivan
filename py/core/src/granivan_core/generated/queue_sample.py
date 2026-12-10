# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated

from pydantic import ConfigDict, Field

from granivan_core.schema_base import GeneratedModel


class QueueSample(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    period: Annotated[str, Field(pattern="^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
