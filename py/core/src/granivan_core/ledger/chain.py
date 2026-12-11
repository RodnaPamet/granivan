"""Chain ids (the twin of packages/ledger/src/chain-id.ts): an account's id, a lowercase UUID
v4 drawn by the database, or the binding's ``system`` chain. Never a broker account number."""

from __future__ import annotations

import re

from granivan_core.ledger.codes import LedgerError

SYSTEM_CHAIN = "system"
UUID_V4_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")


def is_chain_id(v: object) -> bool:
    return isinstance(v, str) and (v == SYSTEM_CHAIN or UUID_V4_RE.fullmatch(v) is not None)


def parse_chain_id(v: object) -> str:
    if not isinstance(v, str) or not is_chain_id(v):
        raise LedgerError(
            "LEDGER_ARGUMENT_INVALID", 'a chain id is "system" or a lowercase UUID v4'
        )
    return v
