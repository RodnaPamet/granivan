// Trading state v0 and the execution ladder at the Executor, on real Postgres and the ibkr fake
// over TCP (Step 1g items 4, 5, 7 and 8; G39, G40, G41; OD-07). One account per test
// (`state-01` to `state-12`, seed-paper.sql): each holds, lifts or moves its own ladder.
//
// - The ladder: DISABLED (nothing stored), DRY_RUN (builds the order, constructs no sender, by a
//   count of constructions), APPROVE_EACH (waits, never sent), AUTOMATIC (one construction).
// - Ladder moves are owner-signed command files, verified by the Executor: a widen of one rung
//   is stored; a widen of two rungs, a widen before the dwell and an unsigned widen are refused;
//   narrowing is instant; a stored row without a valid signature, an unrecognised authority and
//   an unrecognised binding read as the lowest values.
// - HALT: the sentinel holds HALTED and its removal lifts nothing; a HALT row in owner_command
//   holds HALTED; an unsigned row that is not HALT is recorded and ignored; a signed lift
//   clears every held row of its code, and is refused while the sentinel is present.
// - An owner-control directory that cannot be read reads HALTED.
// - Clock skew: an injected reference 2 s off holds CLOCK_SKEW (REDUCING); 0.5 s does not. The
//   reference is a function the test gives: no socket is opened (G49).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  Instant,
  canonicalJsonText,
  generateKeyPairPem,
  privateKeyFromPem,
  publicKeyFromPem,
  ownerCommandId,
  signOwnerCommand,
  type LadderAuthority,
  type LadderReading,
  type SignedCommandBody,
} from '@granivan/core';
import { ExecutorRepository, OwnerCommandRepository, OwnerCommandTakenRepository, type AccountId, type DbClient } from '@granivan/db';
import { connectAs, dbClientAs } from '../../../tests/helpers/db/harness.ts';
import { ladderReader } from '../src/owner-control.ts';
import { createExecutor } from '../src/run.ts';
import type { ExecutorDeps } from '../src/deps.ts';
import { accountOf, depsFor, executorDb, fakeState, issueTicket, sealStandIn, seedDay, startTcpFake, type TcpFake } from './fixture.ts';

jest.setTimeout(120_000);

const STRATEGY = 'spy-put-credit-skeleton';
const DWELL = 3_600_000_000n;
let db: DbClient;
let fake: TcpFake;
// A throwaway stub owner key for this file (G28: no key is committed).
const OWNER = (() => {
  const k = generateKeyPairPem();
  return { priv: privateKeyFromPem(k.privatePem), pub: publicKeyFromPem(k.publicPem) };
})();

beforeAll(async () => {
  db = executorDb();
  fake = await startTcpFake('ibkr');
});
afterAll(async () => {
  await fake.stop();
  await db.close();
});

async function sql<T extends Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  const c = await connectAs('executor', 'paper');
  try {
    return await c.query<T>(text, values);
  } finally {
    await c.close();
  }
}

const held = async (accountId: AccountId) =>
  (await sql<{ code: string }>('SELECT code FROM public.trading_trigger WHERE account_id = $1 AND cleared_at IS NULL ORDER BY code', [accountId])).map((r) => r.code);

const dbNow = async () => Instant.fromEpochMillis((await db.transaction((tx) => ExecutorRepository.databaseNow(tx))).getTime());

/** An owner-control directory with its commands folder. */
function controlDir(): { dir: string; commands: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'granivan-owner-control-'));
  const commands = path.join(dir, 'commands');
  mkdirSync(commands);
  return { dir, commands };
}

async function header(alias: string, life = 240_000_000n) {
  const now = await dbNow();
  return {
    schema_version: 1 as const,
    binding: 'paper' as const,
    account_alias: alias,
    reason: 'the owner says so',
    nonce: randomBytes(32).toString('hex'),
    issued_at: now.plusMicros(-1_000_000n).toString(),
    expires_at: now.plusMicros(life - 1_000_000n).toString(),
  };
}

const ladderMove = async (alias: string, authority: string, o: { strategy?: string; ladderBinding?: string } = {}): Promise<SignedCommandBody> => ({
  kind: 'LADDER_MOVE',
  ...(await header(alias)),
  venue: 'ibkr',
  strategy: o.strategy ?? STRATEGY,
  ladder_binding: o.ladderBinding ?? 'PAPER',
  authority,
});

/** Writes one command file as `granivan command sign` would. */
function drop(commands: string, signed: unknown): void {
  writeFileSync(path.join(commands, `${randomUUID()}.json`), canonicalJsonText(signed));
}

