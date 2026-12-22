# Generated from packages/core/schemas by `npm run schemas:generate`. Do not edit.

"""The ledger record types of packages/core/schemas/ledger-record-types.ts."""

from __future__ import annotations

from granivan_core.generated.cycle_record import CycleRecord
from granivan_core.generated.executor_order import ExecutorOrderRecord
from granivan_core.generated.fill_record import FillRecord
from granivan_core.generated.journal_event_record import JournalEventRecord
from granivan_core.generated.ledger_synthetic import LedgerSynthetic
from granivan_core.generated.proposal import Proposal
from granivan_core.generated.queue_sample import QueueSample
from granivan_core.generated.signed_ticket import SignedTicket
from granivan_core.generated.ticket_refusal_record import TicketRefusalRecord
from granivan_core.generated.validator_inputs import ValidatorInputs
from granivan_core.generated.verdict import Verdict
from granivan_core.schema_base import GeneratedModel

LEDGER_RECORD_TYPE_TABLE: tuple[tuple[str, int, type[GeneratedModel]], ...] = (
    ("ledger-synthetic", 1, LedgerSynthetic),
    ("system.queue-sample", 1, QueueSample),
    ("analyzer.proposal", 1, Proposal),
    ("validator.verdict", 1, Verdict),
    ("validator.ticket", 1, SignedTicket),
    ("executor.order", 1, ExecutorOrderRecord),
    ("recorder.cycle", 1, CycleRecord),
    ("validator.inputs", 1, ValidatorInputs),
    ("executor.journal-event", 1, JournalEventRecord),
    ("executor.ticket-refusal", 1, TicketRefusalRecord),
    ("executor.fill", 1, FillRecord),
)
