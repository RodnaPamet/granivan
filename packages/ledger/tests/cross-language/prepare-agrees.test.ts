// X7 (Step 0d2, spec 3.3): about thirty JSON-expressible inputs through TypeScript
// prepareRecord and Python prepare_record (the driver child): the same texts, or the same
// refusal code. Every Python refusal must come from prepare_record itself (stage "prepare"),
// not from the driver's transport. Excluded, as an input-language difference rather than a
// ledger one: `2.0`, a float in Python and the integer 2 in JavaScript.
import { codeOf } from '@granivan/core';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { prepareRecord, type LedgerRecordInput } from '../../src/record.ts';
import { startDriver } from './driver.ts';
import type { JsonLineChild } from '../../../../tests/helpers/python-child.ts';

jest.setTimeout(60_000);

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
// Built from parts, so this file does not match .secret-patterns itself.
const HEX_KEY = ['0123456789abcdef0123456789abcdef', '0123456789abcdef0123456789abcdef'].join('');
const KEY_NAME = ['private', '_key'].join('');

interface Case {
  readonly name: string;
  readonly chainId?: string;
  readonly type?: string;
  readonly schemaVersion?: number;
  readonly payload: unknown;
  readonly refs?: unknown;
}

const ok = { kind: 'SYNTHETIC', note: 'hello', n: 3 };
const CASES: readonly Case[] = [
  { name: 'valid', payload: ok },
  { name: 'valid, n null', payload: { ...ok, n: null } },
  { name: 'valid, unicode and escapes', payload: { ...ok, note: 'é 中 😀 \u0000 "\\\b\f\n\r\t\u001f \u007f   /' } },
  { name: 'valid queue sample', type: 'system.queue-sample', payload: { period: '2026-12-10' } },
  { name: 'unknown type', type: 'nope', payload: ok },
  { name: 'wrong version', schemaVersion: 2, payload: ok },
  { name: 'bad chain id', chainId: 'acct-1', payload: ok },
  { name: 'account chain id', chainId: '0b0e8f46-5f5a-4f6e-9d1a-0c2e9b1d7a11', payload: ok },
  { name: 'missing n', payload: { kind: 'SYNTHETIC', note: 'x' } },
  { name: 'missing note', payload: { kind: 'SYNTHETIC', n: 1 } },
  { name: 'extra key', payload: { ...ok, extra: 'x' } },
  { name: 'wrong kind', payload: { ...ok, kind: 'OTHER' } },
  { name: 'empty note', payload: { ...ok, note: '' } },
  { name: 'string "5" for n', payload: { ...ok, n: '5' } },
  { name: 'true for n', payload: { ...ok, n: true } },
  { name: 'negative n', payload: { ...ok, n: -1 } },
  { name: 'a non-integer number', payload: { ...ok, n: 1.5 } },
  { name: 'an integer beyond 2^53-1', payload: { ...ok, n: 2 ** 53 } },
  { name: 'a non-object payload', payload: ['x'] },
  { name: 'a nested float under an extra key', payload: { ...ok, x: { y: 0.25 } } },
  { name: 'one ref', payload: ok, refs: [{ sha256: A, licence: 'IBKR' }] },
  { name: 'unsorted refs', payload: ok, refs: [{ sha256: B, licence: 'THETADATA' }, { sha256: B, licence: 'IBKR' }, { sha256: A, licence: 'IBKR' }] },
  { name: 'duplicate ref', payload: ok, refs: [{ sha256: A, licence: 'IBKR' }, { sha256: A, licence: 'IBKR' }] },
  { name: 'bad licence', payload: ok, refs: [{ sha256: A, licence: 'BLOOMBERG' }] },
  { name: 'bad sha256', payload: ok, refs: [{ sha256: 'x', licence: 'IBKR' }] },
  { name: 'ref with an extra key', payload: ok, refs: [{ sha256: A, licence: 'IBKR', x: 1 }] },
  { name: 'refs not an array', payload: ok, refs: 'none' },
  { name: '20,000 refs', payload: ok, refs: Array.from({ length: 20_000 }, (_, i) => ({ sha256: i.toString(16).padStart(64, '0'), licence: 'OWN' })) },
  { name: 'a note at the 32,768 limit', payload: { ...ok, note: 'x'.repeat(32_768) } },
  { name: 'a note past the limit', payload: { ...ok, note: 'x'.repeat(32_769) } },
  { name: 'a planted secret', payload: { ...ok, note: `${KEY_NAME}=${HEX_KEY}` } },
];

function tsOutcome(c: Case): unknown {
  const input = {
    chainId: c.chainId ?? 'system',
    type: c.type ?? 'ledger-synthetic',
    schemaVersion: c.schemaVersion ?? 1,
    payload: c.payload,
    payloadRefs: c.refs ?? [],
  } as unknown as LedgerRecordInput;
  try {
    const p = prepareRecord(input, LEDGER_RECORD_TYPES);
    return { payloadText: p.payloadText, payloadRefsText: p.payloadRefsText };
  } catch (err) {
    return { code: codeOf(err) ?? (err as { code?: string }).code ?? 'UNCODED' };
  }
}

let driver: JsonLineChild;
beforeAll(() => {
  driver = startDriver();
});
afterAll(async () => {
  await driver.close();
});

test.each(CASES.map((c) => [c.name, c] as const))('%s: TypeScript and Python agree', async (_name, c) => {
  const reply = await driver.send({
    cmd: 'prepare',
    record: { chain_id: c.chainId ?? 'system', type: c.type ?? 'ledger-synthetic', schema_version: c.schemaVersion ?? 1, payload: c.payload, payload_refs: c.refs ?? [] },
  });
  const ts = tsOutcome(c);
  if (reply['ok'] === true) {
    expect({ payloadText: reply['payload_text'], payloadRefsText: reply['payload_refs_text'] }).toEqual(ts);
  } else {
    expect(reply['stage']).toBe('prepare');
    expect({ code: reply['code'] }).toEqual(ts);
  }
});

test('the cases cover both outcomes and the codes the prompt names', () => {
  const codes = CASES.map(tsOutcome).map((o) => (o as { code?: string }).code ?? 'ok');
  expect(codes).toEqual(expect.arrayContaining(['ok', 'CANONICAL_VALUE_REFUSED', 'LEDGER_PAYLOAD_SCHEMA_INVALID', 'LEDGER_TYPE_UNKNOWN', 'LEDGER_PAYLOAD_SECRET', 'LEDGER_RECORD_TOO_LARGE', 'LEDGER_LICENCE_UNKNOWN', 'LEDGER_ARGUMENT_INVALID']));
});

test('a line the transport refuses is stage "transport", never a ledger code', async () => {
  const refused = { ok: false, stage: 'transport', code: 'DRIVER_TRANSPORT_INVALID' };
  expect(await driver.sendRaw('{"cmd":"prepare","cmd":"prepare"}')).toEqual(refused);
  expect(await driver.sendRaw('not json')).toEqual(refused);
  expect(await driver.sendRaw('{"cmd":"prepare","record":{"payload":NaN}}')).toEqual(refused);
  expect(await driver.send({ cmd: 'no-such-command' })).toEqual(refused);
});
