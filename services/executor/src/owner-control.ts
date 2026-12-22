// The owner's controls at the Executor (Step 1g items 4, 7 and 8; architecture §5.1, §5.3, §9.3,
// §15; G39, G40; OD-07). Run once a pass, after the lease and before anything is sent.
//
// HALT_STORE (OD-07's default): the database row plus the sentinel file.
//   - The sentinel `<owner_control_dir>/HALT`, in a host directory mounted read-only into
//     executor-paper only, written by `granivan halt` at the host console. Its presence holds
//     the HALT trigger (HALTED). Its absence means nothing: removing it lifts nothing; only the
//     owner's signed LIFT of HALT does, and that is refused while the sentinel is present.
//   - An owner_command row whose body names HALT (Step 1h's desk button) holds HALT too. Any
//     other owner_command row needs an owner signature the Executor verifies; one without is
//     recorded (IGNORED_UNSIGNED, OWNER_COMMAND_UNSIGNED) and ignored (G39, G40).
// Signed commands (LIFT, UNFREEZE, LADDER_MOVE, ADOPT_POSITION) arrive as an owner_command row
// (the body, the stub signature in `assertion`) or as a file `granivan command sign` wrote into
// `<owner_control_dir>/commands/` (no console role may insert into owner_command: owner ruling
// 2026-12-12). Each is verified here, when it runs (G39): schema, the stub signature, this
// binding and account, issued at most five minutes before it expires and not expired by the
// database clock, and a nonce never used. Each is taken once and recorded with its outcome in
// executor_owner_command, in the transaction that applies it.
//
// A directory that cannot be read reads HALTED for the pass (§5.3) and pages.
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  GranivanError,
  HALT_TRIGGER_CODE,
  Instant,
  OWNER_COMMAND_MAX_LIFE_MICROS,
  StubAssertion,
  canonicalJsonText,
  codeOf,
  decideLadderMove,
  namesHalt,
  readLadder,
  verifyOwnerCommand,
  type ErrorCode,
  type LadderReading,
  type SignedCommandBody,
} from '@granivan/core';
import {
  ExecutorRepository,
  LadderRepository,
  OwnerCommandPollRepository,
  OwnerCommandTakenRepository,
  TradingTriggerRepository,
  type AccountId,
  type CommandOutcome,
  type CommandSource,
  type Tx,
} from '@granivan/db';
import type { ExecutorDeps } from './deps.ts';
import { adoptPosition } from './reconciler.ts';

/** OD-07: where a HALT is stored. Both stores hold HALTED; neither's absence lifts it. */
export const HALT_STORE = Object.freeze({ databaseRow: true, sentinelFile: 'HALT', commandsDir: 'commands' } as const);

/** The most command files one pass takes, and the largest one read. */
const COMMAND_FILES_PER_PASS = 20;
const COMMAND_FILE_MAX_BYTES = 16_384;

export interface OwnerControlSettings {
  /** The owner-control directory (`executor.owner_control_dir`), mounted read-only. */
  readonly dir: string;
  /** `ladder_widen_dwell_s`, in microseconds: a widening waits this long after the last move. */
  readonly widenDwellMicros: bigint;
  /** The stub owner key's public half (`hard-caps-public-key-<binding>`); null when absent. */
  readonly publicKey: () => Promise<Uint8Array | null>;
}

export interface OwnerControlOutcome {
  /** The directory could not be read: the pass reads HALTED. */
  readonly unreadable: boolean;
  readonly sentinel: boolean;
  /** What this pass took, in order. */
  readonly taken: readonly { readonly source: CommandSource; readonly kind: string; readonly outcome: CommandOutcome; readonly code: ErrorCode | null }[];
}

