// The replay of a recorded cycle (Step 1f items 4 and 5; §6.5, G25, G26, G43). Pure apart
// from its two ports: the ledger and its blobs (ReplaySource, source.ts) and py/quant (a
// QuantCaller). It reads no clock: every instant it uses is a recorded one (G3).
//
// A cycle is its `recorder.cycle` record and the records that name it on the same chain: the
// `analyzer.proposal` it names, the `validator.verdict` and `validator.inputs` that answer
// that Proposal, the `validator.ticket` of the Verdict, the `executor.order` of the ticket and
// the Executor's outcome records (`executor.journal-event`, `executor.ticket-refusal`,
// `executor.fill`). Its layers are re-run in the order the cycle ran them, each from the
// recorded inputs, and each compared with what was recorded:
//
//   SESSION     the session table's document (PUBLIC blob) against its recorded content id,
//               and admission again on the recorded instant;
//   SNAPSHOT    snapshot assembly (apps/worker reassembleSnapshot) from the recorded table,
//               reconciled records (inline, OWN) and alpaca answers (ALPACA_MSA blobs),
//               against the recorded snapshot id;
//   CANDIDATES  py/quant called again with the replayed snapshot, against the recorded
//               answer's status and sha256 and the recorded candidate-set id;
//   RULES       the selection and the Proposal again (every model slot ABSENT), against the
//               sealed Proposal, byte for byte;
//   VALIDATOR   the Validator's pure evaluator on the sealed Proposal, its stored snapshot and
//               candidate set, and the recorded `validator.inputs` (the VenueQuote from its
//               IBKR blob), against the sealed Verdict and the signed ticket's plan;
//   OUTCOME     the outcome the replay reaches (PROPOSED, NO_TRADE, or REFUSED with its code
//               and stage) against the recorded one.
//
// A blob a layer needs that is absent (purged, G43) makes that layer BLOB_ABSENT, and every
// layer that needs the absent layer's result too: never a MATCH. The replay continues with
// the layers that do not need it. A refusal that came from outside the recorded inputs (a
// broker read that failed, py/quant unreachable, the account not found) is the recorded
// input itself: the replay reaches it at the same stage, and the layers after it are not
// replayed.
import { createHash } from 'node:crypto';
import { CalendarDate, Instant, Money, canonicalJsonText, codeOf, contentId, parseJson, sessionTableFromDocument, slotsOf, ABSENT, type SessionTableReader, type SlotAnswer } from '@granivan/core';
import { QUANT_SKELETON_FUNCTION, type QuantSkeletonResponse } from '@granivan/core/schemas/analyzer.ts';
import { ExecutorOrderRecord } from '@granivan/core/schemas/executor.ts';
import type { LicenceClass } from '@granivan/core/schemas/licence-class.ts';
import { CYCLE_REFUSAL_CODES, CycleRecord, FillRecord, JournalEventRecord, TicketRefusalRecord, ValidatorInputs, type CycleStage } from '@granivan/core/schemas/recorder.ts';
import type { Snapshot } from '@granivan/core/schemas/snapshot.ts';
import { SignedTicket, VenueQuote, Verdict } from '@granivan/core/schemas/validator.ts';
import type { PendingProposal } from '@granivan/db';
import { BLOB_ABSENT, type BlobRead, type StoredRecordRow, type VendorBlobStore, type VerifyResult } from '@granivan/ledger';
import { buildProposal, decide } from '../../../worker/src/analyzer/proposal.ts';
import type { QuantCaller } from '../../../worker/src/analyzer/quant-client.ts';
import { readQuantAnswer } from '../../../worker/src/analyzer/quant-reader.ts';
import { parseRecordedRead, type ChainAnswer, type UnderlyingAnswer } from '../../../worker/src/observer/market-answers.ts';
import { admitSession, reassembleSnapshot, type ObserveInputs } from '../../../worker/src/observer/snapshot.ts';
import { nyCalendarDate } from '../../../worker/src/queue/period.ts';
import { evaluate, type BrokerReread, type ReadPart } from '../../../../services/validator/src/evaluate.ts';
import { loadProposal } from '../../../../services/validator/src/inputs.ts';
import { policyFromRecord } from '../../../../services/validator/src/policy.ts';
import { VERDICT_DOMAIN } from '../../../../services/validator/src/run.ts';

