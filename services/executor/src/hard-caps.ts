// The v0 entry hard caps (Step 1e item 7; §6.4.4; G12, G28). The Executor reads the hard-caps
// file signed at the host console and verifies its signature itself with the public half of
// the stub signer's key (secret `hard-caps-public-key-<binding>`); Step 4c replaces the file
// with the Mandate. A missing, unreadable or unverifiable file refuses every entry with
// HARD_CAPS_UNVERIFIED (closed by default, G12) and never blocks an exit.
//
// Against a verified file, each cap is checked from the ticket's own legs and figures:
//   DEFINED_RISK   every short leg covered by a long of the same right and expiry;
//   MAX_LOSS       the loss recomputed from the legs at the ticket's worst price, and the
//                  ticket's stated max loss, each at most the cap in money;
//   MAX_CONTRACTS  the quantity at most the cap;
//   VENUE_ACCOUNT_BINDING  the ticket's and the file's venue, account and binding equal the
//                  Executor's own;
//   UNIVERSE       every leg's underlying in the universe.
// A signed ticket that breaks one is HARD_CAP_EXCEEDED: it sets REDUCING and pages (entry.ts).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ContractId, Money, Quantity, publicKeyFromPem, verifyHardCaps, type OrderPathProcess } from '@granivan/core';
import type { SignedHardCaps } from '@granivan/core/schemas/executor.ts';
import type { TicketBody } from '@granivan/core/schemas/validator.ts';
import { maxLossAt, notDefinedRisk, type CapLeg } from './arithmetic.ts';
import { creditOf } from './venue-quote.ts';

export const HARD_CAP_NAMES = ['DEFINED_RISK', 'MAX_LOSS', 'MAX_CONTRACTS', 'VENUE_ACCOUNT_BINDING', 'UNIVERSE'] as const;
export type HardCapName = (typeof HARD_CAP_NAMES)[number];

export type HardCapsLoad = { readonly ok: true; readonly caps: SignedHardCaps['body'] } | { readonly ok: false; readonly detail: string };

const MAX_FILE_BYTES = 65_536;

/** Reads and verifies the hard-caps file; never throws. */
export function hardCapsReader(file: string, secretsRoot: string, entry: OrderPathProcess): () => Promise<HardCapsLoad> {
  const decl = entry.secrets.find((s) => s.kind === 'hard-caps-public-key');
  return async () => {
    if (decl === undefined) return { ok: false, detail: 'this process declares no hard-caps public key' };
    let publicKey: Uint8Array;
    try {
      publicKey = publicKeyFromPem(await readFile(path.join(secretsRoot, decl.name), 'utf8'));
    } catch {
      return { ok: false, detail: 'the hard-caps public key is absent or not one Ed25519 key' };
    }
    let signed: unknown;
    try {
      const text = await readFile(file, 'utf8');
      if (text.length > MAX_FILE_BYTES) return { ok: false, detail: 'the hard-caps file is too large' };
      signed = JSON.parse(text) as unknown;
    } catch {
      return { ok: false, detail: 'the hard-caps file is absent or not JSON' };
    }
    const v = verifyHardCaps(publicKey, signed);
    return v.ok ? { ok: true, caps: v.caps.body } : { ok: false, detail: `the hard-caps file failed ${v.reason}` };
  };
}

/**
 * Step 1g: the stub owner key's public half (the hard-caps signer's, until Step 4h enrols the
 * owner's devices), for owner commands and ladder rows; null when absent or malformed.
 */
export function ownerPublicKeyReader(secretsRoot: string, entry: OrderPathProcess): () => Promise<Uint8Array | null> {
  const decl = entry.secrets.find((s) => s.kind === 'hard-caps-public-key');
  return async () => {
    if (decl === undefined) return null;
    try {
      return publicKeyFromPem(await readFile(path.join(secretsRoot, decl.name), 'utf8'));
    } catch {
      return null;
    }
  };
}

export interface Own {
  readonly binding: 'paper' | 'live';
  readonly accountAlias: string;
  readonly venue: 'ibkr';
}

export interface CapBreach {
  readonly cap: HardCapName;
  readonly detail: string;
}

/** Every cap the ticket breaks, in HARD_CAP_NAMES order; empty when it keeps them all. */
export function hardCapBreaches(caps: SignedHardCaps['body'], ticket: TicketBody, own: Own): CapBreach[] {
  const out: CapBreach[] = [];
  let legs: CapLeg[] | null;
  try {
    legs = ticket.legs.map((l) => ({ contract: ContractId.parseAs('USD', l.contract), side: l.side, ratio: l.ratio }));
  } catch {
    legs = null;
  }
  const undefinedRisk = legs === null ? 'a leg contract does not parse' : notDefinedRisk(legs);
  if (undefinedRisk !== null || ticket.legs.some((l) => l.position_intent !== 'OPEN')) {
    out.push({ cap: 'DEFINED_RISK', detail: undefinedRisk ?? 'an entry leg does not open' });
  }
  const cap = Money.parseAs('USD', caps.max_loss_per_trade);
  let quantity: Quantity<'CONTRACT'> | null;
  try {
    quantity = Quantity.parse('CONTRACT', ticket.quantity);
  } catch {
    quantity = null;
  }
  const stated = Money.parseAs('USD', ticket.max_loss);
  const recomputed = legs === null || quantity === null ? null : maxLossAt(legs, quantity, creditOf(ticket.worst_price, ticket.price_effect));
  if (recomputed === null) out.push({ cap: 'MAX_LOSS', detail: 'the maximum loss cannot be recomputed from the legs' });
  else if (recomputed.compare(cap) > 0) out.push({ cap: 'MAX_LOSS', detail: `the recomputed loss ${recomputed.amount()} is above the cap ${cap.amount()}` });
  else if (stated.compare(cap) > 0) out.push({ cap: 'MAX_LOSS', detail: `the stated loss ${stated.amount()} is above the cap ${cap.amount()}` });
  if (quantity === null || quantity.sign() <= 0 || quantity.compare(Quantity.contracts(BigInt(caps.max_contracts))) > 0) {
    out.push({ cap: 'MAX_CONTRACTS', detail: `the quantity ${ticket.quantity} is above the cap ${String(caps.max_contracts)}` });
  }
  const mismatch = [
    ticket.venue !== own.venue || caps.venue !== own.venue ? 'venue' : null,
    ticket.account_alias !== own.accountAlias || caps.account_alias !== own.accountAlias ? 'account' : null,
    ticket.binding !== own.binding || caps.binding !== own.binding ? 'binding' : null,
  ].filter((x) => x !== null);
  if (mismatch.length > 0) out.push({ cap: 'VENUE_ACCOUNT_BINDING', detail: `the ${mismatch.join(', ')} is not this Executor's` });
  const outside = [...new Set(ticket.legs.map((l) => l.contract.underlying))].filter((u) => !caps.universe.includes(u));
  if (outside.length > 0) out.push({ cap: 'UNIVERSE', detail: `${outside.join(', ')} is outside the universe` });
  return out;
}
