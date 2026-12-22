"""The faults the fake broker injects (Step 1a, item 6), each switched per test.

A test switches a fault with ``fake/configure {faults: {<name>: <params> | true | false}}``
(control mode only): an object or ``true`` turns it on with those parameters (``true`` is
``{}``, the defaults), ``false`` or ``null`` turns it off. A fault stays on until it is
switched off. Every parameter is an integer, a string or a tool name; there is no float.

- timeout_after_accept (tool: place_order): the call runs, so the order is placed; its
  answer is never sent.
- duplicate_response (tool: place_order): the answer is sent twice.
- partial_fill (quantity: "1"): place fills that many combinations at once.
- reject: place records the order REJECTED and answers BROKER_ORDER_REJECTED.
- late_fill_after_cancel (after_seconds: 1): cancel answers PENDING_CANCEL; the order then
  fills when the clock reaches it.
- assignment (after_seconds: 0, activity_after_seconds: 0): every short position is assigned
  when the clock reaches it; its ASSIGNMENT activity posts activity_after_seconds later
  (AL-16: the position changes before the activity is seen; Step 1e2).
- leg_fill_delay (seconds: 8): a multi-leg order fills leg A at once and the other legs later.
- order_not_found_window (seconds: 20): get_order answers BROKER_ORDER_NOT_FOUND for an
  order placed while it is on, for that long.
- auto_liquidation (after_seconds: 0): the broker closes every position with its own order
  (source BROKER_LIQUIDATION).
- is_error_on_submit (placed: false): place answers isError BROKER_CALL_FAILED; with
  placed true the order exists at the broker all the same.
- definition_drift (tool: get_account): tools/list serves that tool with another description.
- read_only_hint_flip (tool: get_order): tools/list serves that tool with readOnlyHint negated.
- extra_tool (name: transfer_funds): tools/list also serves a tool the table does not name.
- missing_tool (tool: cancel_order): tools/list leaves that tool out.
- oversized_chain (entries: 2001): get_option_chain answers more entries than the
  contract's maximum of 2000.
- torn_snapshot: get_positions answers the positions and the as_of of the moment the fault
  was switched on, while every other read answers now.

Contract-net positions shared by two structures are not a fault: both brokers net
positions by contract, so the fake always does, and two orders on one contract share one row.
"""

from __future__ import annotations

from typing import Final

FAULTS: Final[frozenset[str]] = frozenset(
    {
        "timeout_after_accept",
        "duplicate_response",
        "partial_fill",
        "reject",
        "late_fill_after_cancel",
        "assignment",
        "leg_fill_delay",
        "order_not_found_window",
        "auto_liquidation",
        "is_error_on_submit",
        "definition_drift",
        "read_only_hint_flip",
        "extra_tool",
        "missing_tool",
        "oversized_chain",
        "torn_snapshot",
    }
)

# The defaults of each fault's parameters; a parameter not named here is refused.
DEFAULTS: Final[dict[str, dict[str, object]]] = {
    "timeout_after_accept": {"tool": "place_order"},
    "duplicate_response": {"tool": "place_order"},
    "partial_fill": {"quantity": "1"},
    "reject": {},
    "late_fill_after_cancel": {"after_seconds": 1},
    "assignment": {"after_seconds": 0, "activity_after_seconds": 0},
    "leg_fill_delay": {"seconds": 8},
    "order_not_found_window": {"seconds": 20},
    "auto_liquidation": {"after_seconds": 0},
    "is_error_on_submit": {"placed": False},
    "definition_drift": {"tool": "get_account"},
    "read_only_hint_flip": {"tool": "get_order"},
    "extra_tool": {"name": "transfer_funds"},
    "missing_tool": {"tool": "cancel_order"},
    "oversized_chain": {"entries": 2001},
    "torn_snapshot": {},
}