export const LAYERS = ['SESSION', 'SNAPSHOT', 'CANDIDATES', 'RULES', 'VALIDATOR', 'OUTCOME'] as const;
export type Layer = (typeof LAYERS)[number];
export type LayerResult = 'MATCH' | 'DIFF' | 'BLOB_ABSENT' | 'NOT_REPLAYED';

export interface DiffEntry {
  readonly path: string;
  readonly recorded: unknown;
  readonly replayed: unknown;
}

export interface LayerReport {
  readonly layer: Layer;
  readonly result: LayerResult;
  /** Why the layer is BLOB_ABSENT or NOT_REPLAYED, or what a DIFF is; null for a MATCH. */
  readonly detail: string | null;
  readonly diff: readonly DiffEntry[];
}

export interface CycleReport {
  readonly cycle_id: string;
  readonly account_alias: string;
  readonly admitted_at: string;
  readonly outcome: string;
  readonly refusal: { readonly code: string; readonly stage: string } | null;
  readonly verdict: { readonly decision: string; readonly refusal_codes: readonly string[] } | null;
  readonly ticket_refusals: readonly string[];
  readonly traded: boolean;
  readonly journal_events: number;
  readonly fills: number;
  readonly layers: readonly LayerReport[];
}

/** The ledger and its blobs, as the replay reads them. */
export interface ReplaySource {
  chains(): Promise<readonly string[]>;
  records(chainId: string): Promise<readonly StoredRecordRow[]>;
  blob(licence: LicenceClass, sha256: string): Promise<BlobRead>;
  verify(chainId: string): Promise<VerifyResult>;
}

// ---- The diff ----------------------------------------------------------------------------

const MAX_DIFF = 20;

/** Every leaf path where two JSON values differ, up to MAX_DIFF of them. */
export function diffJson(recorded: unknown, replayed: unknown, path = '$', out: DiffEntry[] = []): DiffEntry[] {
  if (out.length >= MAX_DIFF) return out;
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (Array.isArray(recorded) && Array.isArray(replayed)) {
    const n = Math.max(recorded.length, replayed.length);
    for (let i = 0; i < n; i++) diffJson(recorded[i], replayed[i], `${path}[${String(i)}]`, out);
    return out;
  }
  if (isObj(recorded) && isObj(replayed)) {
    for (const k of [...new Set([...Object.keys(recorded), ...Object.keys(replayed)])].sort()) diffJson(recorded[k], replayed[k], `${path}.${k}`, out);
    return out;
  }
  if (canonicalJsonText(recorded ?? null) !== canonicalJsonText(replayed ?? null)) out.push({ path, recorded: recorded ?? null, replayed: replayed ?? null });
  return out;
}

// ---- The records of a chain, by cycle ------------------------------------------------------

interface Row {
  readonly row: StoredRecordRow;
  readonly value: unknown;
}

/** One chain's records, indexed the way a cycle names them. */
export interface ChainIndex {
  readonly chainId: string;
  readonly cycles: readonly { readonly row: StoredRecordRow; readonly record: CycleRecord }[];
  readonly byHash: ReadonlyMap<string, StoredRecordRow>;
  readonly verdicts: readonly Row[];
  readonly inputs: readonly Row[];
  readonly tickets: readonly Row[];
  readonly orders: readonly Row[];
  readonly journal: readonly Row[];
  readonly refusals: readonly Row[];
  readonly fills: readonly Row[];
}

const json = (text: string): unknown => {
  try {
    return parseJson(text);
  } catch {
    return null;
  }
};

export function indexChain(chainId: string, rows: readonly StoredRecordRow[]): ChainIndex {
  const cycles: { row: StoredRecordRow; record: CycleRecord }[] = [];
  const byHash = new Map<string, StoredRecordRow>();
  const lists = { verdicts: [] as Row[], inputs: [] as Row[], tickets: [] as Row[], orders: [] as Row[], journal: [] as Row[], refusals: [] as Row[], fills: [] as Row[] };
  const add = (list: Row[], row: StoredRecordRow, parse: (v: unknown) => { success: boolean; data?: unknown }) => {
    const p = parse(json(row.payload));
    if (p.success) list.push({ row, value: p.data });
  };
  for (const row of rows) {
    byHash.set(row.recordHash, row);
    switch (row.type) {
      case 'recorder.cycle': {
        const p = CycleRecord.safeParse(json(row.payload));
        if (p.success) cycles.push({ row, record: p.data });
        break;
      }
      case 'validator.verdict':
        add(lists.verdicts, row, (v) => Verdict.safeParse(v));
        break;
      case 'validator.inputs':
        add(lists.inputs, row, (v) => ValidatorInputs.safeParse(v));
        break;
      case 'validator.ticket':
        add(lists.tickets, row, (v) => SignedTicket.safeParse(v));
        break;
      case 'executor.order':
        add(lists.orders, row, (v) => ExecutorOrderRecord.safeParse(v));
        break;
      case 'executor.journal-event':
        add(lists.journal, row, (v) => JournalEventRecord.safeParse(v));
        break;
      case 'executor.ticket-refusal':
        add(lists.refusals, row, (v) => TicketRefusalRecord.safeParse(v));
        break;
      case 'executor.fill':
        add(lists.fills, row, (v) => FillRecord.safeParse(v));
        break;
      default:
        break;
    }
  }
  return { chainId, cycles, byHash, ...lists };
}

