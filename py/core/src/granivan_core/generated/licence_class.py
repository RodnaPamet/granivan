# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field, RootModel


class LicenceClass(
    RootModel[Literal["OWN", "IBKR", "ALPACA_BROKERAGE", "ALPACA_MSA", "THETADATA", "PUBLIC"]]
):
    root: Annotated[
        Literal["OWN", "IBKR", "ALPACA_BROKERAGE", "ALPACA_MSA", "THETADATA", "PUBLIC"],
        Field(title="LicenceClass"),
    ]
