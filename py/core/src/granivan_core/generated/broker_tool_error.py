# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StrictStr

from granivan_core.schema_base import GeneratedModel


class BrokerToolError(GeneratedModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    code: Literal[
        "BROKER_REQUEST_INVALID",
        "BROKER_CLIENT_ORDER_ID_REUSED",
        "BROKER_ORDER_NOT_FOUND",
        "BROKER_ORDER_REJECTED",
        "BROKER_CALL_FAILED",
        "GATEWAY_RESTART_WINDOW",
        "GATEWAY_NOT_STARTED",
        "GATEWAY_UNHEALTHY",
    ]
    detail: Annotated[StrictStr, Field(max_length=512)]