// ---- The replay of one cycle ---------------------------------------------------------------

class Absent extends Error {
  constructor(what: string) {
    super(`blob absent: ${what}`);
  }
}

/** A recorded cycle that lacks what a layer needs (not a blob: a field the record left null). */
class Unreplayable extends Error {}

type Blocked = { readonly result: 'BLOB_ABSENT' | 'NOT_REPLAYED'; readonly detail: string };

/** A replayed refusal of the cycle: the code and the stage the replay reached it at. */
interface Reached {
  readonly outcome: 'PROPOSED' | 'NO_TRADE' | 'REFUSED' | null;
  readonly code: string | null;
  readonly stage: CycleStage | null;
}

/** The part of a record that may be ABSENT, or null. */
function present<T extends { readonly status: string }>(x: T): Extract<T, { status: 'PRESENT' }> | null {
  return x.status === 'PRESENT' ? (x as Extract<T, { status: 'PRESENT' }>) : null;
}

const isCycleRefusal = (code: string | null): boolean => code !== null && (CYCLE_REFUSAL_CODES as readonly string[]).includes(code);
const decoder = new TextDecoder('utf-8', { fatal: true });
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

function layer(l: Layer, result: LayerResult, detail: string | null = null, diff: readonly DiffEntry[] = []): LayerReport {
  return { layer: l, result, detail, diff };
}

/** The stage a cycle reaches only through inputs it did not record (the outside world). */
const EXTERNAL: Readonly<Record<CycleStage, boolean>> = { ADMISSION: true, ACCOUNT: true, SESSION: false, RECORDS: true, MARKET_DATA: true, SNAPSHOT: false, ANALYZER: false };

function pendingRowOf(chainId: string, row: StoredRecordRow): PendingProposal {
  return {
    chainId,
    seq: BigInt(row.seq),
    prevHash: row.prevHash,
    recordHash: row.recordHash,
    type: row.type,
    schemaVersion: row.schemaVersion,
    payload: row.payload,
    payloadRefs: row.payloadRefs,
    writtenAt: Instant.fromEpochMicros(BigInt(row.writtenAtMicros)).toString(),
    spoolId: row.spoolId,
  };
}

function part<T>(p: { readonly status: 'OK'; readonly value: T } | { readonly status: 'FAILED'; readonly code: string }): ReadPart<T> {
  return p.status === 'OK' ? { ok: true, value: p.value } : { ok: false, code: p.code };
}

/** Model slots replay ABSENT (item 4): every slot the worker holds, at its authority, answering nothing. */
function absentAnswers(): SlotAnswer[] {
  return slotsOf('worker').map((s) => ({ slot: s.definition.name, authority: s.authority, answer: ABSENT, callRecordHashes: [] }));
}

export interface ReplayDeps {
  readonly source: ReplaySource;
  /** py/quant, or null when the replay may not call it (then CANDIDATES is NOT_REPLAYED). */
  readonly quant: QuantCaller | null;
}

