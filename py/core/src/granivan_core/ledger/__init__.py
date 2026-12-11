"""The Python ledger client (Step 0d2): the twin of packages/ledger. Its rules are in
packages/ledger/CLAUDE.md: the hash, the spool line and the verifier's checks are the same in
both languages, proved by the shared vectors, the golden chain and the cross-language tests.
"""

from granivan_core.ledger.append import (
    AppendOptions,
    SealedRecord,
    append_prepared,
    seal_in_transaction,
)
from granivan_core.ledger.chain import SYSTEM_CHAIN, is_chain_id, parse_chain_id
from granivan_core.ledger.codes import LEDGER_CODES, LedgerCode, LedgerDbError, LedgerError
from granivan_core.ledger.db import classify, connect_role, ledger_error_of
from granivan_core.ledger.licence import LICENCE_CLASSES
from granivan_core.ledger.record import (
    MAX_SPOOL_LINE_BYTES,
    LedgerRecordInput,
    PayloadRef,
    PreparedRecord,
    prepare_record,
)
from granivan_core.ledger.record_hash import (
    RECORD_HASH_DOMAIN,
    ZERO_HASH,
    RecordHashFields,
    record_hash,
    record_hash_preimage,
)
from granivan_core.ledger.record_types import (
    LEDGER_RECORD_TYPES,
    LEDGER_SYNTHETIC_TYPE,
    QUEUE_SAMPLE_TYPE,
    RecordTypeRegistry,
)

__all__ = [
    "LEDGER_CODES",
    "LEDGER_RECORD_TYPES",
    "LEDGER_SYNTHETIC_TYPE",
    "LICENCE_CLASSES",
    "MAX_SPOOL_LINE_BYTES",
    "QUEUE_SAMPLE_TYPE",
    "RECORD_HASH_DOMAIN",
    "SYSTEM_CHAIN",
    "ZERO_HASH",
    "AppendOptions",
    "LedgerCode",
    "LedgerDbError",
    "LedgerError",
    "LedgerRecordInput",
    "PayloadRef",
    "PreparedRecord",
    "RecordHashFields",
    "RecordTypeRegistry",
    "SealedRecord",
    "append_prepared",
    "classify",
    "connect_role",
    "is_chain_id",
    "ledger_error_of",
    "parse_chain_id",
    "prepare_record",
    "record_hash",
    "record_hash_preimage",
    "seal_in_transaction",
]
