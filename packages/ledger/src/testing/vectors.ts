// The ledger's cross-language vectors (Step 0d, spec 2.11), built from the TypeScript
// implementation. scripts/generate-vectors.ts writes them; src/hash.test.ts and
// src/spool/line.test.ts check the committed files are current; the SQL function and
// Step 0d2's Python check the same files.
//
// The record-hash cases use the same fields as the independent drafts of 2026-12-10
// (docs/plans/prep/0c-0f/vectors/record-hash-v1.json), so the hashes must agree with them.
// The hash covers any text, so these payloads need not pass a record type's schema. The
// spool-line cases do pass ledger-synthetic v1, since the reader checks the schema.
import { canonicalJsonText } from '@granivan/core';
import { recordHash, recordHashPreimage, ZERO_HASH, type RecordHashFields } from '../hash.ts';
import type { ChainId } from '../chain-id.ts';
import { encodeSpoolLine, type SpoolContext } from '../spool/line.ts';

const SPOOL = (n: number): string => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const AT = '2026-12-09T00:00:00.000000Z';
const ACCOUNT = '6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7';

function base(n: number): RecordHashFields {
  return {
    chainId: 'system',
    seq: 1n,
    prevHash: ZERO_HASH,
    type: 'ledger-synthetic',
    schemaVersion: 1,
    payload: '{"n":1}',
    payloadRefs: '[]',
    writtenAt: AT,
    spoolId: SPOOL(n),
  };
}

function hashCases(): { name: string; f: RecordHashFields }[] {
  const cases: { name: string; f: RecordHashFields }[] = [
    { name: 'genesis on system', f: base(1) },
    { name: 'account chain', f: { ...base(2), chainId: ACCOUNT } },
    { name: 'seq at 2^63-1', f: { ...base(3), seq: 9_223_372_036_854_775_807n, prevHash: '1'.repeat(64) } },
    { name: 'large schema_version', f: { ...base(4), schemaVersion: 2_147_483_647 } },
    { name: 'payload with e-acute, CJK and an astral emoji', f: { ...base(5), payload: '{"text":"é中😀"}' } },
    { name: 'payload holding the escape \\u0000', f: { ...base(6), payload: '{"text":"a\\u0000b"}' } },
    { name: 'payload of 300 bytes', f: { ...base(7), payload: `{"pad":"${'x'.repeat(290)}"}` } },
    { name: 'payload of 70000 bytes', f: { ...base(8), payload: `{"pad":"${'y'.repeat(69_990)}"}` } },
    {
      name: 'two refs',
      f: {
        ...base(9),
        payloadRefs: canonicalJsonText([
          { licence: 'IBKR', sha256: 'a'.repeat(64) },
          { licence: 'OWN', sha256: 'b'.repeat(64) },
        ]),
      },
    },
    { name: 'written_at .999999', f: { ...base(10), writtenAt: '2026-12-09T23:59:59.999999Z' } },
  ];
  let prev = ZERO_HASH;
  for (let i = 1; i <= 3; i++) {
    const f: RecordHashFields = {
      ...base(100 + i),
      seq: BigInt(i),
      prevHash: prev,
      payload: `{"n":${i}}`,
      writtenAt: `2026-12-09T00:00:0${i}.000000Z`,
    };
    cases.push({ name: `linked chain record ${i}`, f });
    prev = recordHash(f);
  }
  return cases;
}

function recordHashFile(): string {
  const cases = hashCases().map(({ name, f }) => {
    const preimage = Buffer.from(recordHashPreimage(f));
    return {
      name,
      fields: {
        chain_id: f.chainId,
        seq: f.seq.toString(),
        prev_hash: f.prevHash,
        type: f.type,
        schema_version: String(f.schemaVersion),
        payload: f.payload,
        payload_refs: f.payloadRefs,
        written_at: f.writtenAt,
        spool_id: f.spoolId,
      },
      record_hash: recordHash(f),
      ...(preimage.length < 1024 ? { preimage_hex: preimage.toString('hex') } : {}),
    };
  });
  return `${JSON.stringify({ format: 'granivan.ledger-record-hash-vectors/1', domain: 'granivan.ledger-record/1', cases }, null, 1)}\n`;
}

const CTX: SpoolContext = { process: 'worker-paper', binding: 'paper', database: 'granivan_paper' };

function synthetic(note: string, n: number): string {
  return canonicalJsonText({ kind: 'SYNTHETIC', note, n });
}

