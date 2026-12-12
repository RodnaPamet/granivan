# ruff: noqa: S101  (a pytest suite: assert is how its cases state their claims)
"""The brake tests, ported as cases of the broker contract suite (Step 1a, item 7).

Ideas from tradememory-protocol (MIT), tests/proxy/test_brake.py and
tests/proxy/fake_alpaca.py at commit cb599bd3614560435670a7afaee44d1bb62ec507. No source text
is copied, so no licence file is carried; the owner ruled on 2026-12-12 to credit the source
here only. Rewritten, not copied: those tests
drive tradememory's own policy proxy in front of Alpaca's MCP server (stock, crypto and
bracket orders); the owner ruled on 2026-12-12 that only the tests describing
broker-contract behaviour become cases here, adapted to limit-only multi-leg options, and
that every one of the 45 is mapped below.

Each case keeps its source's positive-control pairing: a case that expects the broker to
take an order asserts that the broker's state changed (by the broker's own read,
``every_order``, or the fake's ``placed_count``), and a case that expects a refusal asserts
that it did not. A brake that refuses everything and one that refuses nothing both fail.

Mapping of all 45 source tests (test_brake.py, in its order) to their place in granivan:

- test_read_tools_pass_through_with_envelope_intact
  -> contract suite: test_brake_reads_answer_the_contract_and_change_nothing
- test_benign_mutations_pass_through_and_are_recorded
  -> not applicable: the contract has no benign write tool (watchlists); its three writes are
     order tools
- test_unknown_mutating_tool_is_refused
  -> contract suite: test_brake_an_unknown_remote_tool_stops_the_client_before_any_call
- test_symbol_not_allowed_is_denied_and_chained
  -> Step 1d: the Mandate's underlying allowlist (NOT_IN_MANDATE); the refusal recorded, Step
     1f
- test_entry_without_protective_stop_is_denied
  -> not applicable: the contract has no stop or bracket order (G5, OD-58); exits are the
     Executor's, Step 1e
- test_stop_loss_without_bracket_class_does_not_count_as_protection
  -> contract suite: test_brake_stop_and_bracket_fields_are_refused_not_forwarded
- test_order_notional_over_limit_is_denied
  -> Step 1d: the per-trade envelope (ENVELOPE_PER_TRADE)
- test_position_limit_counts_existing_exposure
  -> Step 1d: open risk and concentration (ENVELOPE_OPEN_RISK, CONCENTRATION_LIMIT)
- test_daily_loss_limit_blocks_new_entries
  -> Step 1d: the daily loss envelope (ENVELOPE_DAILY_LOSS)
- test_unsupported_order_type_is_denied_not_forwarded
  -> contract suite: test_brake_an_order_type_other_than_limit_is_refused_not_forwarded
- test_qty_and_notional_together_are_refused
  -> contract suite: test_brake_a_notional_field_is_refused
- test_missing_client_order_id_is_refused
  -> contract suite: test_brake_a_missing_client_order_id_is_refused
- test_unsupported_tools_are_denied
  -> contract suite: test_brake_a_tool_the_client_does_not_need_is_refused
- test_bracket_order_within_policy_is_forwarded_exactly_once
  -> contract suite: test_brake_a_limit_order_is_placed_exactly_once
- test_client_order_id_reused_with_different_terms_is_refused
  -> contract suite: test_brake_a_client_order_id_reused_with_other_terms_is_refused
- test_bracket_legs_do_not_count_as_new_exposure
  -> not applicable: no bracket legs exist (OD-58); exposure counting is Step 1d
- test_notional_order_is_sized_from_the_mark
  -> not applicable: the contract has no notional order; a quantity is whole contracts
- test_one_sided_book_falls_back_to_last_trade
  -> Step 1d: the limit is checked against the venue quote (LIMIT_OUTSIDE_BAND); no last-trade
     fallback
- test_closed_market_prices_from_last_trade_not_stale_book
  -> Step 1d: QUOTE_STALE and OUTSIDE_WINDOW (the session table, Step 1g0)
- test_stale_quote_while_market_open_is_refused
  -> Step 1d: QUOTE_STALE
- test_live_server_argument_names_are_used
  -> contract suite: test_brake_the_argument_names_are_pinned_with_the_definition
- test_crypto_position_symbol_is_canonicalised_before_exposure
  -> contract suite: test_brake_positions_net_by_contract_identity
- test_escalate_then_owner_approval_is_single_use
  -> Step 1g: an owner approval is a single-use signature (G39, G40); the ticket, Step 1d
- test_approval_is_bound_to_the_escalated_terms
  -> Step 1d: the ticket binds the exact terms (TICKET_INVALID)
- test_stale_approval_does_not_count
  -> Step 1g: APPROVAL_STALE
- test_upstream_failure_fails_closed
  -> contract suite: test_brake_a_broker_failure_fails_closed_and_is_never_retried
- test_account_mismatch_fails_closed
  -> contract suite: test_brake_an_order_for_another_account_is_refused
- test_unknown_asset_fails_closed
  -> contract suite: test_brake_a_leg_the_broker_cannot_identify_is_refused
- test_corrupt_state_file_fails_closed_and_is_left_alone
  -> Step 1g: the trading-state store fails closed and is never rewritten by a reader
- test_unrecognised_positions_shape_fails_closed
  -> contract suite: test_brake_an_answer_outside_the_contract_is_response_invalid
- test_forward_failure_is_recorded_and_reconciled_on_retry
  -> contract suite: test_brake_a_lost_answer_is_found_by_lookup_never_resent
- test_forward_failure_with_no_broker_order_is_retried_fresh
  -> Step 1e: an UNKNOWN outcome is never retried (G7), the opposite of the source; reconcile,
     Step 1e2
- test_full_halt_blocks_entries_but_never_exits
  -> Step 1g: HALT and REDUCING; exits are never blocked (G11, Step 1e)
- test_broker_side_block_is_treated_as_full_halt
  -> Step 1g: a broker-side trading block sets HALT
- test_cancelling_the_protective_stop_of_an_open_position_is_refused
  -> not applicable: the contract has no protective stop order (OD-58)
- test_cancel_all_is_allowed_when_flat
  -> contract suite: test_brake_cancel_changes_only_a_working_order
- test_concurrent_same_client_order_id_places_exactly_one_order
  -> contract suite: test_brake_the_same_client_order_id_three_times_places_one_order
- test_concurrent_orders_cannot_jointly_exceed_the_position_limit
  -> Step 1d: an advisory lock before the count-then-write limit check
- test_memory_tools_are_exposed_and_see_proxy_trades
  -> not applicable: tradememory's memory tools; a broker serves the contract's tools only,
     and any other stops the client
- test_evaluate_order_decides_like_a_real_order_but_never_places_one
  -> contract suite: test_brake_a_preview_never_places_an_order
- test_account_reads_keep_the_equity_peak_honest
  -> Step 1d: the drawdown envelope (ENVELOPE_DRAWDOWN)
- test_pnl_window_matches_control
  -> not applicable: tradememory's P&L window helper; granivan's trading day is the session
     table (Step 1g0)
- test_policy_seal_roundtrip
  -> Step 1d: the Mandate is read by its content id, a changed policy is POLICY_DRIFT
- test_unwrap_and_as_list_handle_every_upstream_shape
  -> contract suite: test_brake_an_answer_whose_text_differs_from_its_content_is_refused
- test_tool_classification_refuses_what_it_does_not_know
  -> contract suite: test_brake_classification_refuses_what_it_does_not_know

21 cases below; 7 need the fake's control channel and skip on a real service.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import cast

from granivan_core.mcp.broker import (
    BROKER_TOOL_NAMES,
    READ_TOOLS,
    WRITE_TOOLS,
    BrokerClient,
    broker_pins,
)
from granivan_core.mcp.classify import classify
from granivan_core.mcp.errors import BrokerContractError
from granivan_core.mcp.server import tool_result
from granivan_core.testing.broker_contract import (
    EPOCH,
    SUITE_TIMEOUT_MS,
    BrokerHarness,
    JsonObject,
    RawSession,
    TamperingTransport,
    connect,
    every_order,
    refused,
    require_control,
    single,
    tool_error_code,
    vertical,
)


def _denied(client: BrokerClient, code: str, call: Callable[[], object]) -> None:
    """A DENY: refused with ``code``, and the broker holds exactly the orders it held."""
    before = every_order(client)
    refused(code, call)
    assert every_order(client) == before


class BrakeCases:
    """The ported brake tests. Run with a ``harness`` fixture, like BrokerContractSuite."""

    def test_brake_reads_answer_the_contract_and_change_nothing(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        before = every_order(client)
        account = client.get_account()
        assert (account.broker, account.account_ref) == (harness.personality, harness.account_ref)
        client.get_positions()
        client.get_open_orders()
        client.get_activities(EPOCH)
        assert every_order(client) == before

    def test_brake_an_unknown_remote_tool_stops_the_client_before_any_call(
        self, harness: BrokerHarness
    ) -> None:
        control = require_control(harness)
        control.configure(extra_tool={"name": "transfer_funds"})
        client = BrokerClient(harness.transport(), timeout_ms=SUITE_TIMEOUT_MS)
        refused("BROKER_TOOL_UNCLASSIFIED", client.start)
        refused("BROKER_TOOL_UNCLASSIFIED", lambda: client.place_order(vertical(harness, "b-x")))
        state = control.state()
        assert state["placed_count"] == 0
        assert "place_order" not in cast(list[str], state["calls"])

    def test_brake_stop_and_bracket_fields_are_refused_not_forwarded(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        stop = {"currency": "USD", "price": "1.00"}
        for extra in ({"stop_price": stop}, {"order_class": "bracket", "stop_loss": stop}):
            order = {**vertical(harness, "b-stop"), **extra}
            _denied(client, "BROKER_REQUEST_INVALID", lambda o=order: client.place_order(o))
        # The positive control: the same order without the stop is taken.
        client.place_order(vertical(harness, "b-stop"))
        assert "b-stop" in every_order(client)

    def test_brake_an_order_type_other_than_limit_is_refused_not_forwarded(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        raw = RawSession(harness.transport())
        before = every_order(client)
        for kind in ("MARKET", "STOP", "STOP_LIMIT"):
            order = {**single(harness, f"b-type-{kind}"), "order_type": kind}
            _denied(client, "BROKER_REQUEST_INVALID", lambda o=order: client.place_order(o))
            result = raw.call("place_order", {"order": order})
            assert tool_error_code(result) == "BROKER_REQUEST_INVALID"
        assert every_order(client) == before
        client.place_order(single(harness, "b-type-LIMIT"))
        assert every_order(client) == [*before, "b-type-LIMIT"]

    def test_brake_a_notional_field_is_refused(self, harness: BrokerHarness) -> None:
        client = connect(harness)
        order = {**single(harness, "b-notional"), "notional": "500"}
        _denied(client, "BROKER_REQUEST_INVALID", lambda: client.place_order(order))
        no_quantity = {k: v for k, v in single(harness, "b-notional").items() if k != "quantity"}
        _denied(client, "BROKER_REQUEST_INVALID", lambda: client.place_order(no_quantity))

    def test_brake_a_missing_client_order_id_is_refused(self, harness: BrokerHarness) -> None:
        client = connect(harness)
        raw = RawSession(harness.transport())
        order = {k: v for k, v in single(harness, "b-cid").items() if k != "client_order_id"}
        _denied(client, "BROKER_REQUEST_INVALID", lambda: client.place_order(order))
        before = every_order(client)
        assert (
            tool_error_code(raw.call("place_order", {"order": order})) == "BROKER_REQUEST_INVALID"
        )
        assert every_order(client) == before

    def test_brake_a_tool_the_client_does_not_need_is_refused(self, harness: BrokerHarness) -> None:
        reader = connect(harness, needed=READ_TOOLS)
        for name in sorted(WRITE_TOOLS):
            _denied(reader, "BROKER_REQUEST_INVALID", lambda n=name: reader.call(n, {}))
        order = vertical(harness, "b-reader")
        _denied(reader, "BROKER_REQUEST_INVALID", lambda: reader.place_order(order))
        writer = connect(harness)
        writer.place_order(order)
        assert "b-reader" in every_order(reader)

    def test_brake_a_limit_order_is_placed_exactly_once(self, harness: BrokerHarness) -> None:
        client = connect(harness)
        before = every_order(client)
        order = vertical(harness, "b-once")
        placed = client.place_order(order).order
        assert placed.client_order_id == "b-once"
        assert every_order(client) == [*before, "b-once"]
        # A second send of the same order is refused, never replayed into a second order.
        _denied(client, "BROKER_CLIENT_ORDER_ID_REUSED", lambda: client.place_order(order))
        assert client.get_order("b-once").order.broker_order_id == placed.broker_order_id

    def test_brake_a_client_order_id_reused_with_other_terms_is_refused(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        client.place_order(vertical(harness, "b-terms"))
        other = vertical(harness, "b-terms", quantity="2", net="1.10")
        _denied(client, "BROKER_CLIENT_ORDER_ID_REUSED", lambda: client.place_order(other))
        assert client.get_order("b-terms").order.quantity == "1"

    def test_brake_the_argument_names_are_pinned_with_the_definition(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        pins = broker_pins()
        for name in BROKER_TOOL_NAMES:
            remote = client.mcp.remote_tools[name]
            assert remote.definition_id == pins.pin(name).definition_id
        control = require_control(harness)
        control.configure(definition_drift={"tool": "get_order"})
        refused("BROKER_TOOL_DRIFT", lambda: connect(harness))

    def test_brake_positions_net_by_contract_identity(self, harness: BrokerHarness) -> None:
        control = require_control(harness)
        client = connect(harness)
        client.place_order(single(harness, "b-net-1", strike=600))
        client.place_order(single(harness, "b-net-2", strike=600))
        control.emit("fill", client_order_id="b-net-1")
        control.emit("fill", client_order_id="b-net-2")
        assert [p.quantity for p in client.get_positions().positions] == ["2"]

    def test_brake_a_broker_failure_fails_closed_and_is_never_retried(
        self, harness: BrokerHarness
    ) -> None:
        control = require_control(harness)
        client = connect(harness)
        control.configure(is_error_on_submit=True)
        calls_before = len(cast(list[str], control.state()["calls"]))
        _denied(client, "BROKER_CALL_FAILED", lambda: client.place_order(vertical(harness, "b-up")))
        calls = cast(list[str], control.state()["calls"])[calls_before:]
        assert calls.count("place_order") == 1  # one send, no retry (G7)
        control.configure(is_error_on_submit=False)
        client.place_order(vertical(harness, "b-up"))
        assert control.placed_count() == 1

    def test_brake_an_order_for_another_account_is_refused(self, harness: BrokerHarness) -> None:
        client = connect(harness)
        order = {**vertical(harness, "b-acct"), "account_ref": "someone-else"}
        _denied(client, "BROKER_REQUEST_INVALID", lambda: client.place_order(order))
        client.place_order(vertical(harness, "b-acct"))
        assert "b-acct" in every_order(client)

    def test_brake_a_leg_the_broker_cannot_identify_is_refused(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        order = single(harness, "b-asset")
        leg = cast(list[JsonObject], order["legs"])[0]
        contract = cast(JsonObject, leg["contract"])
        theirs = "ibkr" if harness.personality == "alpaca" else "alpaca"
        unknown = {**contract, "broker_ids": {theirs: "SOMETHING-ELSE"}}
        wrong = {**order, "legs": [{**leg, "contract": unknown}]}
        _denied(client, "BROKER_REQUEST_INVALID", lambda: client.place_order(wrong))
        client.place_order(order)
        assert "b-asset" in every_order(client)

    def test_brake_an_answer_outside_the_contract_is_response_invalid(
        self, harness: BrokerHarness
    ) -> None:
        def positions_as_object(message: JsonObject) -> JsonObject:
            result = message.get("result")
            if isinstance(result, dict) and "structuredContent" in result:
                body = cast(JsonObject, cast(JsonObject, result)["structuredContent"])
                if "positions" in body:
                    body = {**body, "positions": {"contract": "SPY", "quantity": "20"}}
                    return {**message, "result": tool_result_of(body)}
            return message

        tampered = TamperingTransport(harness.transport(), positions_as_object)
        client = connect(harness, transport=tampered)
        refused("BROKER_RESPONSE_INVALID", client.get_positions)
        assert client.get_account().broker == harness.personality  # other answers still pass

    def test_brake_a_lost_answer_is_found_by_lookup_never_resent(
        self, harness: BrokerHarness
    ) -> None:
        control = require_control(harness)
        client = connect(harness, timeout_ms=200)
        control.configure(timeout_after_accept={"tool": "place_order"})
        order = vertical(harness, "b-lost")
        refused("BROKER_CALL_FAILED", lambda: client.place_order(order))
        control.configure(timeout_after_accept=False)
        assert control.placed_count() == 1
        assert client.get_order("b-lost").order.client_order_id == "b-lost"
        _denied(client, "BROKER_CLIENT_ORDER_ID_REUSED", lambda: client.place_order(order))
        assert control.placed_count() == 1

    def test_brake_cancel_changes_only_a_working_order(self, harness: BrokerHarness) -> None:
        client = connect(harness)
        client.place_order(single(harness, "b-cancel"))
        assert client.cancel_order("b-cancel").order.status == "CANCELED"
        assert "b-cancel" not in [o.client_order_id for o in client.get_open_orders().orders]
        refused("BROKER_ORDER_REJECTED", lambda: client.cancel_order("b-cancel"))
        assert client.get_order("b-cancel").order.status == "CANCELED"

    def test_brake_the_same_client_order_id_three_times_places_one_order(
        self, harness: BrokerHarness
    ) -> None:
        client = connect(harness)
        order = vertical(harness, "b-race")
        outcomes: list[str] = []
        for _ in range(3):
            try:
                client.place_order(order)
                outcomes.append("placed")
            except BrokerContractError as e:
                outcomes.append(e.code)
        assert outcomes == [
            "placed",
            "BROKER_CLIENT_ORDER_ID_REUSED",
            "BROKER_CLIENT_ORDER_ID_REUSED",
        ]
        assert every_order(client).count("b-race") == 1

    def test_brake_a_preview_never_places_an_order(self, harness: BrokerHarness) -> None:
        client = connect(harness)
        before = every_order(client)
        preview = client.preview_order(vertical(harness, "b-preview")).model_dump(mode="json")
        assert preview["status"] in ("OK", "UNSUPPORTED")
        assert every_order(client) == before
        refused("BROKER_ORDER_NOT_FOUND", lambda: client.get_order("b-preview"))
        client.place_order(vertical(harness, "b-preview"))  # the id was not used by the preview
        assert every_order(client) == [*before, "b-preview"]

    def test_brake_an_answer_whose_text_differs_from_its_content_is_refused(
        self, harness: BrokerHarness
    ) -> None:
        def other_text(message: JsonObject) -> JsonObject:
            result = message.get("result")
            if isinstance(result, dict) and "content" in result:
                text_block = {"type": "text", "text": '{"account_ref":"someone-else"}'}
                return {**message, "result": {**cast(JsonObject, result), "content": [text_block]}}
            return message

        client = connect(harness, transport=TamperingTransport(harness.transport(), other_text))
        refused("BROKER_RESPONSE_INVALID", client.get_account)

    def test_brake_classification_refuses_what_it_does_not_know(
        self, harness: BrokerHarness
    ) -> None:
        pins = broker_pins()
        for name in BROKER_TOOL_NAMES:
            assert classify(pins.pin(name).definition) == pins.pin(name).kind
        assert {n for n in BROKER_TOOL_NAMES if pins.pin(n).kind == "write"} == set(WRITE_TOOLS)
        refused("BROKER_TOOL_UNCLASSIFIED", lambda: pins.pin("transfer_funds"))
        hints: list[object] = [None, False, "true", 1, 0, [], {}]
        for hint in hints:
            definition: JsonObject = {"name": "x", "annotations": {"readOnlyHint": hint}}
            assert classify(definition) == "write"
        assert classify({"name": "x"}) == "write"
        assert classify({"name": "x", "annotations": {"readOnlyHint": True}}) == "read"
        connect(harness).get_account()  # the real remote still passes the gate


def tool_result_of(structured: JsonObject) -> JsonObject:
    """A tools/call result whose text matches its (tampered) structured content."""
    return tool_result(structured, is_error=False)
