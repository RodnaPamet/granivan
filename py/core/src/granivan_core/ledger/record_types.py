"""Record types (Step 0d2): the ones registered in TypeScript, read from the table the schema
pipeline generates (``granivan_core.generated.ledger_record_types``) with the pydantic model
of each. An unregistered (type, schema_version) is LEDGER_TYPE_UNKNOWN, as in TypeScript."""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Final

from granivan_core.generated.ledger_record_types import LEDGER_RECORD_TYPE_TABLE
from granivan_core.schema_base import GeneratedModel

RECORD_TYPE_RE = re.compile(r"^[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)*$")
LEDGER_SYNTHETIC_TYPE: Final = "ledger-synthetic"
QUEUE_SAMPLE_TYPE: Final = "system.queue-sample"


@dataclass(frozen=True, slots=True)
class RecordTypeDefinition:
    type: str
    schema_version: int
    model: type[GeneratedModel]


class RecordTypeRegistry:
    def __init__(self, definitions: Iterable[tuple[str, int, type[GeneratedModel]]]) -> None:
        self._by_key: dict[tuple[str, int], RecordTypeDefinition] = {}
        for t, version, model in definitions:
            if RECORD_TYPE_RE.fullmatch(t) is None or len(t.encode("utf-8")) > 128:
                raise ValueError(f"record type {t!r} is not a valid name")
            if isinstance(version, bool) or version < 1:
                raise ValueError(f"record type {t}: schema_version must be >= 1")
            if (t, version) in self._by_key:
                raise ValueError(f"record type {t}@{version} is registered twice")
            self._by_key[(t, version)] = RecordTypeDefinition(t, version, model)

    def get(self, t: str, schema_version: int) -> RecordTypeDefinition | None:
        return self._by_key.get((t, schema_version))

    def pairs(self) -> tuple[tuple[str, int], ...]:
        return tuple(self._by_key)


LEDGER_RECORD_TYPES: Final = RecordTypeRegistry(LEDGER_RECORD_TYPE_TABLE)
