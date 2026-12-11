"""Required-option checks (Step 0d2, the twin of packages/ledger/src/config.ts). Every key is
required, with no default; a missing or invalid one is LEDGER_CONFIG_INVALID naming the key."""

from __future__ import annotations

import os
import re
from typing import Literal, NoReturn

from granivan_core.ledger.codes import LedgerError

Binding = Literal["paper", "live"]
PROCESS_NAME_RE = re.compile(r"^[a-z][a-z0-9]*(-[a-z0-9]+)*$")


def config_invalid(key: str, why: str) -> NoReturn:
    raise LedgerError("LEDGER_CONFIG_INVALID", f"{key} {why}")


def int_option(key: str, value: object, lo: int, hi: int) -> int:
    if value is None:
        config_invalid(key, "is required")
    if isinstance(value, bool) or not isinstance(value, int) or not lo <= value <= hi:
        config_invalid(key, f"must be an integer from {lo} to {hi}")
    return value


def absolute_path_option(key: str, value: object) -> str:
    if value is None:
        config_invalid(key, "is required")
    if not isinstance(value, str) or not os.path.isabs(value):
        config_invalid(key, "must be an absolute path")
    return value


def binding_option(value: object) -> Binding:
    if value is None:
        config_invalid("binding", "is required")
    if value == "paper":
        return "paper"
    if value == "live":
        return "live"
    config_invalid("binding", "must be paper or live")


def trading_database(binding: Binding) -> str:
    return f"granivan_{binding}"


def is_test_database_name(name: str, binding: Binding) -> bool:
    """A test harness database of this binding: a template or a per-worker clone (0c)."""
    return (
        re.fullmatch(rf"granivan_test_[tc]_[0-9a-f]{{12}}_{binding}(_w[0-9]{{1,2}})?", name)
        is not None
    )


def database_option(value: object, binding: Binding) -> str:
    """The binding's own database: granivan_<b>, or a harness name of the same binding."""
    if value is None:
        config_invalid("database", "is required")
    if not isinstance(value, str) or (
        value != trading_database(binding) and not is_test_database_name(value, binding)
    ):
        config_invalid(
            "database",
            f"must be {trading_database(binding)} or a test database of binding {binding}",
        )
    return value


def process_name_option(value: object, key: str = "process_name") -> str:
    if value is None:
        config_invalid(key, "is required")
    if (
        not isinstance(value, str)
        or PROCESS_NAME_RE.fullmatch(value) is None
        or len(value.encode("utf-8")) > 63
    ):
        config_invalid(key, "must match ^[a-z][a-z0-9]*(-[a-z0-9]+)*$ and be at most 63 bytes")
    return value


def lock_timeout_option(value: object) -> int:
    """The chain-lock wait: 1..60000 ms, required everywhere it is used."""
    return int_option("lock_timeout_ms", value, 1, 60_000)
