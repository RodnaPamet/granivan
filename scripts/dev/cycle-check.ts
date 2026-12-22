// The dev stack's cycle check (Step 1c's exit criterion on the stack; `make dev-smoke`).
//
//   node scripts/dev/cycle-check.ts --config <worker dev configuration> --password-file <worker's>
//       [--attempts <n>]
//
// As worker_paper, with the worker's own dev configuration and password file (it runs in the
// worker's place, on the stack's network only, G49):
//
// 1. enqueues one skeleton-cycle job under a fresh idempotency key;
// 2. waits for its claim to complete (a final failure prints its reason code and fails);
// 3. reads the account chain's `analyzer.proposal` record of that job and checks it: origin
//    rules (G45), a selected candidate (the recorded day has one), every model slot OFF and
//    ABSENT (G46), plumbing_only, and every payload_ref an ALPACA_MSA blob present in
//    vendor_blob (item 10);
// 4. Step 1d: waits for validator-paper's `validator.verdict` record answering that Proposal
//    and checks it: a SIGN has every check PASS and its `validator.ticket` record follows,
//    bound to the Proposal; a REFUSE lists every FAIL among its refusal codes (G13, G26);
// 5. verifies the whole account chain (G25);
// 6. Step 1f: the cycle's `recorder.cycle` record follows the Proposal on the chain, PROPOSED,
//    of this job, naming the Proposal by seq and record hash, every byte by hash (G26, G43).
//    `make dev-smoke` then replays the day (`granivan replay --day`, service replay).
//
// Prints one JSON line naming the records, the decision and any refusal codes (never a price
// or an account number) and exits 0;
// on any failure one line on stderr and exit 1. Dev profile and paper binding only.
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { InMemoryMetrics, createLogger, noopTracer, parseJson, systemClock } from '@granivan/core';
import { Proposal } from '@granivan/core/schemas/analyzer.ts';
import { CycleRecord } from '@granivan/core/schemas/recorder.ts';
import { SignedTicket, Verdict } from '@granivan/core/schemas/validator.ts';
import { AccountRepository, JobIdempotencyRepository, createDbClient, readPasswordFile, type DbClient } from '@granivan/db';
import { createVendorBlobStore, postgresChainSource, verifyChain } from '@granivan/ledger';
import { parseStrictYaml, type YamlMap } from '@granivan/runtime';
import { enqueue } from '../../apps/worker/src/queue/enqueue.ts';
import { JOB_HANDLER_REGISTRY } from '../../apps/worker/src/queue/job-classes.ts';
import { createQueueClient, type JobClassPolicy } from '../../apps/worker/src/queue/pgboss-adapter.ts';

export const CYCLE_JOB = 'skeleton-cycle';
const PROPOSAL_TYPE = 'analyzer.proposal';
const VERDICT_TYPE = 'validator.verdict';
const TICKET_TYPE = 'validator.ticket';
const CYCLE_RECORD_TYPE = 'recorder.cycle';

export class CycleCheckFailed extends Error {}

const fail = (what: string): never => {
  throw new CycleCheckFailed(what);
};

/** The checks of step 3 over one sealed record; returns the selected candidate id. */
export function checkProposalRecord(payload: string, payloadRefs: string, jobId: string): { candidateId: string; refs: string[] } {
  const parsed = Proposal.safeParse(parseJson(payload));
  if (!parsed.success) return fail('the proposal record fails the Proposal schema');
  const p = parsed.data;
  if (p.cycle.job_id !== jobId) fail('the proposal is another job’s');
  if (p.origin !== 'rules') fail(`the proposal's origin is ${p.origin}, not rules (G45)`);
  if (p.selected.candidate_id === null) fail(`the cycle selected nothing (${String(p.selected.no_trade_reason)})`);
  if (p.selected.candidate_id !== p.rules_choice.candidate_id) fail('the selection is not the rules choice');
  if (p.model_choices.length === 0 || p.model_choices.some((m) => m.authority !== 'OFF' || m.answer !== 'ABSENT')) fail('a model slot is not OFF and ABSENT (G46)');
  if (!p.plumbing_only) fail('a free-plan proposal is plumbing only');
  const refs = parseJson(payloadRefs);
  if (!Array.isArray(refs) || refs.length === 0) return fail('the proposal names no stored bytes (item 10)');
  const shas = refs.map((r) => {
    const o = r as { sha256?: unknown; licence?: unknown };
    if (o.licence !== 'ALPACA_MSA' || typeof o.sha256 !== 'string') return fail('a payload ref is not an ALPACA_MSA blob');
    return o.sha256;
  });
  return { candidateId: p.selected.candidate_id as string, refs: shas };
}

