// The spool line, granivan.ledger-spool-line/1 (Step 0d item 4, spec 2.4.2): one line is
// canonicalJsonText(object) + "\n". The payload and refs travel as JSON strings, the exact
// texts later passed to ledger_append, so nothing is re-serialised between disk and the
// database. line_hash is a contentId over the object without it: it detects a torn or
// damaged line; it is not an authenticator.
import { canonicalJsonText, contentId, parseJson } from '@granivan/core';
import type { Binding } from '@granivan/db';
import { isTestDatabaseName } from '@granivan/db';
import { isChainId, UUID_V4_RE, type ChainId } from '../chain-id.ts';
import { LedgerError } from '../codes.ts';
import { PROCESS_NAME_RE } from '../config.ts';
import { MAX_SPOOL_LINE_BYTES, prepareRefs, type PreparedRecord } from '../record.ts';
import { RECORD_TYPE_RE, type RecordTypeRegistry } from '../record-types.ts';

export const SPOOL_LINE_FORMAT = 'granivan.ledger-spool-line/1';
const LINE_KEYS = [
  'binding',
  'chain_id',
  'database',
  'format',
  'line_hash',
  'payload',
  'payload_refs',
  'process',
  'schema_version',
  'spool_id',
  'type',
] as const;

export interface SpoolContext {
  readonly process: string;
  readonly binding: Binding;
  readonly database: string;
}

export interface SpoolLineRecord {
  readonly spoolId: string;
  readonly process: string;
  readonly binding: Binding;
  readonly database: string;
  readonly chainId: ChainId;
  readonly type: string;
  readonly schemaVersion: number;
  readonly payloadText: string;
  readonly payloadRefsText: string;
  readonly lineHash: string;
}

export type DecodedLine =
  | { readonly kind: 'OK'; readonly line: SpoolLineRecord }
  | { readonly kind: 'CORRUPT'; readonly step: 1 | 2 | 3 | 4; readonly detail: string }
  | { readonly kind: 'NOT_OWNED'; readonly detail: string }
  | { readonly kind: 'BINDING_MISMATCH'; readonly detail: string };

function lineObject(r: Omit<SpoolLineRecord, 'lineHash'>): Record<string, unknown> {
  return {
    binding: r.binding,
    chain_id: r.chainId,
    database: r.database,
    format: SPOOL_LINE_FORMAT,
    payload: r.payloadText,
    payload_refs: r.payloadRefsText,
    process: r.process,
    schema_version: r.schemaVersion,
    spool_id: r.spoolId,
    type: r.type,
  };
}

