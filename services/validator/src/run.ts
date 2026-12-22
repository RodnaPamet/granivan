// One pass of the signer (Step 1d items 4, 7 to 10; §6.3, OD-08, G3, G25, G26, G48). For each
// sealed Proposal without a Verdict, oldest first:
//
//   1. load it and what it names, and verify each (inputs.ts);
//   2. re-read the broker, outside any transaction (broker-reread.ts);
//   3. read the trading state in its own transaction: a failed or cut-short read is HALTED;
//   4. in one transaction: take the account's row lock (count-then-write: before the
//      in-flight and peak reads, so two signers cannot both reserve the last of a limit),
//      read the database clock, the in-flight tickets and the peak NLV; evaluate (pure);
//      store the VenueQuote's bytes in vendor_blob_ibkr (IBKR, G43); write the Verdict and
//      seal it as `validator.verdict`; and when it signs, write the ticket, expiring at
//      database time + TICKET_TTL_S (never the process clock), and seal it as
//      `validator.ticket`. A refusal is written and sealed as fully as a signature (G26).
//      Step 1f: the evaluator's inputs are sealed with the Verdict as `validator.inputs`, so
//      `granivan replay` can run the same evaluation again.
//
// A transaction that fails rolls everything back, ticket included: the Proposal stays
// without a Verdict and the next pass reads the broker afresh. No call is repeated within a
// pass (G7). The private key is read from its file on every pass and never logged.
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  GranivanError,
  Instant,
  Money,
  canonicalJsonText,
  codeOf,
  contentId,
  privateKeyFromPem,
  signTicket,
  tradingStateOf,
  type Clock,
  type Logger,
  type OrderPathProcess,
  type TradingStateReading,
} from '@granivan/core';
import { ValidatorInputs } from '@granivan/core/schemas/recorder.ts';
import { TicketBody } from '@granivan/core/schemas/validator.ts';
import { AccountRepository, TradingTriggerRepository, ValidatorRepository, type AccountId, type DbClient, type PendingProposal } from '@granivan/db';
import { LEDGER_RECORD_TYPES, parseChainId, putVendorBlobInTransaction, sealInTransaction, type VendorBlobStore } from '@granivan/ledger';
import type { BrokerRereader } from './broker-reread.ts';
import { evaluate, type Evaluation, type ReadPart } from './evaluate.ts';
import { loadProposal } from './inputs.ts';
import { policyRecordOf, type ValidatorPolicy } from './policy.ts';

export const VERDICT_RECORD_TYPE = 'validator.verdict';
export const TICKET_RECORD_TYPE = 'validator.ticket';
export const VERDICT_DOMAIN = 'granivan.verdict/1';
/** Step 1f: the evaluator's inputs, sealed with the Verdict for the replay. */
export const INPUTS_RECORD_TYPE = 'validator.inputs';

const partOf = <T>(p: ReadPart<T>): { status: 'OK'; value: T } | { status: 'FAILED'; code: string } =>
  p.ok ? { status: 'OK', value: p.value } : { status: 'FAILED', code: p.code };

export interface SignerDeps {
  readonly db: DbClient;
  readonly binding: 'paper' | 'live';
  readonly accountAlias: string;
  readonly clock: Clock;
  readonly policy: ValidatorPolicy;
  /** OD-08's TICKET_TTL_S. */
  readonly ticketTtlSeconds: number;
  readonly batchLimit: number;
  readonly ledgerLockTimeoutMs: number;
  readonly reread: BrokerRereader;
  readonly blobs: VendorBlobStore;
  /** Reads the binding's private key (32 raw bytes); throws SIGNING_KEY_ABSENT or TICKET_KEY_INVALID. */
  readonly signingKey: () => Promise<Uint8Array>;
  readonly log: Logger;
}

export interface PassResult {
  readonly verdicts: number;
  readonly tickets: number;
  readonly failed: number;
}