type Applied = { readonly outcome: CommandOutcome; readonly code: ErrorCode | null; readonly detail: string; readonly nonce: string | null };
const ignored = (detail: string): Applied => ({ outcome: 'IGNORED_UNSIGNED', code: 'OWNER_COMMAND_UNSIGNED', detail, nonce: null });
const refused = (code: ErrorCode, detail: string, nonce: string): Applied => ({ outcome: 'REFUSED', code, detail, nonce });

async function sentinelPresent(dir: string): Promise<boolean> {
  const s = await stat(dir);
  if (!s.isDirectory()) throw new GranivanError('OWNER_CONTROL_UNREADABLE', 'the owner-control path is not a directory');
  try {
    await stat(path.join(dir, HALT_STORE.sentinelFile));
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
}

async function commandFiles(dir: string): Promise<{ readonly sha: string; readonly text: string }[]> {
  const cdir = path.join(dir, HALT_STORE.commandsDir);
  let names: string[];
  try {
    names = await readdir(cdir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const out: { sha: string; text: string }[] = [];
  for (const n of names.filter((x) => /^[A-Za-z0-9._-]{1,128}\.json$/.test(x)).sort()) {
    const bytes = await readFile(path.join(cdir, n));
    if (bytes.length > COMMAND_FILE_MAX_BYTES) continue;
    out.push({ sha: createHash('sha256').update(bytes).digest('hex'), text: bytes.toString('utf8') });
  }
  return out;
}

/** The ladder of one (venue, strategy) as the Executor obeys it (one reader, G39). */
export async function ladderOf(deps: Pick<ExecutorDeps, 'binding' | 'accountAlias'>, publicKey: Uint8Array | null, tx: Tx, accountId: AccountId, venue: string, strategy: string): Promise<LadderReading & { readonly writtenAt: Date | null }> {
  const row = await LadderRepository.latest(tx, accountId, venue, strategy);
  if (row === null) return { ...readLadder(deps.binding, null), writtenAt: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.body) as unknown;
  } catch {
    parsed = null;
  }
  const v = verifyOwnerCommand(publicKey, parsed);
  const body = v.ok && v.command.kind === 'LADDER_MOVE' ? v.command : null;
  const verified = body !== null && v.ok && v.id === row.commandId && body.binding === deps.binding && body.account_alias === deps.accountAlias && body.venue === venue && body.strategy === strategy;
  const raw = (parsed as { body?: { ladder_binding?: unknown; authority?: unknown } } | null)?.body;
  return { ...readLadder(deps.binding, { verified, binding: raw?.ladder_binding, authority: raw?.authority }), writtenAt: row.writtenAt };
}

/** Applies one verified command in the caller's transaction; never sends anything. */
async function apply(deps: ExecutorDeps, settings: OwnerControlSettings, publicKey: Uint8Array | null, tx: Tx, accountId: AccountId, c: SignedCommandBody, id: string, signature: string, sentinel: boolean): Promise<Applied> {
  const now = await deps.dbNow(tx);
  const issued = Instant.parse(c.issued_at);
  const expires = Instant.parse(c.expires_at);
  if (c.binding !== deps.binding || c.account_alias !== deps.accountAlias) return ignored('the command names another binding or account');
  if (expires.compare(issued) <= 0 || expires.microsSince(issued) > OWNER_COMMAND_MAX_LIFE_MICROS) return ignored('the command lives longer than five minutes (§15.5)');
  if (now.compare(expires) >= 0) return ignored('the command expired by the database clock');
  if (await OwnerCommandTakenRepository.nonceUsed(tx, accountId, c.nonce)) return ignored('the nonce was used');
  switch (c.kind) {
    case 'LIFT': {
      if (c.code === HALT_TRIGGER_CODE && sentinel) return refused('OWNER_COMMAND_REFUSED', 'HALT cannot be lifted while the sentinel is present', c.nonce);
      if (c.code === 'ORDER_OUTCOME_UNKNOWN') {
        const unknown = await ExecutorRepository.journalInStates(tx, accountId, ['UNKNOWN']);
        if (unknown.rows.length > 0 || unknown.truncated) return refused('OWNER_COMMAND_REFUSED', 'an UNKNOWN order is not reconciled yet (§5.5)', c.nonce);
      }
      const n = await TradingTriggerRepository.clearCode(tx, accountId, c.code);
      if (n === 0) return refused('OWNER_COMMAND_REFUSED', `nothing held with code ${c.code}`, c.nonce);
      return { outcome: 'APPLIED', code: null, detail: `lifted ${String(n)} held row(s) of ${c.code}: ${c.reason}`, nonce: c.nonce };
    }
    case 'UNFREEZE': {
      const rows = await ExecutorRepository.journalOfStructure(tx, accountId, c.structure_id);
      if (rows.some((r) => r.state === 'UNKNOWN')) return refused('OWNER_COMMAND_REFUSED', 'the structure has an UNKNOWN order', c.nonce);
      const n = await TradingTriggerRepository.clearStructure(tx, accountId, c.structure_id);
      if (n === 0) return refused('OWNER_COMMAND_REFUSED', 'the structure is not frozen', c.nonce);
      return { outcome: 'APPLIED', code: null, detail: `unfroze ${c.structure_id} (${String(n)} row(s)): ${c.reason}`, nonce: c.nonce };
    }
    case 'LADDER_MOVE': {
      const current = await ladderOf(deps, publicKey, tx, accountId, c.venue, c.strategy);
      const since = current.writtenAt === null ? null : now.microsSince(Instant.fromEpochMillis(current.writtenAt.getTime()));
      const d = decideLadderMove({ processBinding: deps.binding, current, toBinding: c.ladder_binding, toAuthority: c.authority, sinceLastMoveMicros: since, dwellMicros: settings.widenDwellMicros });
      if (!d.ok) return refused('LADDER_MOVE_REFUSED', `the move is refused: ${d.reason}`, c.nonce);
      await LadderRepository.store(tx, accountId, { venue: c.venue, strategy: c.strategy, commandId: id, body: canonicalJsonText({ schema_version: 1, body: c, signature }) });
      return { outcome: 'APPLIED', code: null, detail: `${d.direction} ${c.venue}/${c.strategy} to ${c.ladder_binding}/${c.authority}: ${c.reason}`, nonce: c.nonce };
    }
    case 'ADOPT_POSITION':
      try {
        adoptPosition();
      } catch (err) {
        return refused(codeOf(err) ?? 'ADOPT_POSITION_UNAVAILABLE', 'verified; adopting a broker position is not built yet (G10)', c.nonce);
      }
      return refused('ADOPT_POSITION_UNAVAILABLE', 'verified; adopting a broker position is not built yet (G10)', c.nonce);
  }
}

/** One command: verify, apply and record, in one transaction. */
async function takeOne(deps: ExecutorDeps, settings: OwnerControlSettings, publicKey: Uint8Array | null, accountId: AccountId, source: CommandSource, sourceId: string, signed: unknown, sentinel: boolean) {
  const v = verifyOwnerCommand(publicKey, signed);
  const kind = v.ok ? v.command.kind : kindOf(signed);
  const result = await deps.db.transaction(async (tx) => {
    if (await OwnerCommandTakenRepository.taken(tx, accountId, source, sourceId)) return null;
    const a: Applied = v.ok ? await apply(deps, settings, publicKey, tx, accountId, v.command, v.id, v.signature, sentinel) : ignored(`the signature did not verify (${v.reason})`);
    await OwnerCommandTakenRepository.record(tx, accountId, { source, sourceId, kind, outcome: a.outcome, code: a.code, nonce: a.outcome === 'IGNORED_UNSIGNED' ? null : a.nonce, detail: a.detail });
    return a;
  });
  if (result === null) return null;
  const level = result.outcome === 'APPLIED' ? 'info' : 'warn';
  deps.log[level]('executor.owner_command', { source, kind, outcome: result.outcome, code: result.code ?? 'NONE' });
  return { source, kind, outcome: result.outcome, code: result.code };
}

function kindOf(x: unknown): string {
  const k = (x as { body?: { kind?: unknown } } | null)?.body?.kind;
  return typeof k === 'string' && /^[A-Z][A-Z_]{0,31}$/.test(k) ? k : 'UNKNOWN';
}

async function holdHalt(deps: ExecutorDeps, tx: Tx, accountId: AccountId): Promise<boolean> {
  return TradingTriggerRepository.hold(tx, accountId, { code: HALT_TRIGGER_CODE, scope: 'ACCOUNT', structureId: null, once: true });
}

/** The owner-control step of one pass. Throws only when the database cannot be written. */
export async function ownerControlStep(deps: ExecutorDeps, settings: OwnerControlSettings, accountId: AccountId): Promise<OwnerControlOutcome> {
  let sentinel: boolean;
  let files: { readonly sha: string; readonly text: string }[];
  try {
    sentinel = await sentinelPresent(settings.dir);
    files = (await commandFiles(settings.dir)).slice(0, COMMAND_FILES_PER_PASS);
  } catch {
    deps.log.page('executor.owner_control_unreadable', 'OWNER_CONTROL_UNREADABLE', {});
    return { unreadable: true, sentinel: false, taken: [] };
  }
  if (sentinel && (await deps.db.transaction((tx) => holdHalt(deps, tx, accountId)))) deps.log.page('executor.halted', 'TRADING_STATE_FORBIDS', { store: 'sentinel' });
  const publicKey = await settings.publicKey().catch(() => null);
  const taken: OwnerControlOutcome['taken'][number][] = [];
  for (const f of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(f.text) as unknown;
    } catch {
      parsed = null;
    }
    const t = await takeOne(deps, settings, publicKey, accountId, 'COMMAND_FILE', f.sha, parsed, sentinel);
    if (t !== null) taken.push(t);
  }
  const rows = await deps.db.transaction((tx) => OwnerCommandPollRepository.untaken(tx, accountId));
  for (const r of rows) {
    let body: unknown;
    try {
      body = JSON.parse(r.body) as unknown;
    } catch {
      body = null;
    }
    if (namesHalt(body)) {
      const held = await deps.db.transaction(async (tx) => {
        const h = await holdHalt(deps, tx, accountId);
        await OwnerCommandTakenRepository.record(tx, accountId, { source: 'OWNER_COMMAND', sourceId: r.commandId, kind: 'HALT', outcome: 'APPLIED', code: null, nonce: null, detail: 'HALT (a narrowing acts unsigned, G40)' });
        return h;
      });
      if (held) deps.log.page('executor.halted', 'TRADING_STATE_FORBIDS', { store: 'owner_command' });
      taken.push({ source: 'OWNER_COMMAND', kind: 'HALT', outcome: 'APPLIED', code: null });
      continue;
    }
    const assertion = r.assertion === null ? null : StubAssertion.safeParse(safeJson(r.assertion));
    const signed = assertion?.success === true ? { schema_version: 1, body, signature: assertion.data.signature } : { schema_version: 1, body, signature: null };
    const t = await takeOne(deps, settings, publicKey, accountId, 'OWNER_COMMAND', r.commandId, signed, sentinel);
    if (t !== null) taken.push(t);
  }
  return { unreadable: false, sentinel, taken };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** The production ladder reader: the newest stored row, verified with the stub owner key (G39). */
export function ladderReader(deps: Pick<ExecutorDeps, 'db' | 'binding' | 'accountAlias'>, publicKey: () => Promise<Uint8Array | null>): ExecutorDeps['ladder'] {
  return async (accountId, venue, strategy) => {
    const key = await publicKey().catch(() => null);
    return deps.db.transaction((tx) => ladderOf(deps, key, tx, accountId, venue, strategy));
  };
}