function line(ctx: SpoolContext, chainId: string, payload: string, refs: string, spool: number): string {
  const { bytes } = encodeSpoolLine(
    { chainId: chainId as ChainId, type: 'ledger-synthetic', schemaVersion: 1, payloadText: payload, payloadRefsText: refs },
    SPOOL(spool),
    ctx,
  );
  return Buffer.from(bytes).toString('utf8');
}

function spoolLineFile(): string {
  const twoRefs = canonicalJsonText([
    { licence: 'IBKR', sha256: 'a'.repeat(64) },
    { licence: 'OWN', sha256: 'b'.repeat(64) },
  ]);
  const valid = [
    { name: 'system chain, paper', line: line(CTX, 'system', synthetic('one', 1), '[]', 201) },
    { name: 'account chain', line: line(CTX, ACCOUNT, synthetic('two', 2), '[]', 202) },
    { name: 'payload with e-acute, CJK and an astral emoji', line: line(CTX, 'system', synthetic('é中😀', 3), '[]', 203) },
    { name: 'two refs', line: line(CTX, 'system', synthetic('four', 4), twoRefs, 204) },
    {
      name: 'live binding',
      line: line({ process: 'executor-live', binding: 'live', database: 'granivan_live' }, 'system', synthetic('five', 5), '[]', 205),
    },
  ].map((v) => ({ ...v, line_hash: (JSON.parse(v.line) as { line_hash: string }).line_hash }));
  const good = (valid[0] as { line: string }).line;
  const second = (valid[1] as { line: string }).line;
  const withHash = (l: string, h: string) => l.replace(/"line_hash":"[0-9a-f]{64}"/, `"line_hash":"${h}"`);
  const reader = [
    { name: 'a valid line', text: good, expect: 'OK' },
    { name: 'last line without its newline', text: good.slice(0, -1), expect: 'TORN', where: 'tail', file: 'closed' },
    { name: 'last line cut mid-object', text: good.slice(0, 40), expect: 'TORN', where: 'tail', file: 'closed' },
    { name: 'bad line_hash on the last line', text: withHash(good, '0'.repeat(64)), expect: 'TORN', where: 'tail', file: 'closed' },
    { name: 'bad line_hash before a good line', text: withHash(good, '0'.repeat(64)) + second, expect: 'CORRUPT', code: 'LEDGER_SPOOL_CORRUPT' },
    { name: 'non-canonical text (a space after a colon)', text: good.replace('"binding":', '"binding": ') + second, expect: 'CORRUPT', code: 'LEDGER_SPOOL_CORRUPT' },
    { name: 'a CRLF line ending', text: good.replace(/\n$/, '\r\n') + second, expect: 'CORRUPT', code: 'LEDGER_SPOOL_CORRUPT' },
    {
      name: 'payload that fails its registered schema',
      text: line(CTX, 'system', '{"n":1}', '[]', 206) + second,
      expect: 'CORRUPT',
      code: 'LEDGER_SPOOL_CORRUPT',
    },
    {
      name: 'written by another process',
      text: line({ ...CTX, process: 'executor-paper' }, 'system', synthetic('one', 1), '[]', 207),
      expect: 'NOT_OWNED',
      code: 'LEDGER_SPOOL_NOT_OWNED',
    },
    {
      name: 'another binding',
      text: line({ ...CTX, binding: 'live', database: 'granivan_live' }, 'system', synthetic('one', 1), '[]', 208),
      expect: 'BINDING_MISMATCH',
      code: 'LEDGER_SPOOL_BINDING_MISMATCH',
    },
  ];
  return `${JSON.stringify(
    {
      format: 'granivan.ledger-spool-line-vectors/1',
      domain: 'granivan.ledger-spool-line/1',
      reader_context: CTX,
      valid,
      reader,
      reader_note:
        'TORN cases are the last line of a closed file (cut by ftruncate); the same line in the active file is left for the next pass. CORRUPT cases sit before a valid line. The other-process and other-binding cases are judged against reader_context. Payloads are ledger-synthetic v1.',
    },
    null,
    1,
  )}\n`;
}

/** Repository-relative path -> file text. */
export function buildVectorFiles(): Record<string, string> {
  return {
    'evals/ledger/record-hash-v1.json': recordHashFile(),
    'evals/ledger/spool-line-v1.json': spoolLineFile(),
  };
}