function harness(alias: string, dir: string, over: Partial<ExecutorDeps> = {}) {
  const h = depsFor(db, alias, fake.port, over);
  const ownerKey = async () => OWNER.pub;
  const deps: ExecutorDeps = {
    ...h.deps,
    ownerControl: { dir, widenDwellMicros: DWELL, publicKey: ownerKey },
    ladder: ladderReader({ db, binding: 'paper', accountAlias: alias }, ownerKey),
    ...over,
  };
  return { deps, logged: h.logged, ex: createExecutor(deps) };
}

const reading = (effective: LadderAuthority): LadderReading => ({ binding: 'PAPER', stored: effective, effective, narrowedBy: null });

describe('the ladder gates entries (§5.1)', () => {
  test('nothing stored reads DISABLED: the entry is refused AUTHORITY_DISABLED, recorded, never sent', async () => {
    const alias = 'state-01';
    const accountId = await accountOf(alias);
    await seedDay(fake, alias);
    const { dir } = controlDir();
    let constructed = 0;
    const { ex } = harness(alias, dir, { hooks: { senderConstructed: () => void constructed++ } });
    const issued = await issueTicket(alias, accountId, await sealStandIn(accountId));
    const before = (await fakeState(fake)).placed_count;
    try {
      const r = await ex.pass();
      expect(r.entries.find((e) => e.ticketId === issued.ticketId)).toMatchObject({ kind: 'REFUSED', code: 'AUTHORITY_DISABLED', final: true });
      expect(constructed).toBe(0);
      expect((await fakeState(fake)).placed_count).toBe(before);
      expect(await db.transaction((tx) => ExecutorRepository.refusalOf(tx, accountId, issued.ticketId))).toBe('AUTHORITY_DISABLED');
    } finally {
      await ex.release();
    }
  });

  test('DRY_RUN constructs no sender; APPROVE_EACH waits; AUTOMATIC constructs one', async () => {
    const alias = 'state-02';
    const accountId = await accountOf(alias);
    await seedDay(fake, alias);
    let constructed = 0;
    const run = async (rung: LadderAuthority) => {
      const h = depsFor(db, alias, fake.port, { ladder: async () => reading(rung), hooks: { senderConstructed: () => void constructed++ } });
      const ex = createExecutor(h.deps);
      const issued = await issueTicket(alias, accountId, await sealStandIn(accountId));
      try {
        const r = await ex.pass();
        return { out: r.entries.find((e) => e.ticketId === issued.ticketId), sent: r.entries.filter((e) => e.kind === 'SENT').length, logged: h.logged };
      } finally {
        await ex.release();
      }
    };
    const before = (await fakeState(fake)).placed_count;
    const dry = await run('DRY_RUN');
    expect(dry.out).toMatchObject({ kind: 'REFUSED', code: 'AUTHORITY_DRY_RUN', final: true });
    expect(dry.logged.some((l) => l.event === 'executor.entry_dry_run')).toBe(true);
    expect(constructed).toBe(0);
    expect((await fakeState(fake)).placed_count).toBe(before);
    // No journal row was reserved for it.
    expect(await sql('SELECT 1 FROM public.order_journal WHERE account_id = $1', [accountId])).toEqual([]);

    const wait = await run('APPROVE_EACH');
    expect(wait.out).toMatchObject({ kind: 'REFUSED', code: 'APPROVAL_SIGNATURE_MISSING', final: false });
    expect(constructed).toBe(0);

    // At AUTOMATIC the new ticket is sent, and so is the one that waited (still unexpired): one
    // sender per send, none before.
    const auto = await run('AUTOMATIC');
    expect(auto.out?.kind).toBe('SENT');
    expect(auto.sent).toBe(2);
    expect(constructed).toBe(2);
  });
});