/** The checks of step 6 over the cycle record that follows the Proposal. */
export function checkCycleRecord(type: string, payload: string, jobId: string, proposal: { seq: string; recordHash: string }): void {
  if (type !== CYCLE_RECORD_TYPE) fail(`the record after the proposal is ${type}, not ${CYCLE_RECORD_TYPE}`);
  const parsed = CycleRecord.safeParse(parseJson(payload));
  if (!parsed.success) return fail('the cycle record fails the CycleRecord schema');
  const c = parsed.data;
  if (c.cycle_id !== jobId) fail('the cycle record is another job’s');
  if (c.outcome !== 'PROPOSED' || c.refusal.status !== 'ABSENT') fail(`the cycle record's outcome is ${c.outcome}, not PROPOSED`);
  if (c.proposal.status !== 'PRESENT' || c.proposal.seq !== proposal.seq || c.proposal.record_hash !== proposal.recordHash) fail('the cycle record names another proposal');
  if (c.session_table.status === 'ABSENT' || c.reconciled.status === 'ABSENT' || c.market_reads.length === 0 || c.quant_answer.status === 'ABSENT') fail('the cycle record misses an input a replay needs');
}

/** The checks of step 4 over the Verdict answering one Proposal, and its ticket when it signs. */
export function checkVerdictRecord(payload: string, proposalHash: string, ticketPayload: string | null): { decision: 'SIGN' | 'REFUSE'; refusalCodes: string[] } {
  const parsed = Verdict.safeParse(parseJson(payload));
  if (!parsed.success) return fail('the verdict record fails the Verdict schema');
  const v = parsed.data;
  if (v.proposal.record_hash !== proposalHash) fail('the verdict answers another proposal');
  const failed = v.checks.filter((c) => c.outcome === 'FAIL').map((c) => c.code);
  if (failed.join(',') !== v.refusal_codes.join(',')) fail('the refusal codes are not every failed check (G13)');
  if (v.decision === 'SIGN') {
    if (v.checks.some((c) => c.outcome !== 'PASS')) fail('a SIGN verdict has a check that did not pass');
    if (ticketPayload === null) return fail('a SIGN verdict has no ticket record');
    const t = SignedTicket.safeParse(parseJson(ticketPayload));
    if (!t.success) return fail('the ticket record fails the SignedTicket schema');
    if (t.data.body.proposal_hash !== proposalHash) fail('the ticket binds another proposal');
    if (!t.data.body.plumbing_only) fail('a ticket from a plumbing-only snapshot does not say so (G16)');
  } else if (v.refusal_codes.length === 0 && !v.checks.some((c) => c.outcome === 'UNTESTABLE')) {
    fail('a REFUSE verdict names no reason');
  }
  return { decision: v.decision, refusalCodes: [...v.refusal_codes] };
}

