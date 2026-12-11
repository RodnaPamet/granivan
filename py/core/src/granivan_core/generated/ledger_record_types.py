# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

"""The ledger record types registered in TypeScript (packages/core/schemas/ledger-record-types.ts)."""

from __future__ import annotations

from granivan_core.generated.ledger_synthetic import LedgerSynthetic
from granivan_core.generated.queue_sample import QueueSample
from granivan_core.schema_base import GeneratedModel

LEDGER_RECORD_TYPE_TABLE: tuple[tuple[str, int, type[GeneratedModel]], ...] = (
    ("ledger-synthetic", 1, LedgerSynthetic),
    ("system.queue-sample", 1, QueueSample),
)
