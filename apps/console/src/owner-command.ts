// `granivan halt` and `granivan command sign` (Step 1g items 7 and 8; §9.3, §15; G39, G40;
// OD-07; the owner's ruling of 2026-12-12, Step 1R).
//
// - `halt --dir <owner-control dir>` writes the HALT sentinel, and only that: its presence holds
//   HALTED at the Executor. No console role may insert into owner_command, so the console's
//   HALT is the sentinel alone. Removing the file lifts nothing.
// - `command sign <lift|unfreeze|ladder|adopt> ...` signs an owner command with the stub owner
//   key (the hard-caps signer's, until Step 4h) and writes it into `<dir>/commands/`, where the
//   Executor verifies it when it runs (G39): the binding, the account, a fresh nonce, the time
//   it is issued (`--issued-at`, a UTC instant the operator gives: the console reads no clock
//   for anything it signs) and an expiry four minutes later (§15.5: at most five).
// It reads no environment variable and no prompt; the private key stays with the operator and
// is refused inside a git work tree or with group or other bits (G28).
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { GranivanError, Instant, canonicalJsonText, ownerCommandId, privateKeyFromPem, signOwnerCommand, type SignedCommandBody } from '@granivan/core';
import { refuseUnsafeKeyFile, writeExclusive, type Io } from './hard-caps.ts';

/** The sentinel's and the commands' names in the owner-control directory (the Executor's HALT_STORE). */
export const SENTINEL = 'HALT';
export const COMMANDS = 'commands';
/** How long a signed command lives (§15.5: at most five minutes). */
export const COMMAND_LIFE_MICROS = 240_000_000n;

const args = (detail: string): GranivanError => new GranivanError('CONSOLE_ARGS_INVALID', detail);

function directory(dir: string): string {
  let ok: boolean;
  try {
    ok = statSync(dir).isDirectory();
  } catch {
    ok = false;
  }
  if (!ok) throw args(`${dir} is not a directory`);
  return dir;
}

export function halt(dir: string, io: Io): void {
  const file = path.join(directory(dir), SENTINEL);
  if (existsSync(file)) {
    io.out(`halt: ${file} is already present; the Executor holds HALTED`);
    return;
  }
  writeExclusive(file, 'HALT\n', 0o444);
  io.out(`halt: wrote ${file}; the Executor holds HALTED at its next pass. Removing it lifts nothing: lift with a signed command.`);
}

type Options = Record<string, string | undefined>;

function bodyOf(kind: string, o: Options, need: (k: string) => string): SignedCommandBody {
  let issued: Instant;
  try {
    issued = Instant.parse(need('issued-at'));
  } catch (err) {
    if (err instanceof GranivanError) throw err;
    throw args('--issued-at must be a UTC instant, as `date -u +%Y-%m-%dT%H:%M:%S.000000Z` prints it');
  }
  const header = {
    schema_version: 1 as const,
    binding: need('binding') as 'paper' | 'live',
    account_alias: need('account'),
    reason: need('reason'),
    nonce: randomBytes(32).toString('hex'),
    issued_at: issued.toString(),
    expires_at: issued.plusMicros(COMMAND_LIFE_MICROS).toString(),
  };
  if (header.binding !== 'paper') throw args('--binding must be paper in this phase (G41)');
  switch (kind) {
    case 'lift':
      return { kind: 'LIFT', ...header, code: need('code') };
    case 'unfreeze':
      return { kind: 'UNFREEZE', ...header, structure_id: need('structure') };
    case 'ladder':
      return { kind: 'LADDER_MOVE', ...header, venue: need('venue'), strategy: need('strategy'), ladder_binding: need('ladder-binding'), authority: need('authority') };
    case 'adopt':
      return { kind: 'ADOPT_POSITION', ...header, contract_key: need('contract-key'), quantity: need('quantity') };
    default:
      throw args(`usage: granivan command sign lift|unfreeze|ladder|adopt (not ${kind}; ${String(Object.keys(o).length)} options)`);
  }
}

export function signCommand(kind: string, o: Options, io: Io): void {
  const need = (k: string): string => {
    const v = o[k];
    if (typeof v !== 'string' || v === '') throw args(`--${k} is required`);
    return v;
  };
  const privatePath = need('private-key');
  refuseUnsafeKeyFile(privatePath);
  const dir = path.join(directory(need('dir')), COMMANDS);
  directory(dir);
  let key: Uint8Array;
  try {
    key = privateKeyFromPem(readFileSync(privatePath, 'utf8'));
  } catch {
    throw new GranivanError('HARD_CAPS_KEY_UNSAFE', `${privatePath} is not one Ed25519 private key`);
  }
  let signed;
  try {
    signed = signOwnerCommand(key, bodyOf(kind, o, need));
  } catch (err) {
    if (err instanceof GranivanError) throw err;
    throw new GranivanError('SCHEMA_INVALID', 'the command is outside its schema (a reason of 3 to 500 characters, a code, structure, venue, strategy or alias in its shape)');
  }
  const id = ownerCommandId(signed.body);
  const out = path.join(dir, `${id}.json`);
  writeExclusive(out, canonicalJsonText(signed), 0o444);
  io.out(`command sign: wrote ${out} (${signed.body.kind}, expires ${signed.body.expires_at})`);
}

const OPTIONS = ['private-key', 'dir', 'issued-at', 'binding', 'account', 'reason', 'code', 'structure', 'venue', 'strategy', 'ladder-binding', 'authority', 'contract-key', 'quantity'] as const;

/** `granivan halt ...` and `granivan command sign ...`; returns the exit status. */
export function ownerCommand(command: 'halt' | 'command', argv: readonly string[], io: Io): number {
  const [sub, ...rest] = command === 'halt' ? ['halt', ...argv] : argv;
  const [kind, ...flags] = command === 'halt' ? ['', ...rest] : rest;
  const { values } = (() => {
    try {
      return parseArgs({ args: [...flags], options: Object.fromEntries(OPTIONS.map((k) => [k, { type: 'string' as const }])), strict: true, allowPositionals: false });
    } catch {
      throw args('unknown or malformed option');
    }
  })();
  const o = values as Options;
  if (command === 'halt') {
    const dir = o['dir'];
    if (dir === undefined || dir === '') throw args('--dir is required');
    halt(dir, io);
    return 0;
  }
  if (sub !== 'sign' || kind === undefined) throw args('usage: granivan command sign lift|unfreeze|ladder|adopt --private-key <file> --dir <owner-control dir> ...');
  signCommand(kind, o, io);
  return 0;
}