/** The bytes of one line, newline included. Refuses a line over MAX_SPOOL_LINE_BYTES. */
export function encodeSpoolLine(record: PreparedRecord, spoolId: string, ctx: SpoolContext): { readonly bytes: Uint8Array; readonly line: SpoolLineRecord } {
  const base = {
    spoolId,
    process: ctx.process,
    binding: ctx.binding,
    database: ctx.database,
    chainId: record.chainId,
    type: record.type,
    schemaVersion: record.schemaVersion,
    payloadText: record.payloadText,
    payloadRefsText: record.payloadRefsText,
  };
  const obj = lineObject(base);
  const lineHash = contentId(SPOOL_LINE_FORMAT, obj);
  const bytes = Buffer.from(`${canonicalJsonText({ ...obj, line_hash: lineHash })}\n`, 'utf8');
  if (bytes.length > MAX_SPOOL_LINE_BYTES) {
    throw new LedgerError('LEDGER_RECORD_TOO_LARGE', `the spool line is ${bytes.length} bytes; the limit is ${MAX_SPOOL_LINE_BYTES}`, { spoolId });
  }
  return { bytes: new Uint8Array(bytes), line: { ...base, lineHash } };
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function isCanonicalText(text: string): boolean {
  try {
    return canonicalJsonText(parseJson(text)) === text;
  } catch {
    return false;
  }
}

/**
 * Checks one line's bytes (without its newline), in the spec's order: 1 text and
 * canonical form; 2 keys, format, types; 3 line_hash; 4 payload, refs, registered type
 * and schema; 5 process, then binding and database. Failing 1 to 4 is CORRUPT.
 */
export function decodeSpoolLine(bytes: Uint8Array, ctx: SpoolContext, registry: RecordTypeRegistry): DecodedLine {
  let text: string;
  let parsed: unknown;
  try {
    text = decoder.decode(bytes);
    parsed = parseJson(text);
  } catch {
    return { kind: 'CORRUPT', step: 1, detail: 'not UTF-8 JSON text' };
  }
  let canon: string;
  try {
    canon = canonicalJsonText(parsed);
  } catch {
    return { kind: 'CORRUPT', step: 1, detail: 'holds a value canonical JSON refuses' };
  }
  if (canon !== text) return { kind: 'CORRUPT', step: 1, detail: 'not canonical JSON text' };
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { kind: 'CORRUPT', step: 2, detail: 'not an object' };
  const o = parsed as Record<string, unknown>;
  const keys = Object.keys(o).sort();
  if (JSON.stringify(keys) !== JSON.stringify(LINE_KEYS)) return { kind: 'CORRUPT', step: 2, detail: `keys ${keys.join(',')}` };
  if (o['format'] !== SPOOL_LINE_FORMAT) return { kind: 'CORRUPT', step: 2, detail: 'unknown format' };
  const binding = o['binding'];
  const database = o['database'];
  const process = o['process'];
  const schemaVersion = o['schema_version'];
  const type = o['type'];
  const spoolId = o['spool_id'];
  const chainId = o['chain_id'];
  const payload = o['payload'];
  const refs = o['payload_refs'];
  const lineHash = o['line_hash'];
  if (
    (binding !== 'paper' && binding !== 'live') ||
    typeof database !== 'string' ||
    !(database === `granivan_${binding}` || isTestDatabaseName(database, binding)) ||
    typeof process !== 'string' ||
    !PROCESS_NAME_RE.test(process) ||
    typeof schemaVersion !== 'number' ||
    !Number.isSafeInteger(schemaVersion) ||
    schemaVersion < 1 ||
    typeof type !== 'string' ||
    !RECORD_TYPE_RE.test(type) ||
    typeof spoolId !== 'string' ||
    !UUID_V4_RE.test(spoolId) ||
    !isChainId(chainId) ||
    typeof payload !== 'string' ||
    typeof refs !== 'string' ||
    typeof lineHash !== 'string' ||
    !/^[0-9a-f]{64}$/.test(lineHash)
  ) {
    return { kind: 'CORRUPT', step: 2, detail: 'a field has the wrong type or pattern' };
  }
  const base = { spoolId, process, binding: binding as Binding, database, chainId, type, schemaVersion, payloadText: payload, payloadRefsText: refs };
  if (contentId(SPOOL_LINE_FORMAT, lineObject(base)) !== lineHash) return { kind: 'CORRUPT', step: 3, detail: 'line_hash does not recompute' };
  if (!isCanonicalText(payload) || payload[0] !== '{') return { kind: 'CORRUPT', step: 4, detail: 'payload is not a canonical JSON object' };
  try {
    if (prepareRefs(parseJson(refs)) !== refs) return { kind: 'CORRUPT', step: 4, detail: 'payload_refs is not canonical' };
  } catch {
    return { kind: 'CORRUPT', step: 4, detail: 'payload_refs is not an array of {licence, sha256}' };
  }
  const def = registry.get(type, schemaVersion);
  if (def === undefined) return { kind: 'CORRUPT', step: 4, detail: `${type} v${schemaVersion} is not registered` };
  const checked = def.schema.safeParse(parseJson(payload));
  if (!checked.success) return { kind: 'CORRUPT', step: 4, detail: `${type} v${schemaVersion} refused the payload` };
  if (canonicalJsonText(checked.data) !== payload) return { kind: 'CORRUPT', step: 4, detail: 'the schema changed the payload' };
  if (process !== ctx.process) return { kind: 'NOT_OWNED', detail: `written by ${process}` };
  if (binding !== ctx.binding || database !== ctx.database) return { kind: 'BINDING_MISMATCH', detail: `${binding}/${database}` };
  return { kind: 'OK', line: { ...base, lineHash } };
}