/** The signing key file this process declares (registry kind `signing-key`), parsed. */
export function signingKeyReader(secretsRoot: string, entry: OrderPathProcess): () => Promise<Uint8Array> {
  const decl = entry.secrets.find((s) => s.kind === 'signing-key');
  return async () => {
    if (decl === undefined) throw new GranivanError('SIGNING_KEY_ABSENT', 'this process declares no signing key');
    let text: string;
    try {
      text = await readFile(path.join(secretsRoot, decl.name), 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new GranivanError('SIGNING_KEY_ABSENT', `${decl.name} is absent`);
      throw new GranivanError('SECRET_FILE_INVALID', `${decl.name} could not be read`);
    }
    return privateKeyFromPem(text);
  };
}

async function accountOf(deps: SignerDeps): Promise<AccountId> {
  const want = deps.binding === 'live' ? 'LIVE' : 'PAPER';
  const found = (await deps.db.transaction((tx) => AccountRepository.listVisible(tx))).find((a) => a.alias === deps.accountAlias && a.binding === want);
  if (found === undefined) throw new GranivanError('CONFIG_REFUSED', `no ${want} account row has the alias in validator.account_alias`);
  return found.accountId;
}

async function readTradingState(deps: SignerDeps, accountId: AccountId): Promise<TradingStateReading> {
  try {
    const r = await deps.db.transaction((tx) => TradingTriggerRepository.held(tx, accountId));
    if (r.truncated) return tradingStateOf({ ok: false });
    return tradingStateOf({ ok: true, held: r.rows.map((t) => ({ code: t.code, scope: t.scope, structureId: t.structureId })) });
  } catch {
    return tradingStateOf({ ok: false });
  }
}

/** The selected candidate's legs, read loosely to ask the broker; the evaluator checks them. */
function legsToQuote(candidateSet: unknown, proposal: unknown): Parameters<BrokerRereader>[0] {
  const id = (proposal as { selected?: { candidate_id?: unknown } } | null)?.selected?.candidate_id;
  const list = (candidateSet as { candidates?: unknown } | null)?.candidates;
  if (typeof id !== 'string' || !Array.isArray(list)) return [];
  const c = list.find((x) => (x as { candidate_id?: unknown }).candidate_id === id) as { legs?: unknown } | undefined;
  return Array.isArray(c?.legs) ? (c.legs as Parameters<BrokerRereader>[0]) : [];
}

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Checks one Proposal and writes its Verdict (and ticket); returns the evaluation. */
export async function signOne(deps: SignerDeps, accountId: AccountId, row: PendingProposal): Promise<Evaluation> {
  const input = await loadProposal(row, deps.blobs);
  const reread = await deps.reread(legsToQuote(input.candidateSet, input.proposal), () => deps.clock.now());
  const vqBytes = reread.venueQuote.ok ? utf8(canonicalJsonText(reread.venueQuote.value)) : null;
  const vqSha = vqBytes === null ? null : createHash('sha256').update(vqBytes).digest('hex');
  const state = await readTradingState(deps, accountId);
  const chainId = parseChainId(accountId);
  return deps.db.transaction(async (tx) => {
    await ValidatorRepository.lockAccount(tx, accountId);
    const dbNow = await ValidatorRepository.databaseNow(tx);
    const inFlight = await ValidatorRepository.inFlightTickets(tx, accountId);
    const peak = await ValidatorRepository.peakNlvMinor(tx, accountId);
    const evaluation = evaluate(
      input,
      { ...reread, venueQuoteSha256: vqSha },
      {
        binding: deps.binding,
        accountAlias: deps.accountAlias,
        now: deps.clock.now(),
        tradingState: state.state,
        inFlight: inFlight.truncated ? null : inFlight.rows.map((t) => Money.ofMinor('USD', t.maxLossMinor)),
        peakNlv: peak === null ? null : Money.ofMinor('USD', peak),
        policy: deps.policy,
      },
    );
    const refs: { sha256: string; licence: 'IBKR' }[] = [];
    if (vqBytes !== null) refs.push({ sha256: await putVendorBlobInTransaction(tx, 'IBKR', vqBytes), licence: 'IBKR' });
    const verdict = evaluation.verdict;
    const verdictId = contentId(VERDICT_DOMAIN, verdict);
    await ValidatorRepository.insertVerdict(tx, {
      verdictId,
      accountId,
      proposalRecordHash: row.recordHash,
      decision: verdict.decision,
      brokerNlvMinor: evaluation.brokerNlvMinor,
      body: canonicalJsonText(verdict),
    });
    await sealInTransaction(tx, { chainId, type: VERDICT_RECORD_TYPE, schemaVersion: 1, payload: verdict, payloadRefs: refs }, LEDGER_RECORD_TYPES, {
      lockTimeoutMs: deps.ledgerLockTimeoutMs,
    });
    // Step 1f: what the evaluator read beyond the sealed Proposal, so a replay can run it again
    // (the broker re-read is OWN, inline; the VenueQuote is IBKR, by its hash only, G43).
    const inputs = ValidatorInputs.parse({
      schema_version: 1,
      binding: deps.binding,
      account_alias: deps.accountAlias,
      proposal: { chain_id: row.chainId, seq: row.seq.toString(), record_hash: row.recordHash },
      verdict_id: verdictId,
      now: evaluation.verdict.evaluated_at,
      trading_state: state.state,
      in_flight: inFlight.truncated ? { status: 'ABSENT' } : { status: 'PRESENT', reservations: inFlight.rows.map((t) => Money.ofMinor('USD', t.maxLossMinor).toJSON()) },
      peak_nlv: peak === null ? { status: 'ABSENT' } : { status: 'PRESENT', amount: Money.ofMinor('USD', peak).toJSON() },
      policy: policyRecordOf(deps.policy),
      account: partOf(reread.account),
      positions: partOf(reread.positions),
      open_orders: partOf(reread.openOrders),
      venue_quote: reread.venueQuote.ok && vqSha !== null ? { status: 'OK', sha256: vqSha } : { status: 'FAILED', code: reread.venueQuote.ok ? 'VENUE_QUOTE_NOT_STORED' : reread.venueQuote.code },
    });
    await sealInTransaction(tx, { chainId, type: INPUTS_RECORD_TYPE, schemaVersion: 1, payload: inputs, payloadRefs: refs }, LEDGER_RECORD_TYPES, {
      lockTimeoutMs: deps.ledgerLockTimeoutMs,
    });
    if (evaluation.ticket !== null) {
      const key = await deps.signingKey();
      const expires = Instant.fromEpochMillis(dbNow.getTime()).plusMicros(BigInt(deps.ticketTtlSeconds) * 1_000_000n);
      const body = TicketBody.parse({ ...evaluation.ticket, account_id: accountId, verdict_id: verdictId, expires_at: expires.toString(), nonce: randomBytes(32).toString('hex') });
      const signed = signTicket(key, body);
      await ValidatorRepository.insertTicket(tx, {
        ticketId: signed.ticket_id,
        accountId,
        verdictId,
        nonce: body.nonce,
        body: canonicalJsonText(signed),
        signature: signed.signature,
        expiresAt: new Date(Number(expires.epochMicros / 1000n)),
        maxLossMinor: Money.parseAs('USD', body.max_loss).minor,
      });
      await sealInTransaction(tx, { chainId, type: TICKET_RECORD_TYPE, schemaVersion: 1, payload: signed, payloadRefs: [] }, LEDGER_RECORD_TYPES, {
        lockTimeoutMs: deps.ledgerLockTimeoutMs,
      });
    }
    return evaluation;
  });
}

/** One poll: every pending Proposal of the account, up to the batch limit. */
export async function signerPass(deps: SignerDeps, stopping: () => boolean = () => false): Promise<PassResult> {
  const accountId = await accountOf(deps);
  const pending = await deps.db.transaction((tx) => ValidatorRepository.pendingProposals(tx, accountId, deps.batchLimit));
  let verdicts = 0;
  let tickets = 0;
  let failed = 0;
  for (const row of pending) {
    if (stopping()) break;
    try {
      const e = await signOne(deps, accountId, row);
      verdicts++;
      if (e.ticket !== null) tickets++;
      deps.log.info('validator.verdict', { proposal: row.recordHash, decision: e.verdict.decision, refusal_codes: e.verdict.refusal_codes.join(',') });
    } catch (err) {
      failed++;
      deps.log.error('validator.verdict_not_written', codeOf(err) ?? 'VERDICT_NOT_WRITTEN', { proposal: row.recordHash });
    }
  }
  return { verdicts, tickets, failed };
}