export async function replayCycle(deps: ReplayDeps, chain: ChainIndex, cycleRow: StoredRecordRow, c: CycleRecord): Promise<CycleReport> {
  const layers: LayerReport[] = [];
  const refusal = present(c.refusal);
  const strategy = present(c.strategy)?.pin ?? null;
  const entryWindow = present(c.entry_window);
  const sessionTable = present(c.session_table);
  const reconciledRead = present(c.reconciled);
  const quantAnswer = present(c.quant_answer);
  const proposalRef = present(c.proposal);
  const blob = async (licence: LicenceClass, sha: string, what: string): Promise<Uint8Array> => {
    const r = await deps.source.blob(licence, sha);
    if (r.status === BLOB_ABSENT) throw new Absent(what);
    return r.bytes;
  };
  const recordedStage = refusal?.stage ?? null;
  let reached = { outcome: null, code: null, stage: null } as Reached;
  /** Layers past the point the replay could reach: blocked by an absent blob, or by a refusal. */
  let blocked = null as Blocked | null;
  const refusedAt = (stage: CycleStage, err: unknown): boolean => {
    const code = codeOf(err);
    if (!isCycleRefusal(code)) return false;
    reached = { outcome: 'REFUSED', code, stage };
    blocked = { result: 'NOT_REPLAYED', detail: `the replay refused at ${stage} with ${String(code)}` };
    return true;
  };
  const externalStop = (): boolean => {
    // A refusal from outside the recorded inputs is itself the input: reached as recorded.
    if (refusal === null || !EXTERNAL[refusal.stage]) return false;
    reached = { outcome: 'REFUSED', code: refusal.code, stage: refusal.stage };
    blocked = { result: 'NOT_REPLAYED', detail: `the cycle was refused at ${refusal.stage} by an input from outside the record` };
    return true;
  };

  // ADMISSION and ACCOUNT: nothing to re-run; a refusal there came from outside.
  if (refusal !== null && (recordedStage === 'ADMISSION' || recordedStage === 'ACCOUNT')) externalStop();

  // SESSION.
  let table: SessionTableReader | null = null;
  let inputs: ObserveInputs | null = null;
  if (blocked === null) {
    try {
      if (strategy === null || entryWindow === null) throw new Unreplayable('the cycle recorded no strategy');
      if (sessionTable !== null) {
        const doc = json(decoder.decode(await blob('PUBLIC', sessionTable.sha256, 'the session table')));
        table = sessionTableFromDocument(doc);
        if (table.tableHash !== sessionTable.table_hash) {
          layers.push(layer('SESSION', 'DIFF', 'the stored session table is not the one recorded', [{ path: '$.table_hash', recorded: sessionTable.table_hash, replayed: table.tableHash }]));
        }
      }
      inputs = {
        asOf: Instant.parse(c.admitted_at),
        binding: c.binding,
        accountAlias: c.account_alias,
        strategyName: strategy.name,
        daysToExpiryMin: entryWindow.days_to_expiry_min,
        daysToExpiryMax: entryWindow.days_to_expiry_max,
        table,
      };
      try {
        admitSession(inputs);
        if (recordedStage === 'SESSION') layers.push(layer('SESSION', 'DIFF', `admission passed where the cycle refused with ${String(refusal?.code)}`));
        else if (!layers.some((l) => l.layer === 'SESSION')) layers.push(layer('SESSION', 'MATCH'));
      } catch (err) {
        if (!refusedAt('SESSION', err)) throw err;
        layers.push(layer('SESSION', recordedStage === 'SESSION' ? 'MATCH' : 'DIFF', recordedStage === 'SESSION' ? null : `admission refused with ${String(codeOf(err))}`));
      }
    } catch (err) {
      if (err instanceof Absent) {
        layers.push(layer('SESSION', 'BLOB_ABSENT', err.message));
        blocked = { result: 'BLOB_ABSENT', detail: 'needs the session table' };
      } else if (!(err instanceof Unreplayable)) {
        throw err;
      } else {
        layers.push(layer('SESSION', 'DIFF', err.message));
        blocked = { result: 'NOT_REPLAYED', detail: err.message };
      }
    }
  } else layers.push(layer('SESSION', blocked.result, blocked.detail));

  // RECORDS and MARKET_DATA came from outside: a refusal there is reached as recorded.
  if (blocked === null && (recordedStage === 'RECORDS' || recordedStage === 'MARKET_DATA')) externalStop();

  // SNAPSHOT.
  let snapshot: { snapshot: Snapshot; snapshotId: string } | null = null;
  if (blocked === null && inputs !== null) {
    try {
      if (reconciledRead === null) throw new Unreplayable('the cycle recorded no reconciled records');
      const records = { body: reconciledRead.body, eventTime: Instant.parse(reconciledRead.event_time), receiptTime: Instant.parse(reconciledRead.receipt_time) };
      const chainAnswers: ChainAnswer[] = [];
      let underlying: UnderlyingAnswer | null = null;
      for (const r of c.market_reads) {
        const bytes = await blob('ALPACA_MSA', r.sha256, `the ${r.tool} answer${r.expiry === null ? '' : ` for ${r.expiry}`}`);
        try {
          const v = parseRecordedRead(r.tool, r.underlying, r.expiry, bytes);
          if (r.tool === 'get_option_chain') chainAnswers.push(v as ChainAnswer);
          else underlying = v as UnderlyingAnswer;
        } catch (err) {
          if (!refusedAt('SNAPSHOT', err)) throw err;
        }
      }
      if (blocked === null) {
        if (underlying === null) throw new Unreplayable('the cycle recorded no underlying quote');
        try {
          snapshot = reassembleSnapshot(inputs, records, chainAnswers, underlying);
        } catch (err) {
          if (!refusedAt('SNAPSHOT', err)) throw err;
        }
      }
      if (snapshot !== null) {
        layers.push(
          snapshot.snapshotId === c.snapshot_id
            ? layer('SNAPSHOT', 'MATCH')
            : layer('SNAPSHOT', 'DIFF', 'the replayed snapshot is not the recorded one', [{ path: '$.snapshot_id', recorded: c.snapshot_id, replayed: snapshot.snapshotId }]),
        );
      } else {
        const r: Reached = reached;
        layers.push(r.stage === 'SNAPSHOT' && recordedStage === 'SNAPSHOT' && r.code === refusal?.code ? layer('SNAPSHOT', 'MATCH') : layer('SNAPSHOT', 'DIFF', `the replay refused with ${String(r.code)}`));
      }
    } catch (err) {
      if (err instanceof Absent) {
        layers.push(layer('SNAPSHOT', 'BLOB_ABSENT', err.message));
        blocked = { result: 'BLOB_ABSENT', detail: 'needs the replayed snapshot' };
      } else if (err instanceof Unreplayable) {
        layers.push(layer('SNAPSHOT', 'DIFF', err.message));
        blocked = { result: 'NOT_REPLAYED', detail: err.message };
      } else throw err;
    }
  } else layers.push(layer('SNAPSHOT', blocked?.result ?? 'NOT_REPLAYED', blocked?.detail ?? 'admission did not run'));

  // CANDIDATES: py/quant again, on the replayed snapshot.
  let response: QuantSkeletonResponse | null = null;
  if (blocked === null && snapshot !== null && strategy !== null) {
    if (quantAnswer === null && refusal?.stage === 'ANALYZER') {
      // py/quant never answered (QUANT_CALL_FAILED): the refusal came from outside.
      reached = { outcome: 'REFUSED', code: refusal.code, stage: 'ANALYZER' };
      blocked = { result: 'NOT_REPLAYED', detail: 'py/quant did not answer the cycle' };
      layers.push(layer('CANDIDATES', 'NOT_REPLAYED', 'py/quant did not answer the cycle'));
    } else if (deps.quant === null) {
      layers.push(layer('CANDIDATES', 'NOT_REPLAYED', 'no py/quant was given'));
      blocked = { result: 'NOT_REPLAYED', detail: 'needs py/quant' };
    } else {
      const answer = await deps.quant({ schema_version: 1, function: QUANT_SKELETON_FUNCTION, strategy: strategy, snapshot_id: snapshot.snapshotId, snapshot: snapshot.snapshot, fee_row: c.fee_row });
      const diff: DiffEntry[] = [];
      if (quantAnswer === null) diff.push({ path: '$.quant_answer', recorded: null, replayed: { status: answer.status } });
      else {
        if (answer.status !== quantAnswer.http_status) diff.push({ path: '$.quant_answer.status', recorded: quantAnswer.http_status, replayed: answer.status });
        if (sha256(answer.body) !== quantAnswer.sha256) diff.push({ path: '$.quant_answer.sha256', recorded: quantAnswer.sha256, replayed: sha256(answer.body) });
      }
      try {
        response = readQuantAnswer(answer, { pin: strategy, snapshotId: snapshot.snapshotId, snapshot: snapshot.snapshot });
        if (response.candidate_set_id !== c.candidate_set_id) diff.push({ path: '$.candidate_set_id', recorded: c.candidate_set_id, replayed: response.candidate_set_id });
      } catch (err) {
        if (!refusedAt('ANALYZER', err)) throw err;
        const r: Reached = reached;
        if (!(recordedStage === 'ANALYZER' && r.code === refusal?.code)) diff.push({ path: '$.refusal', recorded: refusal, replayed: { code: r.code, stage: r.stage } });
      }
      layers.push(diff.length === 0 ? layer('CANDIDATES', 'MATCH') : layer('CANDIDATES', 'DIFF', "py/quant's answer is not the recorded one", diff));
    }
  } else layers.push(layer('CANDIDATES', blocked?.result ?? 'NOT_REPLAYED', blocked?.detail ?? 'the snapshot was not replayed'));

  // RULES: the selection and the Proposal, every slot ABSENT.
  const proposalRow = proposalRef === null ? null : (chain.byHash.get(proposalRef.record_hash) ?? null);
  if (blocked === null && response !== null && snapshot !== null) {
    const answers = absentAnswers();
    const built = buildProposal({ snapshot: snapshot.snapshot, snapshotId: snapshot.snapshotId, response, answers, selection: decide(response, answers), jobId: c.cycle_id, admittedAt: c.admitted_at });
    reached = { outcome: built.selected.candidate_id === null ? 'NO_TRADE' : 'PROPOSED', code: null, stage: null };
    if (proposalRow === null) layers.push(layer('RULES', 'DIFF', 'the cycle names no sealed Proposal', [{ path: '$', recorded: null, replayed: built }]));
    else if (canonicalJsonText(built) === proposalRow.payload) layers.push(layer('RULES', 'MATCH'));
    else layers.push(layer('RULES', 'DIFF', 'the replayed Proposal is not the sealed one', diffJson(json(proposalRow.payload), json(canonicalJsonText(built)))));
  } else layers.push(layer('RULES', blocked?.result ?? 'NOT_REPLAYED', blocked?.detail ?? 'the candidates were not replayed'));

  // VALIDATOR: the evaluator on the sealed Proposal and its recorded inputs. It needs the
  // stored snapshot and candidate set, not the replayed ones, so it runs whatever blocked the
  // layers above, as long as there is a Verdict.
  const verdictRow = proposalRow === null ? undefined : chain.verdicts.find((v) => (v.value as Verdict).proposal.record_hash === proposalRow.recordHash);
  let verdictSummary: CycleReport['verdict'] = null;
  const ticketIds: string[] = [];
  if (proposalRow === null || verdictRow === undefined) {
    layers.push(layer('VALIDATOR', 'NOT_REPLAYED', proposalRow === null ? 'the cycle sealed no Proposal' : 'no Verdict answers the Proposal yet'));
  } else {
    const verdict = verdictRow.value as Verdict;
    verdictSummary = { decision: verdict.decision, refusal_codes: [...verdict.refusal_codes] };
    const verdictId = contentId(VERDICT_DOMAIN, verdict);
    const ticketRow = chain.tickets.find((t) => (t.value as SignedTicket).body.verdict_id === verdictId);
    if (ticketRow !== undefined) ticketIds.push((ticketRow.value as SignedTicket).ticket_id);
    const inputsRow = chain.inputs.find((i) => (i.value as ValidatorInputs).verdict_id === verdictId);
    if (inputsRow === undefined) layers.push(layer('VALIDATOR', 'NOT_REPLAYED', 'the Verdict has no recorded inputs (sealed before Step 1f)'));
    else {
      try {
        layers.push(await replayValidator(deps, chain.chainId, proposalRow, verdict, inputsRow.value as ValidatorInputs, ticketRow?.value as SignedTicket | undefined));
      } catch (err) {
        if (!(err instanceof Absent)) throw err;
        layers.push(layer('VALIDATOR', 'BLOB_ABSENT', err.message));
      }
    }
  }

  // OUTCOME.
  const final: Reached = reached;
  const outcomeBlocked = blocked;
  if (final.outcome === null) layers.push(layer('OUTCOME', outcomeBlocked?.result === 'BLOB_ABSENT' ? 'BLOB_ABSENT' : 'NOT_REPLAYED', outcomeBlocked?.detail ?? 'the replay reached no outcome'));
  else {
    const recorded = { outcome: c.outcome, code: refusal?.code ?? null, stage: refusal?.stage ?? null };
    const replayed = { outcome: final.outcome, code: final.code, stage: final.stage };
    const diff = diffJson(recorded, replayed);
    layers.push(diff.length === 0 ? layer('OUTCOME', 'MATCH') : layer('OUTCOME', 'DIFF', 'the replay reached another outcome', diff));
  }

  // What the Executor did with the ticket: reported, not replayed (the broker's answers are its own).
  const clientOrderIds = new Set(chain.orders.filter((o) => ticketIds.includes(String((o.value as ExecutorOrderRecord).ticket_id))).map((o) => (o.value as ExecutorOrderRecord).client_order_id));
  return {
    cycle_id: c.cycle_id,
    account_alias: c.account_alias,
    admitted_at: c.admitted_at,
    outcome: c.outcome,
    refusal: refusal === null ? null : { code: refusal.code, stage: refusal.stage },
    verdict: verdictSummary,
    ticket_refusals: chain.refusals.filter((r) => ticketIds.includes((r.value as TicketRefusalRecord).ticket_id)).map((r) => (r.value as TicketRefusalRecord).code),
    traded: clientOrderIds.size > 0,
    journal_events: chain.journal.filter((j) => clientOrderIds.has((j.value as JournalEventRecord).client_order_id)).length,
    fills: chain.fills.filter((f) => clientOrderIds.has((f.value as FillRecord).client_order_id)).length,
    layers: LAYERS.map((l) => layers.find((x) => x.layer === l) ?? layer(l, 'NOT_REPLAYED', 'not reached')),
  };
}