const map = (v: unknown, key: string): YamlMap => {
  if (typeof v !== 'object' || v === null) return fail(`the configuration has no ${key}`);
  return v as YamlMap;
};
const num = (m: YamlMap, key: string): number => {
  const v = m[key];
  if (typeof v !== 'number') return fail(`the configuration key ${key} is not a number`);
  return v;
};
const str = (m: YamlMap, key: string): string => {
  const v = m[key];
  if (typeof v !== 'string') return fail(`the configuration key ${key} is not a string`);
  return v;
};

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { config: { type: 'string' }, 'password-file': { type: 'string' }, attempts: { type: 'string' } }, strict: true });
  if (values.config === undefined || values['password-file'] === undefined) fail('usage: cycle-check.ts --config <file> --password-file <file> [--attempts <n>]');
  const configFile = values.config as string;
  const passwordFile = values['password-file'] as string;
  const attempts = Number(values.attempts ?? '60');
  const doc = parseStrictYaml(readFileSync(configFile, 'utf8'), configFile);
  if (doc['profile'] !== 'dev' || doc['binding'] !== 'paper') fail('the cycle check runs on the dev stack only');
  const database = map(doc['database'], 'database');
  const job = map(map(doc['jobs'], 'jobs')['skeleton_cycle'], 'jobs.skeleton_cycle');
  const alias = str(map(doc['observer'], 'observer'), 'account_alias');
  const policy: JobClassPolicy = {
    retryLimit: num(job, 'retry_limit'),
    retryDelaySeconds: num(job, 'retry_delay_s'),
    retryBackoff: job['retry_backoff'] === true,
    retryDelayMaxSeconds: num(job, 'retry_delay_max_s'),
    expireSeconds: num(job, 'expire_s'),
    retentionSeconds: num(job, 'retention_s'),
    deleteAfterSeconds: num(job, 'delete_after_s'),
    concurrency: num(job, 'concurrency'),
    pollingIntervalSeconds: num(map(doc['queue'], 'queue'), 'polling_interval_s'),
  };
  const host = str(database, 'host');
  const port = num(database, 'port');
  const name = str(database, 'name');
  const db: DbClient = createDbClient({
    host,
    port,
    database: name,
    role: 'worker_paper',
    passwordFile,
    binding: 'paper',
    applicationName: 'granivan-dev-cycle-check',
    poolSize: 2,
    connectTimeoutMs: 5000,
    lockWaitTimeoutMs: 2000,
    transactionTimeoutMs: 10_000,
  });
  const queue = createQueueClient(
    {
      host,
      port,
      database: name,
      user: 'worker_paper',
      password: () => {
        try {
          return readPasswordFile(passwordFile);
        } catch {
          return randomBytes(32).toString('hex');
        }
      },
      poolSize: 1,
      applicationName: 'granivan-dev-cycle-check',
      connectTimeoutMs: 5000,
    },
    { error: () => undefined },
  );
  try {
    await queue.start();
    const log = createLogger({ clock: systemClock, sink: { write: () => undefined }, process: 'worker-paper', binding: 'paper', level: 'error', metrics: new InMemoryMetrics({ job: [CYCLE_JOB] }) });
    const deps = { client: queue, registry: JOB_HANDLER_REGISTRY, policies: { [CYCLE_JOB]: policy }, log, metrics: new InMemoryMetrics({ job: [CYCLE_JOB] }), tracer: noopTracer };
    const key = `dev-cycle-check:${randomUUID()}`;
    const trace = { traceId: randomBytes(16).toString('hex'), spanId: randomBytes(8).toString('hex') };
    const enq = await db.transaction((tx) => enqueue(tx, deps, CYCLE_JOB, {}, { idempotencyKey: key, trace }));
    if (enq.outcome !== 'enqueued') fail(`the enqueue answered ${enq.outcome}`);
    const jobId = (enq as { jobId: string }).jobId;

    let claim = null;
    for (let i = 0; i < attempts; i++) {
      claim = await db.transaction((tx) => JobIdempotencyRepository.read(tx, CYCLE_JOB, key));
      if (claim?.completedAt !== null && claim?.completedAt !== undefined) break;
      if (claim?.failedAt !== null && claim?.failedAt !== undefined) fail(`the cycle failed: ${String(claim.failedCode)}`);
      await pause(1000);
    }
    if (claim?.completedAt === null || claim?.completedAt === undefined) fail(`the cycle did not complete within ${String(attempts)} polls`);

    const account = (await db.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === alias && a.binding === 'PAPER');
    if (account === undefined) return fail(`no account row with the alias ${alias}`);
    const source = postgresChainSource(db);
    const max = await source.maxSeq(account.accountId);
    if (max === null) return fail('the account chain is empty');
    const page = await source.readPage(account.accountId, max > 50n ? max - 50n : 0n, 51);
    const record = [...page].reverse().find((r) => r.type === PROPOSAL_TYPE && parseJson(r.payload) !== null && (parseJson(r.payload) as { cycle?: { job_id?: string } }).cycle?.job_id === jobId);
    if (record === undefined) return fail(`no ${PROPOSAL_TYPE} record of job ${jobId} on the account chain`);
    const checked = checkProposalRecord(record.payload, record.payloadRefs, jobId);
    const [after] = await source.readPage(account.accountId, BigInt(record.seq), 1);
    checkCycleRecord(after?.type ?? 'nothing', after?.payload ?? 'null', jobId, { seq: record.seq, recordHash: record.recordHash });
    const blobs = createVendorBlobStore(db);
    for (const sha of checked.refs) if (!(await blobs.has('ALPACA_MSA', sha))) fail(`the blob ${sha} is not in vendor_blob`);

    const answers = (r: { type: string; payload: string }, type: string, field: (o: Record<string, unknown>) => unknown): boolean => {
      if (r.type !== type) return false;
      const o = parseJson(r.payload);
      return o !== null && typeof o === 'object' && field(o as Record<string, unknown>) === record.recordHash;
    };
    let verdictRecord = null;
    let ticketRecord = null;
    for (let i = 0; i < attempts && verdictRecord === null; i++) {
      const top = await source.maxSeq(account.accountId);
      const tail = top === null ? [] : await source.readPage(account.accountId, BigInt(record.seq), Math.min(500, Number(top - BigInt(record.seq))));
      verdictRecord = tail.find((r) => answers(r, VERDICT_TYPE, (o) => (o['proposal'] as { record_hash?: unknown } | undefined)?.record_hash)) ?? null;
      ticketRecord = tail.find((r) => answers(r, TICKET_TYPE, (o) => (o['body'] as { proposal_hash?: unknown } | undefined)?.proposal_hash)) ?? null;
      if (verdictRecord === null) await pause(1000);
    }
    if (verdictRecord === null) return fail(`no ${VERDICT_TYPE} record answers the proposal within ${String(attempts)} polls`);
    const verdict = checkVerdictRecord(verdictRecord.payload, record.recordHash, ticketRecord?.payload ?? null);
    const verified = await verifyChain(source, account.accountId);
    if (!verified.ok) fail(`the account chain does not verify: ${verified.code}`);
    process.stdout.write(
      `${JSON.stringify({ ok: true, job_id: jobId, seq: record.seq, record_hash: record.recordHash, origin: 'rules', selected: checked.candidateId, blobs: checked.refs.length, verdict_seq: verdictRecord.seq, decision: verdict.decision, refusal_codes: verdict.refusalCodes, ticket_seq: ticketRecord?.seq ?? null, chain_records: String(verified.ok ? verified.records : 0n) })}\n`,
    );
  } finally {
    await queue.stop(1000).catch(() => undefined);
    await db.close();
  }
}

if (import.meta.main) {
  main().catch((err: unknown) => {
    process.stderr.write(`cycle-check: FAIL ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
