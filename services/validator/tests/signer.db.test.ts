// The signer on real Postgres (Step 1d items 4, 6a, 7 to 10; G3, G25, G26, G43, G48), as
// validator_paper on this worker's harness clone, with the re-read stubbed from the scenario
// (the dev day's agreeing broker) and a throwaway key the test generates:
// - a sealed rules Proposal becomes a Verdict row and a `validator.verdict` record, and a
//   signed ticket row and a `validator.ticket` record; the VenueQuote's bytes are stored in
//   vendor_blob_ibkr under the sha256 the Verdict names; the ticket verifies with the public
//   half and its id is its body's content id;
// - expires_at is database time + TICKET_TTL_S whatever the process clock says (the test's
//   process clock is the recorded day, days behind the database, and then an hour later);
//   liveness and the in-flight reservations follow the database clock;
// - a held trigger reads REDUCING and the refusal is recorded as fully as a signature, with
//   no ticket; a Proposal with a Verdict is not read again.
import { randomUUID } from 'node:crypto';
import { canonicalJsonText, createLogger, generateKeyPairPem, InMemoryMetrics, parseJson, privateKeyFromPem, publicKeyFromPem, systemClock, ticketId, verifyTicket } from '@granivan/core';
import { SignedTicket, Verdict } from '@granivan/core/schemas/validator.ts';
import { AccountRepository, ValidatorRepository, type AccountId, type DbClient } from '@granivan/db';
import { LEDGER_RECORD_TYPES, createVendorBlobStore, parseChainId, putVendorBlobInTransaction, sealInTransaction } from '@granivan/ledger';
import { connectAs, dbClientAs } from '../../../tests/helpers/db/harness.ts';
import { signOne, signerPass, type SignerDeps } from '../src/run.ts';
import { policyOf } from '../src/policy.ts';
import { NOW, baseline, fixedClock, rereadOf, testConfig, type Scenario } from './scenario.ts';

jest.setTimeout(60_000);

const pair = generateKeyPairPem();
const utf8 = (t: string) => new TextEncoder().encode(t);

async function sql<T extends Record<string, unknown>>(role: 'worker' | 'validator', text: string, values: unknown[] = []): Promise<T[]> {
  const c = await connectAs(role, 'paper');
  try {
    return await c.query<T>(text, values);
  } finally {
    await c.close();
  }
}

async function accountOf(alias: string): Promise<AccountId> {
  const db = dbClientAs('worker', 'paper');
  try {
    const found = (await db.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === alias);
    if (found === undefined) throw new Error(`no fixture account ${alias}`);
    return found.accountId;
  } finally {
    await db.close();
  }
}

/** Seals the scenario's Proposal on the account chain as the worker does, its blobs stored. */
async function sealProposal(accountId: AccountId, s: Scenario): Promise<string> {
  const db = dbClientAs('worker', 'paper');
  try {
    return await db.transaction(async (tx) => {
      const refs = [];
      for (const v of [s.snapshot, s.candidateSet]) refs.push({ sha256: await putVendorBlobInTransaction(tx, 'ALPACA_MSA', utf8(canonicalJsonText(v))), licence: 'ALPACA_MSA' as const });
      const sealed = await sealInTransaction(
        tx,
        { chainId: parseChainId(accountId), type: 'analyzer.proposal', schemaVersion: 1, payload: s.proposal, payloadRefs: refs.sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1)) },
        LEDGER_RECORD_TYPES,
        { lockTimeoutMs: 5000 },
      );
      return sealed.recordHash;
    });
  } finally {
    await db.close();
  }
}

function depsFor(db: DbClient, s: Scenario, over: Partial<SignerDeps> = {}): SignerDeps {
  const metrics = new InMemoryMetrics({});
  return {
    db,
    binding: 'paper',
    accountAlias: s.ctx.accountAlias,
    clock: fixedClock(NOW),
    policy: policyOf(testConfig()),
    ticketTtlSeconds: 120,
    batchLimit: 10,
    ledgerLockTimeoutMs: 5000,
    reread: () => {
      const { venueQuoteSha256: _sha, ...r } = rereadOf(s);
      void _sha;
      return Promise.resolve(r);
    },
    blobs: createVendorBlobStore(db),
    signingKey: () => Promise.resolve(privateKeyFromPem(pair.privatePem)),
    log: createLogger({ clock: systemClock, sink: { write: () => undefined }, process: 'validator-paper', binding: 'paper', level: 'warn', metrics }),
    ...over,
  };
}

