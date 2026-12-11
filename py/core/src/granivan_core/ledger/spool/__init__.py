"""The spool (Step 0d2): the Python twin of packages/ledger/src/spool, byte for byte on disk."""

from granivan_core.ledger.spool.fs import OS_SPOOL_FS, OsSpoolFs, SpoolFs
from granivan_core.ledger.spool.line import (
    SPOOL_LINE_FORMAT,
    SpoolContext,
    SpoolLineRecord,
    decode_spool_line,
    encode_spool_line,
)
from granivan_core.ledger.spool.process_info import ProcessInfo, default_process_info
from granivan_core.ledger.spool.writer import (
    ROTATE_AT_BYTES,
    ROTATE_AT_LINES,
    SPOOL_OK,
    SPOOL_UNWRITABLE,
    SealAccepted,
    SpoolHealth,
    SpoolOptions,
    SpoolOwner,
    SpoolWriter,
    open_spool,
)

__all__ = [
    "OS_SPOOL_FS",
    "ROTATE_AT_BYTES",
    "ROTATE_AT_LINES",
    "SPOOL_LINE_FORMAT",
    "SPOOL_OK",
    "SPOOL_UNWRITABLE",
    "OsSpoolFs",
    "ProcessInfo",
    "SealAccepted",
    "SpoolContext",
    "SpoolFs",
    "SpoolHealth",
    "SpoolLineRecord",
    "SpoolOptions",
    "SpoolOwner",
    "SpoolWriter",
    "decode_spool_line",
    "default_process_info",
    "encode_spool_line",
    "open_spool",
]