async function replayValidator(deps: ReplayDeps, chainId: string, proposalRow: StoredRecordRow, verdict: Verdict, inputs: ValidatorInputs, ticket: SignedTicket | undefined): Promise<LayerReport> {
  // The stored snapshot and candidate set, read as the signer reads them; absent is absent.
  const refs = json(proposalRow.payloadRefs);
  for (const r of Array.isArray(refs) ? (refs as { licence: LicenceClass; sha256: string }[]) : []) {
    if ((await deps.source.blob(r.licence, r.sha256)).status === BLOB_ABSENT) throw new Absent(`the ${r.licence} input ${r.sha256.slice(0, 12)} of the Proposal`);
  }
  const store: VendorBlobStore = {
    get: (licence, sha) => deps.source.blob(licence, sha),
    has: async (licence, sha) => (await deps.source.blob(licence, sha)).status !== BLOB_ABSENT,
    put: () => Promise.reject(new Unreplayable('the replay writes nothing')),
  };
  const input = await loadProposal(pendingRowOf(chainId, proposalRow), store);
  let venueQuote: ReadPart<VenueQuote>;
  const vq = inputs.venue_quote;
  if (vq.status === 'OK') {
    const r = await deps.source.blob('IBKR', vq.sha256);
    if (r.status === BLOB_ABSENT) throw new Absent('the VenueQuote (IBKR)');
    venueQuote = { ok: true, value: VenueQuote.parse(json(decoder.decode(r.bytes))) };
  } else venueQuote = { ok: false, code: vq.code };
  const reread: BrokerReread = {
    account: part(inputs.account),
    positions: part(inputs.positions),
    openOrders: part(inputs.open_orders),
    venueQuote,
    venueQuoteSha256: vq.status === 'OK' ? vq.sha256 : null,
  };
  const evaluation = evaluate(input, reread, {
    binding: inputs.binding,
    accountAlias: inputs.account_alias,
    now: Instant.parse(inputs.now),
    tradingState: inputs.trading_state,
    inFlight: inputs.in_flight.status === 'ABSENT' ? null : inputs.in_flight.reservations.map((m) => Money.parseAs('USD', m)),
    peakNlv: inputs.peak_nlv.status === 'ABSENT' ? null : Money.parseAs('USD', inputs.peak_nlv.amount),
    policy: policyFromRecord(inputs.policy),
  });
  const diff = diffJson(verdict, json(canonicalJsonText(evaluation.verdict)));
  // The ticket's plan: its body less what the signer adds under the account lock.
  const ADDED = ['account_id', 'verdict_id', 'expires_at', 'nonce'];
  const sealedPlan = ticket === undefined ? null : Object.fromEntries(Object.entries(ticket.body).filter(([k]) => !ADDED.includes(k)));
  diffJson(sealedPlan, evaluation.ticket === null ? null : json(canonicalJsonText(evaluation.ticket)), '$.ticket', diff);
  return diff.length === 0 ? layer('VALIDATOR', 'MATCH') : layer('VALIDATOR', 'DIFF', 'the replayed Verdict or ticket is not the sealed one', diff);
}