async function pendingRow(db: DbClient, accountId: AccountId, recordHash: string) {
  const rows = await db.transaction((tx) => ValidatorRepository.pendingProposals(tx, accountId, 100));
  const row = rows.find((r) => r.recordHash === recordHash);
  if (row === undefined) throw new Error('the sealed Proposal is not pending');
  return row;
}

test('a sealed Proposal is signed: Verdict, ticket, both sealed, the VenueQuote stored, expiry on the database clock', async () => {
  const s = baseline('fixture-6');
  const accountId = await accountOf('fixture-6');
  const hash = await sealProposal(accountId, s);
  const db = dbClientAs('validator', 'paper', undefined, { poolSize: 2 });
  try {
    const row = await pendingRow(db, accountId, hash);
    const e = await signOne(depsFor(db, s), accountId, row);
    expect(e.verdict.decision).toBe('SIGN');

    const verdicts = await sql<{ verdict_id: string; decision: string; body: string; broker_nlv_minor: string }>('validator', 'SELECT verdict_id, decision, body, broker_nlv_minor::text FROM public.verdict WHERE proposal_record_hash = $1', [hash]);
    expect(verdicts).toHaveLength(1);
    const v = Verdict.parse(parseJson(verdicts[0]?.body ?? ''));
    expect([verdicts[0]?.decision, verdicts[0]?.broker_nlv_minor, v.proposal.record_hash]).toEqual(['SIGN', '2507500', hash]);

    const tickets = await sql<{ ticket_id: string; body: string; expires_at: Date; issued_at: Date; ttl: string; max_loss_minor: string }>(
      'validator',
      `SELECT ticket_id, body, expires_at, issued_at, extract(epoch FROM expires_at - issued_at)::text AS ttl, max_loss_minor::text FROM public.ticket WHERE verdict_id = $1`,
      [verdicts[0]?.verdict_id],
    );
    expect(tickets).toHaveLength(1);
    const t = SignedTicket.parse(parseJson(tickets[0]?.body ?? ''));
    expect(verifyTicket(publicKeyFromPem(pair.publicPem), t).ok).toBe(true);
    expect(t.ticket_id).toBe(ticketId(t.body));
    expect([t.body.verdict_id, t.body.proposal_hash, t.body.account_id, tickets[0]?.max_loss_minor]).toEqual([verdicts[0]?.verdict_id, hash, accountId, '48500']);
    // Database time + 120 s, never the process clock's (the recorded day, days earlier).
    const expires = tickets[0]?.expires_at.getTime() ?? 0;
    const issued = tickets[0]?.issued_at.getTime() ?? 0;
    expect(expires - issued).toBeGreaterThan(119_000);
    expect(expires - issued).toBeLessThanOrEqual(120_000);
    expect(expires).toBeGreaterThan(Number((NOW.epochMicros + 120_000_000n) / 1000n) + 86_400_000);
    expect(t.body.expires_at).toBe(new Date(expires).toISOString().replace('Z', '000Z'));

    const records = await sql<{ type: string; payload_refs: string }>('worker', `SELECT type, payload_refs FROM public.ledger_record WHERE chain_id = $1 AND type LIKE 'validator.%' ORDER BY seq DESC LIMIT 3`, [accountId]);
    // Step 1f: the verdict, its evaluation inputs (the VenueQuote by the same IBKR ref), the ticket.
    expect(records.map((r) => r.type).reverse()).toEqual(['validator.verdict', 'validator.inputs', 'validator.ticket']);
    expect(parseJson(records.find((r) => r.type === 'validator.inputs')?.payload_refs ?? '[]')).toEqual([{ licence: 'IBKR', sha256: v.reread.venue_quote_sha256 }]);
    const verdictRefs = parseJson(records.find((r) => r.type === 'validator.verdict')?.payload_refs ?? '[]') as { sha256: string; licence: string }[];
    expect(verdictRefs).toEqual([{ licence: 'IBKR', sha256: v.reread.venue_quote_sha256 }]);
    const stored = await sql<{ n: string }>('validator', 'SELECT count(*)::text AS n FROM public.vendor_blob_ibkr WHERE sha256 = $1', [v.reread.venue_quote_sha256]);
    expect(stored[0]?.n).toBe('1');

    // Liveness by the database clock: live now, though process-clock + 120 s is long past.
    expect(await db.transaction((tx) => ValidatorRepository.ticketLiveness(tx, accountId, t.ticket_id))).toEqual({ expired: false, consumed: false });
    const inFlight = await db.transaction((tx) => ValidatorRepository.inFlightTickets(tx, accountId));
    expect(inFlight.rows.map((r) => r.ticketId)).toContain(t.ticket_id);
    // Read once: the Proposal now has its Verdict.
    expect((await db.transaction((tx) => ValidatorRepository.pendingProposals(tx, accountId, 100))).map((r) => r.recordHash)).not.toContain(hash);
  } finally {
    await db.close();
  }
});

