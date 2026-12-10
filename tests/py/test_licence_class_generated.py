"""§16, Step 0d item 6: the generated LicenceClass has exactly the six licence classes.

The generated file is kept current by the schema-drift job; Step 0d2's ledger client reads
the members with get_args.
"""

from typing import get_args

from granivan_core.generated.licence_class import LicenceClass


def test_the_generated_enum_has_the_six_classes_in_order() -> None:
    annotated = LicenceClass.model_fields["root"].annotation
    assert get_args(annotated) == (
        "OWN",
        "IBKR",
        "ALPACA_BROKERAGE",
        "ALPACA_MSA",
        "THETADATA",
        "PUBLIC",
    )
