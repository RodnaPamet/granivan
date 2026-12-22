/**
 * The Executor's objects (Step 1e; architecture §4.7, §4.8, §6.4.4, G1, G5, G6, G25):
 *
 * - `ExitIntent` (§4.7): a request to close or reduce one structure. It carries no ticket;
 *   the Executor checks it itself (§6.4.5) and a failed check refuses with its EXIT_* code.
 *   Its legs are the closing legs (position intent CLOSE). Its hash is its content id
 *   (`granivan.exit-intent/1`). Step 1g2 builds the worker's ExitIntents; Step 1e builds the
 *   Executor's checks and send.
 * - `ExecutorOrderRecord`: the order as the Executor is about to send it, sealed as
 *   `executor.order` v1 on the account's chain (or fsynced in the spool, for an exit while
 *   the ledger is unwritable) before the first byte reaches the broker (G6, G25). The IBKR
 *   VenueQuote that priced it is a vendor_blob_ibkr row named in payload_refs (G43).
 * - `HardCapsBody` and `SignedHardCaps` (§6.4.4, Step 1e item 7): the v0 entry hard caps,
 *   signed at the host console with the stub signer's own Ed25519 key over the body's
 *   content id (`granivan.hard-caps/1`, src/hard-caps.ts), as the ticket is signed. Step 4c replaces the file with the Mandate.
 *
 * Every price, money and quantity is a decimal string with its currency (G1).
 */
import { z } from 'zod';
import { Leg, MoneyForm, OrderRequest, PriceEffect, PriceForm, QuantityText, TimeInForce } from './broker-contract.ts';

const ALIAS = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
const SHA256 = z.string().regex(/^[0-9a-f]{64}$/);
const STRUCTURE_ID = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/);
const CLIENT_ORDER_ID = z.string().regex(/^(paper|live)-(0|[1-9][0-9]{0,8})-[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const UNDERLYING = z.string().regex(/^[A-Z0-9][A-Z0-9.]{0,15}$/);

// ---- ExitIntent (§4.7) ---------------------------------------------------------------------

export const EXIT_REASONS = ['PROFIT_TAKE', 'LOSS', 'TIME', 'EXPIRY_RULE', 'RECONCILER_REPAIR', 'OWNER_CLOSE', 'FLATTEN'] as const;

export const ExitIntent = z
  .object({
    schema_version: z.literal(1),
    binding: z.enum(['paper', 'live']),
    account_alias: ALIAS,
    structure_id: STRUCTURE_ID,
    reason: z.enum(EXIT_REASONS),
    /** The legs that close the structure, each with position intent CLOSE, ratios preserved. */
    legs: z.array(Leg).min(1).max(4),
    /** Requested; the Executor caps it at the reconciled open quantity less working closes (§6.4.5). */
    quantity: QuantityText,
    /**
     * EXIT_LADDER starts at the fresh mid, FLATTEN at the natural (§6.4.5). PROFIT_TAKE (Step
     * 1e2) is the resting profit-take at the intent's own `limit`, built by
     * packages/core profitTakeExitIntent from the reconciled entry fill (D38).
     */
    price_policy: z.enum(['EXIT_LADDER', 'FLATTEN', 'PROFIT_TAKE']),
    /** PROFIT_TAKE only: the net limit and its effect. Absent for every other policy (absent, not null: UI-25). */
    limit: z.object({ net_limit: PriceForm, price_effect: PriceEffect }).strict().optional(),
    time_in_force: TimeInForce,
    origin: z.enum(['rules', 'reconciler', 'owner']),
    /** origin owner: the verified owner command's hash (Step 1g verifies it); null otherwise. */
    owner_command_hash: SHA256.nullable(),
  })
  .strict()
  .refine((x) => (x.price_policy === 'PROFIT_TAKE') === (x.limit !== undefined), { message: 'a limit is given with PROFIT_TAKE and only with it' })
  .meta({ title: 'ExitIntent' });
export type ExitIntent = z.infer<typeof ExitIntent>;

// ---- The send record (§4.8) ------------------------------------------------------------------

export const ExecutorOrderRecord = z
  .object({
    schema_version: z.literal(1),
    binding: z.enum(['paper', 'live']),
    account_alias: ALIAS,
    client_order_id: CLIENT_ORDER_ID,
    intent: z.enum(['ENTRY', 'EXIT']),
    /** ENTRY: the ticket's content id; EXIT: null. */
    ticket_id: SHA256.nullable(),
    /** EXIT: the ExitIntent's content id; ENTRY: null. */
    exit_intent_hash: SHA256.nullable(),
    structure_id: STRUCTURE_ID,
    origin: z.enum(['rules', 'reconciler', 'owner']),
    /** The lease epoch the send ran under (§6.4.1), a decimal integer. */
    sender_epoch: z.string().regex(/^[1-9][0-9]{0,18}$/),
    restore_epoch: z.int().min(0).max(999_999_999),
    /** The order as it is sent: one combination, a limit only (G5). */
    order: OrderRequest,
    /** The sha256 of the VenueQuote's bytes in vendor_blob_ibkr; null when none priced it. */
    venue_quote_sha256: SHA256.nullable(),
  })
  .strict()
  .meta({ title: 'ExecutorOrderRecord' });
export type ExecutorOrderRecord = z.infer<typeof ExecutorOrderRecord>;

// ---- The v0 hard caps (§6.4.4) ------------------------------------------------------------------

export const HardCapsBody = z
  .object({
    schema_version: z.literal(1),
    /** The binding, venue and account these caps bind; each must equal the Executor's own. */
    binding: z.enum(['paper', 'live']),
    venue: z.literal('ibkr'),
    account_alias: ALIAS,
    /** Every structure is defined risk: every short leg covered by a long of the same right and expiry. */
    defined_risk_only: z.literal(true),
    /** The per-trade cap on maximum loss, recomputed from the legs at the ticket's worst price. */
    max_loss_per_trade: MoneyForm,
    /** The most contracts (combinations) one entry may carry. */
    max_contracts: z.int().min(1).max(100),
    /** The underlyings an entry may trade. */
    universe: z.array(UNDERLYING).min(1).max(50),
  })
  .strict()
  .meta({ title: 'HardCapsBody' });
export type HardCapsBody = z.infer<typeof HardCapsBody>;

export const SignedHardCaps = z
  .object({
    schema_version: z.literal(1),
    body: HardCapsBody,
    /** Ed25519 over the 32 bytes of the body's content id, lowercase hex. */
    signature: z.string().regex(/^[0-9a-f]{128}$/),
  })
  .strict()
  .meta({ title: 'SignedHardCaps' });
export type SignedHardCaps = z.infer<typeof SignedHardCaps>;
