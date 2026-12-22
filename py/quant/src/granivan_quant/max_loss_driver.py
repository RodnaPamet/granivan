"""The Python side of the Validator's cross-language maximum-loss test (Step 1d item 2; G14,
G15). Tests only: the Validator never calls py/quant; its test feeds the same legs to both
and compares (services/validator/tests/max-loss-agrees-with-quant.test.ts).

Started by tests/helpers/python-child.ts through tests/py/guarded_main.py (network guard
first). It reads one JSON document from stdin, ``{"cases": [{"contract", "quantity",
"width", "credit"}, ...]}`` (a ContractId in its canonical form, the quantity as a decimal
string, the width and the credit as price forms), and writes ``{"results": [...]}``: each
the maximum loss from ``granivan_quant.risk.max_loss`` as a money form, or the refusal
code it raised.
"""

from __future__ import annotations

import json
import sys
from typing import cast

from granivan_core.contract_id import ContractId
from granivan_core.errors import GranivanError
from granivan_core.price import Price
from granivan_core.quantity import Quantity
from granivan_quant.risk import max_loss


def _one(case: dict[str, object]) -> object:
    contract = ContractId.parse(case["contract"])
    quantity = Quantity.parse("CONTRACT", case["quantity"])
    width = Price.parse_as("USD", case["width"])
    credit = Price.parse_as("USD", case["credit"])
    try:
        return max_loss(contract, quantity, width, credit).to_canonical()
    except GranivanError as exc:
        return {"refused": str(exc.code)}


def main() -> None:
    document = cast(dict[str, object], json.loads(sys.stdin.read()))
    cases = cast(list[dict[str, object]], document["cases"])
    sys.stdout.write(json.dumps({"results": [_one(c) for c in cases]}))


if __name__ == "__main__":
    main()
