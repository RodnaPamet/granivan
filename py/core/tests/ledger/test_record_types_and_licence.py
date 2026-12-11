"""Step 0d2, spec 2.1.4 and 2.4: the record types are the generated table's, and the licence
classes are the generated enum's, with no list written by hand."""

from __future__ import annotations

from typing import get_args

import pytest

from granivan_core.generated.ledger_record_types import LEDGER_RECORD_TYPE_TABLE
from granivan_core.generated.ledger_synthetic import LedgerSynthetic
from granivan_core.generated.licence_class import LicenceClass
from granivan_core.ledger import LEDGER_RECORD_TYPES, LICENCE_CLASSES, RecordTypeRegistry


def test_the_registry_is_the_generated_table() -> None:
    assert LEDGER_RECORD_TYPES.pairs() == tuple((t, v) for t, v, _ in LEDGER_RECORD_TYPE_TABLE)
    synthetic = LEDGER_RECORD_TYPES.get("ledger-synthetic", 1)
    assert synthetic is not None and synthetic.model is LedgerSynthetic
    assert LEDGER_RECORD_TYPES.get("ledger-synthetic", 2) is None


def test_a_duplicate_or_a_bad_name_raises() -> None:
    with pytest.raises(ValueError, match="registered twice"):
        RecordTypeRegistry([("x", 1, LedgerSynthetic), ("x", 1, LedgerSynthetic)])
    with pytest.raises(ValueError, match="not a valid name"):
        RecordTypeRegistry([("Bad_Name", 1, LedgerSynthetic)])


def test_licence_classes_are_the_generated_tuple() -> None:
    assert LICENCE_CLASSES is get_args(
        LicenceClass.model_fields["root"].annotation
    ) or LICENCE_CLASSES == get_args(LicenceClass.model_fields["root"].annotation)
    assert LICENCE_CLASSES == (
        "OWN",
        "IBKR",
        "ALPACA_BROKERAGE",
        "ALPACA_MSA",
        "THETADATA",
        "PUBLIC",
    )