test('expiry follows the database clock with the process clock an hour ahead; an expired ticket no longer reserves', async () => {
  const s = baseline('fixture-7');
  const accountId = await accountOf('fixture-7');
  const hash = await sealProposal(accountId, s);
  const db = dbClientAs('validator', 'paper', undefined, { poolSize: 2 });
  try {
    // The process clock an hour after the recorded check (a policy wide enough to sign there).
    const skewed = NOW.plusMicros(3_600_000_000n);
    const policy = { ...policyOf(testConfig()), snapshotMaxAgeMicros: 7_200_000_000n, quoteMaxAgeMicros: 7_200_000_000n };
    const e = await signOne(depsFor(db, s, { clock: fixedClock(skewed), policy, ticketTtlSeconds: 1 }), accountId, await pendingRow(db, accountId, hash));
    expect(e.verdict.decision).toBe('SIGN');
    const [t] = await sql<{ ticket_id: string; ttl_ms: string }>(
      'validator',
      `SELECT t.ticket_id, (extract(epoch FROM t.expires_at - t.issued_at) * 1000)::bigint::text AS ttl_ms FROM public.ticket t JOIN public.verdict v USING (verdict_id) WHERE v.proposal_record_hash = $1`,
      [hash],
    );
    expect(Number(t?.ttl_ms)).toBeLessThanOrEqual(1000);
    expect(Number(t?.ttl_ms)).toBeGreaterThan(900);
    await new Promise((r) => setTimeout(r, 1500));
    expect(await db.transaction((tx) => ValidatorRepository.ticketLiveness(tx, accountId, t?.ticket_id ?? ''))).toEqual({ expired: true, consumed: false });
    const inFlight = await db.transaction((tx) => ValidatorRepository.inFlightTickets(tx, accountId));
    expect(inFlight.rows.map((r) => r.ticketId)).not.toContain(t?.ticket_id);
  } finally {
    await db.close();
  }
});

test('a held trigger reads REDUCING: the refusal is written and sealed, and no ticket is', async () => {
  const s = baseline('fixture-7');
  const accountId = await accountOf('fixture-7');
  const hash = await sealProposal(accountId, s);
  const code = `TEST_HOLD_${randomUUID().slice(0, 8).toUpperCase()}`;
  await sql('validator', `INSERT INTO public.trading_trigger (account_id, code, scope) VALUES ($1, $2, 'ACCOUNT')`, [accountId, code]);
  const db = dbClientAs('validator', 'paper', undefined, { poolSize: 2 });
  try {
    const r = await signerPass(depsFor(db, s));
    expect(r.failed).toBe(0);
    const [v] = await sql<{ decision: string; body: string; verdict_id: string }>('validator', 'SELECT decision, body, verdict_id FROM public.verdict WHERE proposal_record_hash = $1', [hash]);
    const verdict = Verdict.parse(parseJson(v?.body ?? ''));
    expect([v?.decision, verdict.trading_state, verdict.refusal_codes]).toEqual(['REFUSE', 'REDUCING', ['TRADING_STATE_FORBIDS']]);
    expect(await sql('validator', 'SELECT 1 FROM public.ticket WHERE verdict_id = $1', [v?.verdict_id])).toEqual([]);
    const sealed = await sql<{ payload: string }>('worker', `SELECT payload FROM public.ledger_record WHERE chain_id = $1 AND type = 'validator.verdict' ORDER BY seq DESC LIMIT 1`, [accountId]);
    expect(Verdict.parse(parseJson(sealed[0]?.payload ?? '')).proposal.record_hash).toBe(hash);
  } finally {
    await db.close();
  }
});
