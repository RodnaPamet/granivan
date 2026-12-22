/**
 * The broker tool classification table (Step 1a): every tool of the broker contract, read
 * or write, with its input and output schema. One table for every broker and both
 * languages: the pipeline builds each tool's MCP definition from it, pins the definition by
 * its content id, and writes the Python twin (granivan_core.generated.broker_tools).
 *
 * Default deny: a tool is a read only if its definition's `readOnlyHint` is literally
 * `true`; anything else (absent, false, a string, null) is a write. A server or client
 * refuses to start when the remote lists a tool this table does not name
 * (`BROKER_TOOL_UNCLASSIFIED`), or when a definition differs from its APPROVED pin
 * (`BROKER_TOOL_DRIFT`), a `readOnlyHint` flip included. Pattern from inflect-compliance
 * src/lib/mcp/tool-write-classification.ts and pinned-definition.ts (OD-96), gated on
 * `status === 'APPROVED'` (not `mustRefuse`); no trust-on-first-use pin.
 */
import type { SCHEMAS } from './index.ts';

export type BrokerToolKind = 'read' | 'write';
/** The status of a pin; only APPROVED lets a client or server start. */
export type BrokerToolPinStatus = 'APPROVED' | 'PENDING';

export interface BrokerToolEntry {
  readonly name: string;
  readonly kind: BrokerToolKind;
  readonly description: string;
  readonly input: keyof typeof SCHEMAS;
  readonly output: keyof typeof SCHEMAS;
}

/** The content-id domain of a tool definition (src/content-id.ts). */
export const BROKER_TOOL_DEFINITION_DOMAIN = 'granivan.broker-tool/1';
/** The format tag of the generated pins file. */
export const BROKER_TOOLS_FORMAT = 'granivan.broker-tools/1';

export const BROKER_TOOL_TABLE = [
  { name: 'get_account', kind: 'read', description: 'The account the keys open: cash, net liquidation, options buying power and options level.', input: 'broker-get-account-input', output: 'broker-get-account-output' },
  { name: 'get_positions', kind: 'read', description: 'Every open position, one row per contract, with its signed quantity.', input: 'broker-get-positions-input', output: 'broker-get-positions-output' },
  { name: 'get_open_orders', kind: 'read', description: 'Every working order.', input: 'broker-get-open-orders-input', output: 'broker-get-open-orders-output' },
  { name: 'get_completed_orders', kind: 'read', description: 'Orders that reached a final status since the given instant.', input: 'broker-get-completed-orders-input', output: 'broker-get-completed-orders-output' },
  { name: 'get_option_chain', kind: 'read', description: 'One option chain slice: every contract of one underlying and expiry, with its quote.', input: 'broker-get-option-chain-input', output: 'broker-get-option-chain-output' },
  { name: 'get_quotes', kind: 'read', description: 'Quotes for the given contracts and underlyings.', input: 'broker-get-quotes-input', output: 'broker-get-quotes-output' },
  { name: 'resolve_contracts', kind: 'read', description: "Each given contract with the broker's own id for its terms, in the order given.", input: 'broker-resolve-contracts-input', output: 'broker-resolve-contracts-output' },
  { name: 'get_activities', kind: 'read', description: 'Account activities since the given instant: assignment, exercise, expiry and option trades.', input: 'broker-get-activities-input', output: 'broker-get-activities-output' },
  { name: 'get_executions', kind: 'read', description: 'The execution stream from a cursor, keyed by execution id; a correction names the execution it corrects.', input: 'broker-get-executions-input', output: 'broker-get-executions-output' },
  { name: 'get_untracked_orders', kind: 'read', description: 'Orders at the broker whose client order id is not in the given list.', input: 'broker-get-untracked-orders-input', output: 'broker-get-untracked-orders-output' },
  { name: 'get_market_hours', kind: 'read', description: "The given day's open and close as the broker states them.", input: 'broker-get-market-hours-input', output: 'broker-get-market-hours-output' },
  { name: 'get_order', kind: 'read', description: 'One order by its client order id.', input: 'broker-get-order-input', output: 'broker-get-order-output' },
  { name: 'preview_order', kind: 'read', description: "The broker's own margin and commission for an order, or UNSUPPORTED where the broker has no preview.", input: 'broker-preview-order-input', output: 'broker-preview-order-output' },
  { name: 'place_order', kind: 'write', description: 'Place one limit order (single or multi-leg) under a client order id never used before.', input: 'broker-place-order-input', output: 'broker-place-order-output' },
  { name: 'cancel_order', kind: 'write', description: 'Cancel one working order by its client order id.', input: 'broker-cancel-order-input', output: 'broker-cancel-order-output' },
  { name: 'replace_order', kind: 'write', description: "Replace one working order's quantity and net limit under a new client order id.", input: 'broker-replace-order-input', output: 'broker-replace-order-output' },
] as const satisfies readonly BrokerToolEntry[];

export type BrokerToolName = (typeof BROKER_TOOL_TABLE)[number]['name'];
