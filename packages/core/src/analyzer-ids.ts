/**
 * The content ids of the Observer's and the Analyzer's objects (Step 1c; §4.3 to §4.5).
 * Identical in py/quant (granivan_quant.ids); evals/analyzer/ids.json holds the shared
 * vectors both languages pass.
 *
 * - snapshot id: contentId('granivan.snapshot/1', snapshot).
 * - candidate id: contentId('granivan.candidate/1', {strategy_version, legs}), where each leg
 *   is {contract, ratio, side} with the contract as ContractId.toCanonical() writes it
 *   (decimal strings, never a class instance) but with `broker_ids` emptied, and the legs
 *   sorted by their canonical text. So the id depends neither on the snapshot (§4.4: it
 *   survives re-validation on a fresh snapshot), nor on the order the legs are listed in,
 *   nor on which broker's alias for the contract the chain carried (an Alpaca symbol, an
 *   IBKR conid): the contract's terms are its identity, a broker id is a name for it.
 * - candidate-set id: contentId('granivan.candidate-set/1', set).
 * - strategy parameters hash: contentId('granivan.strategy-parameters/1', the parameter file
 *   as parsed), so a reformatted file keeps its hash and a changed value changes it.
 * - strategy version: contentId('granivan.strategy-version/1', {code_version, name,
 *   parameters_hash}) (§6.2: the version covers the code and the parameters; prompts, model
 *   ids and the library snapshot join it when a strategy has them).
 */
import { canonicalJsonText } from './canonical-json.ts';
import { contentId } from './content-id.ts';
import { ContractId } from './contract-id.ts';

export const SNAPSHOT_ID_DOMAIN = 'granivan.snapshot/1';
export const CANDIDATE_ID_DOMAIN = 'granivan.candidate/1';
export const CANDIDATE_SET_ID_DOMAIN = 'granivan.candidate-set/1';
export const STRATEGY_PARAMETERS_DOMAIN = 'granivan.strategy-parameters/1';
export const STRATEGY_VERSION_DOMAIN = 'granivan.strategy-version/1';
export const SESSION_TABLE_DOMAIN = 'granivan.session-table/1';

export type LegSide = 'BUY' | 'SELL';

/** One leg of a candidate's identity: the full contract (parsed, so every field is checked, G2), its ratio and side. */
export interface CandidateIdentityLeg {
  readonly contract: unknown;
  readonly ratio: number;
  readonly side: LegSide;
}

export function snapshotId(snapshot: unknown): string {
  return contentId(SNAPSHOT_ID_DOMAIN, snapshot);
}

export function candidateSetId(set: unknown): string {
  return contentId(CANDIDATE_SET_ID_DOMAIN, set);
}

/** The hashed form of a candidate's identity (exported for the vectors). */
export function candidateIdentity(strategyVersion: string, legs: readonly CandidateIdentityLeg[]): { strategy_version: string; legs: unknown[] } {
  const hashed = legs.map((l) => {
    if (!Number.isSafeInteger(l.ratio) || l.ratio < 1) throw new TypeError('a leg ratio is a positive integer');
    if (l.side !== 'BUY' && l.side !== 'SELL') throw new TypeError('a leg side is BUY or SELL');
    // ContractId.parse refuses an incomplete contract; toCanonical() is the hashed form.
    return { contract: { ...ContractId.parse(l.contract).toCanonical(), broker_ids: {} }, ratio: l.ratio, side: l.side };
  });
  const keyed = hashed.map((h) => [canonicalJsonText(h), h] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { strategy_version: strategyVersion, legs: keyed.map(([, h]) => h) };
}

export function candidateId(strategyVersion: string, legs: readonly CandidateIdentityLeg[]): string {
  if (!/^[0-9a-f]{64}$/.test(strategyVersion)) throw new TypeError('a strategy version is a content id');
  if (legs.length === 0) throw new TypeError('a candidate has at least one leg');
  return contentId(CANDIDATE_ID_DOMAIN, candidateIdentity(strategyVersion, legs));
}

export function strategyParametersHash(parameters: unknown): string {
  return contentId(STRATEGY_PARAMETERS_DOMAIN, parameters);
}

export function strategyVersion(name: string, codeVersion: string, parametersHash: string): string {
  return contentId(STRATEGY_VERSION_DOMAIN, { code_version: codeVersion, name, parameters_hash: parametersHash });
}

export function sessionTableHash(document: unknown): string {
  return contentId(SESSION_TABLE_DOMAIN, document);
}