// ---- The run over the ledger -------------------------------------------------------------

export interface ChainCheck {
  readonly chain: string;
  readonly ok: boolean;
  readonly seq: string | null;
  readonly code: string | null;
}

export interface ReplayRun {
  readonly cycles: readonly CycleReport[];
  readonly chains: readonly ChainCheck[];
}

export type ReplayTarget = { readonly cycleId: string } | { readonly day: CalendarDate };

/** Replays the target's cycles, in the order they were admitted, and verifies every chain read. */
export async function replay(deps: ReplayDeps, target: ReplayTarget): Promise<ReplayRun> {
  const found: { chain: ChainIndex; row: StoredRecordRow; record: CycleRecord }[] = [];
  const checks: ChainCheck[] = [];
  for (const chainId of await deps.source.chains()) {
    const rows = await deps.source.records(chainId);
    const index = indexChain(chainId, rows);
    const hits = index.cycles.filter(({ record }) => ('cycleId' in target ? record.cycle_id === target.cycleId : nyCalendarDate(Instant.parse(record.admitted_at)).equals(target.day)));
    if (hits.length === 0) continue;
    const v = await deps.source.verify(chainId);
    // The chain is named by its first cycle's alias, never by its id (the account's opaque id).
    const name = chainId === 'system' ? 'system' : (hits[0]?.record.account_alias ?? 'account');
    checks.push(v.ok ? { chain: name, ok: true, seq: null, code: null } : { chain: name, ok: false, seq: v.seq.toString(), code: v.code });
    for (const h of hits) found.push({ chain: index, ...h });
  }
  found.sort((a, b) => (a.record.admitted_at < b.record.admitted_at ? -1 : a.record.admitted_at > b.record.admitted_at ? 1 : a.record.cycle_id < b.record.cycle_id ? -1 : 1));
  const cycles: CycleReport[] = [];
  for (const f of found) cycles.push(await replayCycle(deps, f.chain, f.row, f.record));
  return { cycles, chains: checks };
}

