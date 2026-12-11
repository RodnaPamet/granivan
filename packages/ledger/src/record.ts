// prepareRecord (Step 0d item 8, spec 2.8.1): the checks every sealing path runs before a
// spool write or a database call. The payload is re-canonicalised and a difference is
// refused (LEDGER_PAYLOAD_NOT_CANONICAL): a schema that strips, defaults or coerces would
// otherwise hash a different form than the caller wrote. Then the egress scan (Step 0f,
// spec 2.8.5): a payload or a ref that a rule of .secret-patterns fires on is refused
// (LEDGER_PAYLOAD_SECRET), never written redacted, and the refusal names rule ids only.
import { z } from 'zod';
import { canonicalJsonText, compareUtf16, scan } from '@granivan/core';
import { LicenceClass, LICENCE_CLASSES } from '@granivan/core/schemas/licence-class.ts';
import { LedgerError } from './codes.ts';
import { parseChainId, type ChainId } from './chain-id.ts';
import type { RecordTypeRegistry } from './record-types.ts';

/** The encoded spool line must fit in 1 MiB (spec 2.4.2). */
export const MAX_SPOOL_LINE_BYTES = 1_048_576;
/** Room for the line's other fields (format, ids, names, line_hash): a conservative bound. */
const LINE_ENVELOPE_BYTES = 1024;

export interface PayloadRef {
  readonly sha256: string;
  readonly licence: LicenceClass;
}

export interface LedgerRecordInput {
  readonly chainId: ChainId;
  readonly type: string;
  readonly schemaVersion: number;
  readonly payload: unknown;
  readonly payloadRefs: readonly PayloadRef[];
}

export interface PreparedRecord {
  readonly chainId: ChainId;
  readonly type: string;
  readonly schemaVersion: number;
  /** Canonical JSON text of the payload, the exact text ledger_append stores and hashes. */
  readonly payloadText: string;
  /** Canonical JSON text of the refs, sorted by (licence, sha256). */
  readonly payloadRefsText: string;
}

const PayloadRefSchema = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/), licence: z.string() }).strict();

/** CanonicalJsonError (CANONICAL_VALUE_REFUSED: a float, -0, undefined, a lone surrogate) passes through (G1). */
const canonical = (value: unknown): string => canonicalJsonText(value);

/** Refs: strict {sha256, licence}; licence in the closed enum; sorted; no duplicates. */
export function prepareRefs(refs: unknown): string {
  if (!Array.isArray(refs)) throw new LedgerError('LEDGER_ARGUMENT_INVALID', 'payloadRefs must be an array');
  const parsed: { licence: string; sha256: string }[] = [];
  for (const [i, r] of refs.entries()) {
    const p = PayloadRefSchema.safeParse(r);
    if (!p.success) throw new LedgerError('LEDGER_ARGUMENT_INVALID', `payloadRefs[${i}] must be {sha256: 64 lowercase hex, licence}`);
    if (!(LICENCE_CLASSES as readonly string[]).includes(p.data.licence)) {
      throw new LedgerError('LEDGER_LICENCE_UNKNOWN', `payloadRefs[${i}].licence is not one of ${LICENCE_CLASSES.join(', ')}`);
    }
    parsed.push({ licence: p.data.licence, sha256: p.data.sha256 });
  }
  parsed.sort((a, b) => compareUtf16(a.licence, b.licence) || compareUtf16(a.sha256, b.sha256));
  for (let i = 1; i < parsed.length; i++) {
    const a = parsed[i - 1];
    const b = parsed[i];
    if (a !== undefined && b !== undefined && a.licence === b.licence && a.sha256 === b.sha256) {
      throw new LedgerError('LEDGER_ARGUMENT_INVALID', 'payloadRefs holds a duplicate {licence, sha256}');
    }
  }
  return canonical(parsed);
}

export function prepareRecord(input: LedgerRecordInput, registry: RecordTypeRegistry): PreparedRecord {
  if (typeof input !== 'object' || input === null) throw new LedgerError('LEDGER_ARGUMENT_INVALID', 'a record is an object');
  const chainId = parseChainId(input.chainId);
  const def = registry.get(input.type, input.schemaVersion);
  if (def === undefined) {
    throw new LedgerError('LEDGER_TYPE_UNKNOWN', `${JSON.stringify(String(input.type))} v${String(input.schemaVersion)} is not registered`);
  }
  // Canonical form before the schema (Step 0d2, spec T1): a float is CANONICAL_VALUE_REFUSED
  // here and in Python's prepare_record, whatever the schema says of the field.
  const payloadText = canonical(input.payload);
  const result = def.schema.safeParse(input.payload);
  if (!result.success) {
    // Issue paths and codes only: never a value, which may be sensitive.
    const where = result.error.issues.map((i) => `${i.path.join('.') || '(root)'}:${i.code}`).join(', ');
    throw new LedgerError('LEDGER_PAYLOAD_SCHEMA_INVALID', `${def.type} v${def.schemaVersion} refused the payload at ${where}`);
  }
  if (canonical(result.data) !== payloadText) {
    throw new LedgerError('LEDGER_PAYLOAD_NOT_CANONICAL', 'the schema changed the payload (it strips, defaults or coerces)');
  }
  if (payloadText[0] !== '{') throw new LedgerError('LEDGER_PAYLOAD_SCHEMA_INVALID', 'a payload is a JSON object');
  const payloadRefsText = prepareRefs(input.payloadRefs);
  // After the canonical checks, before any spool write or database call. Ids only: the
  // matched text never reaches the error.
  const ruleIds = [...new Set([...scan(input.payload), ...scan(input.payloadRefs)])].sort();
  if (ruleIds.length > 0) throw new LedgerError('LEDGER_PAYLOAD_SECRET', `rules ${ruleIds.join(', ')} fire on the payload`);
  const carried = Buffer.byteLength(canonical({ payload: payloadText, payload_refs: payloadRefsText }), 'utf8');
  if (carried + LINE_ENVELOPE_BYTES > MAX_SPOOL_LINE_BYTES) {
    throw new LedgerError('LEDGER_RECORD_TOO_LARGE', `the spool line would exceed ${MAX_SPOOL_LINE_BYTES} bytes`);
  }
  return { chainId, type: def.type, schemaVersion: def.schemaVersion, payloadText, payloadRefsText };
}

export { LicenceClass };
