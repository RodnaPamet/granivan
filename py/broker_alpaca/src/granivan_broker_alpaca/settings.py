"""alpaca-read's configuration (Step 1b; G12, G41).

Every key is required and none has a default (G12). ``profile`` and ``binding`` must
agree with the process name (``load_settings``; G41). The key pair is not configuration:
it is two secret files, ``alpaca-data-key-id-<binding>`` and
``alpaca-data-secret-key-<binding>`` (granivan_core.broker_services), read after the
check with ``read_start_secret``.

No configuration file is committed yet: Step 1i writes the paper stack's files, and the dev
stack runs the fake broker in this service's place.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field

from granivan_core.settings import ConfigSection, GranivanSettings


class Listen(ConfigSection):
    host: Annotated[str, Field(pattern=r"^[A-Za-z0-9.:-]{1,253}$")]
    port: Annotated[int, Field(ge=1, le=65535)]


class AlpacaReadSettings(GranivanSettings):
    profile: Literal["dev", "paper", "live"]
    binding: Literal["paper", "live"]
    listen: Listen
    # The deadline of one tool call, every request of it included (item 2).
    read_deadline_ms: Annotated[int, Field(ge=100, le=30_000)]
    log_level: Literal["debug", "info", "warn", "error"]
