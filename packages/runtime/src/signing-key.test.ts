// The ticket keys' readiness checks (Step 1d item 11; G28): the validator's signing_key and
// the executor's ticket_public_key, over a temporary secrets root with throwaway keys.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateKeyPairPem, lookupProcess, type OrderPathProcess } from '@granivan/core';
import { signingKeyCheck, ticketPublicKeyCheck } from './signing-key.ts';

const validator = lookupProcess('validator-paper') as OrderPathProcess;
const executor = lookupProcess('executor-paper') as OrderPathProcess;

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'granivan-keys-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const put = (name: string, text: string, mode = 0o400) => {
  writeFileSync(path.join(root, name), text);
  chmodSync(path.join(root, name), mode);
};

test('signing_key: absent, wrong mode, empty, a public key, then a private key', async () => {
  const pair = generateKeyPairPem();
  const check = signingKeyCheck(root, validator);
  expect(check.name).toBe('signing_key');
  expect(await check.run(new AbortController().signal)).toEqual({ status: 'error', code: 'SIGNING_KEY_ABSENT' });
  put('ticket-signing-key-paper', pair.privatePem, 0o440);
  expect(await check.run(new AbortController().signal)).toEqual({ status: 'error', code: 'SECRET_FILE_MODE' });
  rmSync(path.join(root, 'ticket-signing-key-paper'));
  put('ticket-signing-key-paper', '');
  expect(await check.run(new AbortController().signal)).toEqual({ status: 'error', code: 'SECRET_FILE_INVALID' });
  rmSync(path.join(root, 'ticket-signing-key-paper'), { force: true });
  put('ticket-signing-key-paper', pair.publicPem);
  expect(await check.run(new AbortController().signal)).toEqual({ status: 'error', code: 'TICKET_KEY_INVALID' });
  rmSync(path.join(root, 'ticket-signing-key-paper'), { force: true });
  put('ticket-signing-key-paper', pair.privatePem);
  expect(await check.run(new AbortController().signal)).toEqual({ status: 'ok' });
});

test('ticket_public_key: absent, a private key, then a public key; a process without the declaration reads absent', async () => {
  const pair = generateKeyPairPem();
  const check = ticketPublicKeyCheck(root, executor);
  expect(check.name).toBe('ticket_public_key');
  expect(await check.run(new AbortController().signal)).toEqual({ status: 'error', code: 'TICKET_PUBLIC_KEY_ABSENT' });
  put('ticket-public-key-paper', pair.privatePem);
  expect(await check.run(new AbortController().signal)).toEqual({ status: 'error', code: 'TICKET_KEY_INVALID' });
  rmSync(path.join(root, 'ticket-public-key-paper'), { force: true });
  put('ticket-public-key-paper', pair.publicPem);
  expect(await check.run(new AbortController().signal)).toEqual({ status: 'ok' });
  expect(await ticketPublicKeyCheck(root, validator).run(new AbortController().signal)).toEqual({ status: 'error', code: 'TICKET_PUBLIC_KEY_ABSENT' });
});
