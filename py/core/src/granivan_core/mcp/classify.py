"""Write classification of an MCP tool definition (Step 1a, item 4).

Default deny: a tool is a read only when ``annotations.readOnlyHint`` is literally the JSON
value ``true``. Absent, ``false``, the string ``"true"``, ``1``, ``null``, or annotations
that are not an object: all of these are a write. Pattern from inflect-compliance
src/lib/mcp/tool-write-classification.ts (OD-96); the TypeScript twin is
packages/core/src/mcp.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Literal, cast

ToolKind = Literal["read", "write"]


def classify(definition: object) -> ToolKind:
    """``read`` only when ``definition.annotations.readOnlyHint is True``; else ``write``."""
    if not isinstance(definition, Mapping):
        return "write"
    annotations = cast(Mapping[str, object], definition).get("annotations")
    if not isinstance(annotations, Mapping):
        return "write"
    hint = cast(Mapping[str, object], annotations).get("readOnlyHint")
    # `is True`, not truthiness and not ==: 1 == True in Python, and "true" is truthy.
    return "read" if hint is True else "write"
