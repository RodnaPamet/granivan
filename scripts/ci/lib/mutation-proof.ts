// The pure half of scripts/ci/mutation-proof.ts (Step 0H-review): the spec, the patch and
// the verdict. Adapted from inflect-compliance scripts/mutation-proof.ts (commit
// 29e834e48ea4); its two rules are kept: a patch that does not apply raises before any
// test runs, and "ran nothing" is never read as a pass. Added here: three runners (Jest,
// pytest, and tsc for compile-time mutants such as packages/core/src/money.type-test.ts),
// a mutation may name its own suites, and a survivor is written down as equivalent with
// its reason or it fails the run.
import { parseJestSummary, summaryIsGreen, summaryRanSomething } from '../../../tests/helpers/jest-summary.ts';
import { parsePytestSummary, pytestIsGreen, pytestRanSomething } from '../../../tests/helpers/pytest-summary.ts';

export type Runner = 'jest' | 'pytest' | 'tsc';
export const RUNNERS: readonly Runner[] = ['jest', 'pytest', 'tsc'];

export interface Mutation {
  readonly label: string;
  readonly file: string;
  readonly find: string;
  readonly replace: string;
  /** The suites to run for this mutation; the spec's when absent. */
  readonly suites?: readonly string[];
  readonly runner?: Runner;
  /** Why the mutant cannot change behaviour. A mutant with a reason is expected to survive. */
  readonly equivalent?: string;
}

export interface Spec {
  readonly title: string;
  readonly runner: Runner;
  readonly suites: readonly string[];
  readonly mutations: readonly Mutation[];
}

export class SpecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpecError';
  }
}

const isRunner = (v: unknown): v is Runner => typeof v === 'string' && (RUNNERS as readonly string[]).includes(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string' && s !== '');

/** Validates a parsed spec file; every field is required but a mutation's suites, runner and equivalent. */
export function parseSpec(raw: unknown, where: string): Spec {
  const fail = (m: string): never => {
    throw new SpecError(`${where}: ${m}`);
  };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) fail('not an object');
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!['title', 'runner', 'suites', 'mutations', 'comment'].includes(k)) fail(`unknown key ${k}`);
  if (typeof o['title'] !== 'string' || o['title'] === '') fail('title must be a non-empty string');
  if (!isRunner(o['runner'])) fail(`runner must be one of ${RUNNERS.join(', ')}`);
  if (!isStrings(o['suites'])) fail('suites must be a non-empty array of paths');
  if (!Array.isArray(o['mutations']) || o['mutations'].length === 0) fail('mutations must be a non-empty array');
  const labels = new Set<string>();
  const mutations = (o['mutations'] as unknown[]).map((m, i) => {
    if (typeof m !== 'object' || m === null || Array.isArray(m)) return fail(`mutation ${i} is not an object`);
    const r = m as Record<string, unknown>;
    for (const k of Object.keys(r)) {
      if (!['label', 'file', 'find', 'replace', 'suites', 'runner', 'equivalent'].includes(k)) fail(`mutation ${i}: unknown key ${k}`);
    }
    for (const k of ['label', 'file', 'find'] as const) if (typeof r[k] !== 'string' || r[k] === '') fail(`mutation ${i}: ${k} must be a non-empty string`);
    if (typeof r['replace'] !== 'string') fail(`mutation ${i}: replace must be a string`);
    if (r['find'] === r['replace']) fail(`mutation ${i}: find and replace are equal`);
    if (r['suites'] !== undefined && !isStrings(r['suites'])) fail(`mutation ${i}: suites must be a non-empty array of paths`);
    if (r['runner'] !== undefined && !isRunner(r['runner'])) fail(`mutation ${i}: runner must be one of ${RUNNERS.join(', ')}`);
    if (r['equivalent'] !== undefined && (typeof r['equivalent'] !== 'string' || r['equivalent'].length < 20)) {
      fail(`mutation ${i}: equivalent must give the reason (at least 20 characters)`);
    }
    if (labels.has(r['label'] as string)) fail(`mutation ${i}: duplicate label ${String(r['label'])}`);
    labels.add(r['label'] as string);
    return r as unknown as Mutation;
  });
  return { title: o['title'] as string, runner: o['runner'] as Runner, suites: o['suites'] as string[], mutations };
}

/** The mutated text, or a raise: the anchor must match exactly once and change the text. */
export function applyMutation(original: string, m: Pick<Mutation, 'label' | 'file' | 'find' | 'replace'>): string {
  const hits = original.split(m.find).length - 1;
  if (hits !== 1) {
    // RAISE, do not continue: a result printed after this would describe unmutated source.
    throw new SpecError(`${m.label}: PATCH FAILED: the anchor matched ${hits} times in ${m.file}. No test was run and no result is reported.`);
  }
  const mutated = original.replace(m.find, () => m.replace);
  if (mutated === original) throw new SpecError(`${m.label}: PATCH FAILED: ${m.file} is unchanged.`);
  return mutated;
}

export interface RunOutcome {
  readonly ran: boolean;
  readonly red: boolean;
  /** Failed tests (or suites that failed to load, or tsc errors). */
  readonly failed: number;
}

/** Reads one run's verdict. Throws when the output cannot be read; never guesses green. */
export function readOutcome(runner: Runner, output: string, status: number | null): RunOutcome {
  if (runner === 'jest') {
    const s = parseJestSummary(output);
    return { ran: summaryRanSomething(s), red: !summaryIsGreen(s), failed: s.testsFailed || s.suitesFailed };
  }
  if (runner === 'pytest') {
    const s = parsePytestSummary(output, status);
    return { ran: pytestRanSomething(s), red: !pytestIsGreen(s), failed: s.failed + s.errors };
  }
  if (status === null) throw new Error('tsc was killed by a signal: no verdict');
  // tsc prints nothing on success and one "error TSnnnn" per diagnostic otherwise; its
  // exit status is 0 or 2 (diagnostics) or 1 (bad usage, which is not a verdict).
  const errors = (output.match(/error TS\d+/g) ?? []).length;
  if (status === 1) throw new Error(`tsc exited 1 (usage or configuration): ${output.slice(0, 500)}`);
  if (status === 0 && errors > 0) throw new Error('tsc exited 0 but printed errors');
  if (status !== 0 && errors === 0) throw new Error(`tsc exited ${status} without an error TS line`);
  return { ran: true, red: status !== 0, failed: errors };
}

export type MutantState = 'KILLED' | 'SURVIVED' | 'EQUIVALENT' | 'EQUIVALENT BUT KILLED' | 'RAN NOTHING';

export function classify(m: Pick<Mutation, 'equivalent'>, o: RunOutcome): MutantState {
  if (!o.ran) return 'RAN NOTHING';
  if (m.equivalent !== undefined) return o.red ? 'EQUIVALENT BUT KILLED' : 'EQUIVALENT';
  return o.red ? 'KILLED' : 'SURVIVED';
}

/** A run passes only when every mutant is KILLED or a written-down EQUIVALENT. */
export function runPasses(states: readonly MutantState[]): boolean {
  return states.every((s) => s === 'KILLED' || s === 'EQUIVALENT');
}