// ---- The day report ------------------------------------------------------------------------

export interface DayReport {
  readonly cycles: number;
  readonly trades: number;
  readonly no_trade: number;
  /** Refusals by reason: the cycle's own (`cycle:<code>`), the Validator's (`validator:<code>`, one per failed check) and the Executor's (`executor:<code>`). */
  readonly refusals: Readonly<Record<string, number>>;
  readonly layers: Readonly<Record<LayerResult, number>>;
  /** Layers that matched over layers replayed (MATCH + DIFF + BLOB_ABSENT), to two places; null when none was replayed. */
  readonly match_rate: string | null;
  readonly chains_verified: boolean;
}

export function dayReport(run: ReplayRun): DayReport {
  const refusals = new Map<string, number>();
  const bump = (k: string) => refusals.set(k, (refusals.get(k) ?? 0) + 1);
  const counts: Record<LayerResult, number> = { MATCH: 0, DIFF: 0, BLOB_ABSENT: 0, NOT_REPLAYED: 0 };
  for (const c of run.cycles) {
    if (c.refusal !== null) bump(`cycle:${c.refusal.code}`);
    for (const code of c.verdict?.refusal_codes ?? []) bump(`validator:${code}`);
    for (const code of c.ticket_refusals) bump(`executor:${code}`);
    for (const l of c.layers) counts[l.result] += 1;
  }
  const replayed = BigInt(counts.MATCH + counts.DIFF + counts.BLOB_ABSENT);
  const rate = replayed === 0n ? null : (() => {
    const hundredths = (BigInt(counts.MATCH) * 10_000n) / replayed;
    return `${(hundredths / 100n).toString()}.${(hundredths % 100n).toString().padStart(2, '0')}`;
  })();
  return {
    cycles: run.cycles.length,
    trades: run.cycles.filter((c) => c.traded).length,
    no_trade: run.cycles.filter((c) => c.outcome === 'NO_TRADE').length,
    refusals: Object.fromEntries([...refusals.entries()].sort(([a], [b]) => (a < b ? -1 : 1))),
    layers: counts,
    match_rate: rate,
    chains_verified: run.chains.every((c) => c.ok),
  };
}

/** Every replayed layer matched, none was absent, and every chain verified. */
export function fullyMatched(run: ReplayRun): boolean {
  return run.chains.every((c) => c.ok) && run.cycles.every((c) => c.layers.every((l) => l.result === 'MATCH' || l.result === 'NOT_REPLAYED'));
}
