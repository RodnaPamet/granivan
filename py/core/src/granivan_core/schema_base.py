"""The base class of every generated pydantic model (packages/core/scripts/schema-pipeline.ts).

Strict, so a JSON string never becomes an int and an int never becomes a bool by
coercion; frozen, because a hashed object is not edited in place; extra fields are
forbidden, so a field the schema does not name is refused rather than dropped.
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict


class GeneratedModel(BaseModel):
    model_config = ConfigDict(strict=True, frozen=True, extra="forbid")
