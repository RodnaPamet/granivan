"""Step 0d2: the option checks name the key and refuse what TS refuses (LEDGER_CONFIG_INVALID)."""

from __future__ import annotations

import pytest

from granivan_core.ledger import LedgerError
from granivan_core.ledger.config import (
    absolute_path_option,
    binding_option,
    database_option,
    int_option,
    lock_timeout_option,
    process_name_option,
)


def refused(fn: object, *args: object) -> str:
    with pytest.raises(LedgerError) as info:
        fn(*args)  # pyright: ignore[reportCallIssue]
    assert info.value.code == "LEDGER_CONFIG_INVALID"
    return info.value.detail or ""


def test_each_required_key_is_named() -> None:
    assert refused(int_option, "pass_interval_ms", None, 10, 60_000).startswith(
        "pass_interval_ms is required"
    )
    assert refused(absolute_path_option, "spool_root", None).startswith("spool_root is required")
    assert refused(binding_option, None).startswith("binding is required")
    assert refused(database_option, None, "paper").startswith("database is required")
    assert refused(process_name_option, None).startswith("process_name is required")
    assert refused(lock_timeout_option, None).startswith("lock_timeout_ms is required")


def test_values_out_of_range_or_shape() -> None:
    refused(int_option, "x", True, 1, 2)
    refused(int_option, "x", 0, 1, 2)
    refused(lock_timeout_option, 60_001)
    refused(absolute_path_option, "spool_root", "relative/dir")
    refused(binding_option, "PAPER")
    refused(process_name_option, "Worker_paper")
    refused(process_name_option, "a" * 64)


def test_a_database_belongs_to_its_binding() -> None:
    assert database_option("granivan_paper", "paper") == "granivan_paper"
    assert (
        database_option("granivan_test_c_0123456789ab_live_w2", "live")
        == "granivan_test_c_0123456789ab_live_w2"
    )
    refused(database_option, "granivan_live", "paper")
    refused(database_option, "granivan_test_c_0123456789ab_live", "paper")
