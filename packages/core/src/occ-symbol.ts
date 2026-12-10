/**
 * The OCC (OSI) option symbol, parsed and formatted (Step 0b2; facts MK-27, MK-28). Its
 * Python twin is granivan_core.occ_symbol.
 *
 * Layout (MK-27): root of 1 to 6 [A-Z0-9], right-padded with spaces to 6; YYMMDD (20YY);
 * C or P; strike × 1000 in 8 digits. 21 characters. COMPACT is the same with the root
 * unpadded (16 to 21 characters), and is accepted only from a source MK-28 says sends
 * it. A caller names the source; the map below decides the form, so nobody can choose
 * COMPACT for a source that does not send it.
 *
 * The symbol carries no multiplier, style, settlement or settlement time, and its date
 * is the expiration date, not the last trading day. This module does not import
 * contract-id.ts: a ContractId is never built from a symbol (G2); only
 * ContractId.toOccSymbol() goes the other way. No weekday rule (2010-era series expired
 * on a Saturday) and no meaning in a root's characters (FLEX roots end in digits too).
 */
import { Dec } from './decimal.ts';
import { CalendarDate } from './instant.ts';

export const OCC_SYMBOL_INVALID = 'OCC_SYMBOL_INVALID';
export type OccSymbolReason = 'LENGTH' | 'ROOT' | 'DATE' | 'RIGHT' | 'STRIKE';

export const RIGHTS = ['CALL', 'PUT'] as const;
export type Right = (typeof RIGHTS)[number];

export const OCC_SYMBOL_FORMS = ['PADDED', 'COMPACT'] as const;
export type OccSymbolForm = (typeof OCC_SYMBOL_FORMS)[number];

/** Which form each source sends. Every entry cites MK-28; a new entry needs MK-28 to say so first. */
export const OCC_SYMBOL_SOURCE_FORMS = {
  occ: 'PADDED',
  cboe: 'PADDED',
  ibkr_fix: 'PADDED',
  alpaca: 'COMPACT',
} as const satisfies Record<string, OccSymbolForm>;
export type OccSymbolSource = keyof typeof OCC_SYMBOL_SOURCE_FORMS;

export class OccSymbolError extends Error {
  readonly code = OCC_SYMBOL_INVALID;
  readonly reason: OccSymbolReason;

  constructor(reason: OccSymbolReason, detail: string) {
    super(`${OCC_SYMBOL_INVALID} (${reason}): ${detail}`);
    this.name = 'OccSymbolError';
    this.reason = reason;
  }
}

export interface OccSymbol {
  readonly root: string;
  readonly expiry: CalendarDate;
  readonly right: Right;
  readonly strike: Dec;
}

const ROOT_RE = /^[A-Z0-9]{1,6}$/;
const PADDED_ROOT_RE = /^[A-Z0-9]{1,6} *$/;
const DATE_RE = /^[0-9]{6}$/;
const STRIKE_RE = /^[0-9]{8}$/;
const TAIL = 15;
const STRIKE_MAX = 99_999_999n;

function parseTail(tail: string, text: string): Omit<OccSymbol, 'root'> {
  const date = tail.slice(0, 6);
  const right = tail.slice(6, 7);
  const strike = tail.slice(7);
  if (!DATE_RE.test(date)) throw new OccSymbolError('DATE', text);
  let expiry: CalendarDate;
  try {
    expiry = CalendarDate.parse(`20${date.slice(0, 2)}-${date.slice(2, 4)}-${date.slice(4, 6)}`);
  } catch {
    throw new OccSymbolError('DATE', text);
  }
  if (right !== 'C' && right !== 'P') throw new OccSymbolError('RIGHT', text);
  if (!STRIKE_RE.test(strike)) throw new OccSymbolError('STRIKE', text);
  return { expiry, right: right === 'C' ? 'CALL' : 'PUT', strike: Dec.fromUnscaled(BigInt(strike), 3) };
}

/** Module-private: callers name a source with parseOccSymbolFrom. */
function parseOccSymbol(text: unknown, form: OccSymbolForm): OccSymbol {
  if (typeof text !== 'string') throw new OccSymbolError('LENGTH', String(text));
  if (form === 'PADDED') {
    if (text.length !== 21) throw new OccSymbolError('LENGTH', text);
    const field = text.slice(0, 6);
    if (!PADDED_ROOT_RE.test(field)) throw new OccSymbolError('ROOT', text);
    return { root: field.trimEnd(), ...parseTail(text.slice(6), text) };
  }
  if (text.length < TAIL + 1 || text.length > TAIL + 6) throw new OccSymbolError('LENGTH', text);
  const root = text.slice(0, text.length - TAIL);
  if (!ROOT_RE.test(root)) throw new OccSymbolError('ROOT', text);
  return { root, ...parseTail(text.slice(text.length - TAIL), text) };
}

/** Reads a symbol in the form `source` sends (OCC_SYMBOL_SOURCE_FORMS). */
export function parseOccSymbolFrom(source: OccSymbolSource, text: unknown): OccSymbol {
  if (!Object.hasOwn(OCC_SYMBOL_SOURCE_FORMS, source)) throw new TypeError(`${String(source)} is not a known OCC symbol source`);
  return parseOccSymbol(text, OCC_SYMBOL_SOURCE_FORMS[source]);
}

/** Writes a symbol in either form; refuses what the format cannot hold, with OCC_SYMBOL_INVALID. */
export function formatOccSymbol(symbol: OccSymbol, form: OccSymbolForm): string {
  if (!ROOT_RE.test(symbol.root)) throw new OccSymbolError('ROOT', symbol.root);
  const year = symbol.expiry.year;
  if (year < 2000 || year > 2099) throw new OccSymbolError('DATE', symbol.expiry.toString());
  if (symbol.right !== 'CALL' && symbol.right !== 'PUT') throw new OccSymbolError('RIGHT', String(symbol.right));
  if (symbol.strike.sign() < 0 || symbol.strike.fractionDigits() > 3) throw new OccSymbolError('STRIKE', symbol.strike.toString());
  const thousandths = symbol.strike.toUnscaled(3);
  if (thousandths > STRIKE_MAX) throw new OccSymbolError('STRIKE', symbol.strike.toString());
  const d = symbol.expiry;
  const date = `${String(year % 100).padStart(2, '0')}${String(d.month).padStart(2, '0')}${String(d.day).padStart(2, '0')}`;
  const root = form === 'PADDED' ? symbol.root.padEnd(6, ' ') : symbol.root;
  return `${root}${date}${symbol.right === 'CALL' ? 'C' : 'P'}${thousandths.toString().padStart(8, '0')}`;
}
