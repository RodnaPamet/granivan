// validator-<binding>: the gate's signer. Its signing key path is derived from the
// registry, never configured. Step 1d adds 0d's ledger keys (it seals its Verdicts and
// tickets) and the `validator` section: the account it signs for, its poll, the ticket's
// lifetime (OD-08's TICKET_TTL_S), its ibkr-read endpoint, the D34 envelope and the policy
// thresholds of its other checks. Every key is required and no schema supplies a value
// (G12): a missing envelope key refuses the start, so no entry is ever signed on a default.
import { z } from 'zod';
import { devOnlyShape, int, ledger, orderPathShape, text, type ProfileSchemas } from './common.ts';

/** A fraction of NLV in (0, 1), as a decimal string: "0.005" is 0.5 %. Zero is refused across keys. */
const fraction = z.string().regex(/^0\.[0-9]{1,6}$/);
/** A USD price per share, a decimal string with two to four places. */
const usdPrice = z.string().regex(/^(0|[1-9][0-9]{0,5})\.[0-9]{2,4}$/);
/** A factor of at least 1, as a decimal string ("1.02"). */
const factor = z.string().regex(/^[1-9]\.[0-9]{1,4}$/);

export const validatorSection = z.strictObject({
  /** The account it signs for, by alias (never the number, G37). */
  account_alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  /** How often it polls its own table of sealed Proposals (G48: no queue). */
  poll_interval_ms: int(100, 60_000),
  /** The most Proposals one poll takes. */
  batch_limit: int(1, 100),
  /** OD-08: expires_at = database time + this (default 120). */
  ticket_ttl_s: int(10, 600),
  /** ibkr-read of this binding: the signer's only broker service (Step 1b0). */
  ibkr_read: z.strictObject({ host: text, port: int(1, 65535), connect_timeout_ms: int(100, 30_000), call_timeout_ms: int(100, 30_000) }),
  /** D34's envelope and D37's one-lot floor, each a fraction of the re-read NLV. */
  envelope: z.strictObject({
    per_trade_max_loss_fraction: fraction,
    one_lot_floor_fraction: fraction,
    daily_loss_fraction: fraction,
    open_risk_fraction: fraction,
    drawdown_fraction: fraction,
    max_structures: int(1, 100),
  }),
  /** The thresholds of the other checks of §6.3. */
  policy: z.strictObject({
    /** An NLV difference above this fraction of the broker's figure disagrees (0.5 %). */
    nlv_tolerance_fraction: fraction,
    /** A snapshot older than this, by the database clock, is SNAPSHOT_STALE. */
    snapshot_max_age_s: int(1, 3600),
    /** A venue quote leg received longer ago than this is QUOTE_STALE. */
    quote_max_age_ms: int(100, 600_000),
    /** The widest combination market (far − natural) it signs into. */
    spread_max: usdPrice,
    /** How far outside the venue's natural-to-far band the proposer's bound may sit. */
    limit_band: usdPrice,
    /** The combination tick the net limit is rounded down to (MK-7) until Step 2d's table. */
    limit_tick: usdPrice,
    /** OD-14 (a): the house factor on the universal-spread requirement (IB-5). */
    margin_house_factor: factor,
    /** v0's entry window inside the snapshot calendar's session (Step 1g replaces it). */
    entry_after_open_minutes: int(0, 390),
    entry_before_close_minutes: int(0, 390),
  }),
});

const signer = { ledger, validator: validatorSection };

export const validatorSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...orderPathShape('dev', 'validator'), ...signer, ...devOnlyShape }),
  paper: z.strictObject({ ...orderPathShape('paper', 'validator'), ...signer }),
  live: z.strictObject({ ...orderPathShape('live', 'validator'), ...signer }),
};
