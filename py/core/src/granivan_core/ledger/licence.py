"""The closed licence classes (G19, G43), read from the model the schema pipeline generates
from packages/core/schemas/licence-class.ts. This module holds no list of its own: a hand
edit to the generated file fails ``npm run schemas:check``."""

from __future__ import annotations

from typing import Final, get_args

from granivan_core.generated.licence_class import LicenceClass

LICENCE_CLASSES: Final[tuple[str, ...]] = get_args(LicenceClass.model_fields["root"].annotation)


def is_licence_class(v: object) -> bool:
    return isinstance(v, str) and v in LICENCE_CLASSES