describe('ladder moves are owner-signed and verified by the Executor (G39, G40)', () => {
  test('one rung is stored; two rungs, before the dwell and unsigned are refused; narrowing is instant', async () => {
    const alias = 'state-03';
    const accountId = await accountOf(alias);
    const { dir, commands } = controlDir();
    const { ex, deps } = harness(alias, dir);
    const effective = async (strategy = STRATEGY) => (await deps.ladder(accountId, 'ibkr', strategy)).effective;
    try {
      // Two rungs at once is refused; one rung is stored.
      drop(commands, signOwnerCommand(OWNER.priv, await ladderMove(alias, 'APPROVE_EACH')));
      let r = await ex.pass();
      expect(r.owner?.taken).toEqual([{ source: 'COMMAND_FILE', kind: 'LADDER_MOVE', outcome: 'REFUSED', code: 'LADDER_MOVE_REFUSED' }]);
      expect(await effective()).toBe('DISABLED');
      drop(commands, signOwnerCommand(OWNER.priv, await ladderMove(alias, 'DRY_RUN')));
      r = await ex.pass();
      expect(r.owner?.taken.map((t) => t.outcome)).toEqual(['APPLIED']);
      expect(await effective()).toBe('DRY_RUN');

      // The next widening before the dwell is refused; an unsigned one is recorded and ignored.
      drop(commands, signOwnerCommand(OWNER.priv, await ladderMove(alias, 'APPROVE_EACH')));
      const forged = signOwnerCommand(privateKeyFromPem(generateKeyPairPem().privatePem), await ladderMove(alias, 'APPROVE_EACH'));
      drop(commands, forged);
      drop(commands, { ...signOwnerCommand(OWNER.priv, await ladderMove(alias, 'APPROVE_EACH')), signature: '0'.repeat(128) });
      r = await ex.pass();
      expect(r.owner?.taken.map((t) => `${t.outcome}/${t.code ?? '-'}`).sort()).toEqual([
        'IGNORED_UNSIGNED/OWNER_COMMAND_UNSIGNED',
        'IGNORED_UNSIGNED/OWNER_COMMAND_UNSIGNED',
        'REFUSED/LADDER_MOVE_REFUSED',
      ]);
      expect(await effective()).toBe('DRY_RUN');

      // Narrowing acts at once, dwell or not.
      drop(commands, signOwnerCommand(OWNER.priv, await ladderMove(alias, 'DISABLED')));
      r = await ex.pass();
      expect(r.owner?.taken.map((t) => t.outcome)).toEqual(['APPLIED']);
      expect(await effective()).toBe('DISABLED');

      // Each file is taken once: the next pass takes nothing.
      expect((await ex.pass()).owner?.taken).toEqual([]);
      const recorded = await db.transaction((tx) => OwnerCommandTakenRepository.list(tx, accountId));
      expect(recorded).toHaveLength(6);
    } finally {
      await ex.release();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a widen past the dwell is stored; a move above the cap or to LIVE is refused', async () => {
    const alias = 'state-04';
    const accountId = await accountOf(alias);
    const { dir, commands } = controlDir();
    const { ex, deps } = harness(alias, dir, {});
    const shifted = harness(alias, dir, { dbNow: async (tx) => (await deps.dbNow(tx)).plusMicros(DWELL + 1_000_000n) });
    try {
      drop(commands, signOwnerCommand(OWNER.priv, await ladderMove(alias, 'DRY_RUN')));
      await ex.pass();
      await ex.release();
      // An hour and a second later by the database clock, the next rung is stored.
      const later = (await dbNow()).plusMicros(DWELL);
      drop(commands, signOwnerCommand(OWNER.priv, { ...(await ladderMove(alias, 'APPROVE_EACH')), issued_at: later.toString(), expires_at: later.plusMicros(240_000_000n).toString() } as SignedCommandBody));
      const r = await shifted.ex.pass();
      expect(r.owner?.taken.map((t) => t.outcome)).toEqual(['APPLIED']);
      expect((await deps.ladder(accountId, 'ibkr', STRATEGY)).effective).toBe('APPROVE_EACH');
      // LIVE is another stack: a move that names it is refused here.
      drop(commands, signOwnerCommand(OWNER.priv, { ...(await ladderMove(alias, 'DRY_RUN', { strategy: 'other', ladderBinding: 'LIVE' })), issued_at: later.toString(), expires_at: later.plusMicros(240_000_000n).toString() } as SignedCommandBody));
      const live = await shifted.ex.pass();
      expect(live.owner?.taken.map((t) => t.code)).toEqual(['LADDER_MOVE_REFUSED']);
    } finally {
      await shifted.ex.release();
      await ex.release();
    }
  });

  test('a stored row without a valid signature, an unrecognised authority and an unrecognised binding read as the lowest', async () => {
    const alias = 'state-05';
    const accountId = await accountOf(alias);
    const read = ladderReader({ db, binding: 'paper', accountAlias: alias }, async () => OWNER.pub);
    const store = async (strategy: string, signed: { body: SignedCommandBody; signature: string }, id: string) =>
      sql('INSERT INTO public.ladder_state (account_id, venue, strategy, command_id, body) VALUES ($1, $2, $3, $4, $5)', [accountId, 'ibkr', strategy, id, canonicalJsonText(signed)]);

    const good = signOwnerCommand(OWNER.priv, await ladderMove(alias, 'AUTOMATIC', { strategy: 'a' }));
    await store('a', good, ownerCommandId(good.body));
    expect((await read(accountId, 'ibkr', 'a')).effective).toBe('AUTOMATIC');

    await store('b', { ...good, body: { ...good.body, strategy: 'b' } as SignedCommandBody }, ownerCommandId({ ...good.body, strategy: 'b' } as SignedCommandBody));
    expect(await read(accountId, 'ibkr', 'b')).toMatchObject({ effective: 'DISABLED', narrowedBy: 'SIGNATURE' });

    const odd = signOwnerCommand(OWNER.priv, await ladderMove(alias, 'SUPERVISED', { strategy: 'c' }));
    await store('c', odd, ownerCommandId(odd.body));
    expect(await read(accountId, 'ibkr', 'c')).toMatchObject({ stored: 'DISABLED', effective: 'DISABLED' });

    const oddBinding = signOwnerCommand(OWNER.priv, await ladderMove(alias, 'DRY_RUN', { strategy: 'd', ladderBinding: 'SANDBOX' }));
    await store('d', oddBinding, ownerCommandId(oddBinding.body));
    expect(await read(accountId, 'ibkr', 'd')).toMatchObject({ binding: 'PAPER', effective: 'DRY_RUN' });
  });
});

describe('HALT (OD-07) and the owner lifts (G39, G40)', () => {
  test('the sentinel holds HALTED; removing it lifts nothing; a signed lift clears HALT only once it is gone', async () => {
    const alias = 'state-06';
    const accountId = await accountOf(alias);
    const { dir, commands } = controlDir();
    const { ex, logged } = harness(alias, dir);
    try {
      writeFileSync(path.join(dir, 'HALT'), '');
      await ex.pass();
      expect(await held(accountId)).toEqual(['HALT']);
      expect(logged.some((l) => l.level === 'page' && l.event === 'executor.halted')).toBe(true);
      // A lift while the sentinel is present is refused.
      drop(commands, signOwnerCommand(OWNER.priv, { kind: 'LIFT', ...(await header(alias)), code: 'HALT' }));
      expect((await ex.pass()).owner?.taken.map((t) => t.code)).toEqual(['OWNER_COMMAND_REFUSED']);
      // Deleting it lifts nothing.
      rmSync(path.join(dir, 'HALT'));
      await ex.pass();
      expect(await held(accountId)).toEqual(['HALT']);
      // The owner's signed lift does.
      drop(commands, signOwnerCommand(OWNER.priv, { kind: 'LIFT', ...(await header(alias)), code: 'HALT' }));
      expect((await ex.pass()).owner?.taken.map((t) => t.outcome)).toEqual(['APPLIED']);
      expect(await held(accountId)).toEqual([]);
    } finally {
      await ex.release();
    }
  });

  test('a HALT row in owner_command holds HALTED; an unsigned row that is not HALT is recorded and ignored', async () => {
    const alias = 'state-07';
    const accountId = await accountOf(alias);
    const { dir } = controlDir();
    const { ex } = harness(alias, dir);
    const desk = dbClientAs('desk', 'paper');
    try {
      await sql("INSERT INTO public.trading_trigger (account_id, code, scope) VALUES ($1, 'RECONCILIATION_BREAK', 'ACCOUNT')", [accountId]);
      const lift = { kind: 'LIFT', ...(await header(alias)), code: 'RECONCILIATION_BREAK' };
      await desk.transaction((tx) => OwnerCommandRepository.append(tx, { commandId: randomUUID(), accountId, body: lift, assertion: null }));
      const r1 = await ex.pass();
      expect(r1.owner?.taken).toEqual([{ source: 'OWNER_COMMAND', kind: 'LIFT', outcome: 'IGNORED_UNSIGNED', code: 'OWNER_COMMAND_UNSIGNED' }]);
      expect(await held(accountId)).toEqual(['RECONCILIATION_BREAK']);

      await desk.transaction((tx) => OwnerCommandRepository.append(tx, { commandId: randomUUID(), accountId, body: { kind: 'HALT' }, assertion: null }));
      const r2 = await ex.pass();
      expect(r2.owner?.taken).toEqual([{ source: 'OWNER_COMMAND', kind: 'HALT', outcome: 'APPLIED', code: null }]);
      expect(await held(accountId)).toEqual(['HALT', 'RECONCILIATION_BREAK']);

      // The same lift signed with the stub owner key, carried in `assertion`, is applied.
      const signed = signOwnerCommand(OWNER.priv, { kind: 'LIFT', ...(await header(alias)), code: 'RECONCILIATION_BREAK' });
      await desk.transaction((tx) =>
        OwnerCommandRepository.append(tx, { commandId: randomUUID(), accountId, body: signed.body, assertion: canonicalJsonText({ suite: 'granivan.stub-ed25519/1', signature: signed.signature }) }),
      );
      expect((await ex.pass()).owner?.taken.map((t) => t.outcome)).toEqual(['APPLIED']);
      expect(await held(accountId)).toEqual(['HALT']);
      // A replay of the same signed command (its nonce) is ignored.
      await desk.transaction((tx) =>
        OwnerCommandRepository.append(tx, { commandId: randomUUID(), accountId, body: signed.body, assertion: canonicalJsonText({ suite: 'granivan.stub-ed25519/1', signature: signed.signature }) }),
      );
      expect((await ex.pass()).owner?.taken.map((t) => t.outcome)).toEqual(['IGNORED_UNSIGNED']);
    } finally {
      await desk.close();
      await ex.release();
    }
  });

  test('an expired command is ignored; ADOPT_POSITION is verified and refused ADOPT_POSITION_UNAVAILABLE (G10)', async () => {
    const alias = 'state-08';
    const accountId = await accountOf(alias);
    const { dir, commands } = controlDir();
    const { ex } = harness(alias, dir);
    try {
      await sql("INSERT INTO public.trading_trigger (account_id, code, scope) VALUES ($1, 'CLOCK_SKEW', 'ACCOUNT')", [accountId]);
      const now = await dbNow();
      drop(commands, signOwnerCommand(OWNER.priv, { kind: 'LIFT', ...(await header(alias)), issued_at: now.plusMicros(-400_000_000n).toString(), expires_at: now.plusMicros(-200_000_000n).toString(), code: 'CLOCK_SKEW' } as SignedCommandBody));
      drop(commands, signOwnerCommand(OWNER.priv, { kind: 'ADOPT_POSITION', ...(await header(alias)), contract_key: 'SPY', quantity: '-1' }));
      const r = await ex.pass();
      expect(r.owner?.taken.map((t) => `${t.kind}/${t.code ?? '-'}`).sort()).toEqual(['ADOPT_POSITION/ADOPT_POSITION_UNAVAILABLE', 'LIFT/OWNER_COMMAND_UNSIGNED']);
      expect(await held(accountId)).toEqual(['CLOCK_SKEW']);
    } finally {
      await ex.release();
    }
  });

  test('an owner-control directory that cannot be read reads HALTED and pages', async () => {
    const alias = 'state-09';
    const accountId = await accountOf(alias);
    await seedDay(fake, alias);
    const { ex, logged } = harness(alias, '/nonexistent/owner-control');
    const issued = await issueTicket(alias, accountId, await sealStandIn(accountId));
    try {
      const r = await ex.pass();
      expect(r.owner?.unreadable).toBe(true);
      expect(r.entries.find((e) => e.ticketId === issued.ticketId)).toMatchObject({ kind: 'REFUSED', code: 'TRADING_STATE_FORBIDS' });
      expect(logged.some((l) => l.level === 'page' && l.code === 'OWNER_CONTROL_UNREADABLE')).toBe(true);
      // Nothing is held: HALTED is read for the pass, never written (only the owner sets it).
      expect(await held(accountId)).toEqual([]);
    } finally {
      await ex.release();
    }
  });
});

describe('clock skew (§5.5, §17)', () => {
  test.each([
    ['state-10', 2_000_000n, ['CLOCK_SKEW']],
    ['state-11', 500_000n, []],
    ['state-12', -2_000_000n, ['CLOCK_SKEW']],
  ] as const)('%s: a reference %d µs off holds %j', async (alias, offset, want) => {
    const accountId = await accountOf(alias);
    const h = depsFor(db, alias, fake.port);
    let asked = 0;
    const ex = createExecutor({
      ...h.deps,
      clockSkew: {
        reference: async () => {
          asked++;
          return h.deps.clock.now().plusMicros(offset);
        },
        maxSkewMicros: 1_000_000n,
        intervalMicros: 300_000_000n,
      },
    });
    try {
      await ex.pass();
      await ex.pass();
      expect(await held(accountId)).toEqual([...want]);
      // Asked at the first pass only: the next is due five minutes later by the process clock.
      expect(asked).toBe(1);
    } finally {
      await ex.release();
    }
  });
});
