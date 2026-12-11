// The pure parts of scripts/ledger/measure-verify.ts (Step 0H-evidence): the median and the
// worst of a verifier's runs, and the markdown the workflow writes to its job summary.
import type { SeedReport } from './seed-synthetic.ts';

export const BUDGET_MS = 60_000;

export interface Timing {
  readonly runsMs: readonly number[];
  readonly medianMs: number;
  readonly worstMs: number;
}

/** The median (for an odd count, the middle run) and the worst of the runs. */
export function timing(runsMs: readonly number[]): Timing {
  const sorted = [...runsMs].sort((a, b) => a - b);
  return { runsMs, medianMs: sorted[Math.floor(sorted.length / 2)] ?? 0, worstMs: sorted.at(-1) ?? 0 };
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

export function summaryMarkdown(r: { seed: SeedReport; ts: Timing; py: Timing; postgres: string; commit: string; runner: Record<string, string>; budgetMs: number }): string {
  return [
    `## Ledger verifier timing, ${r.seed.records.toLocaleString('en-US')} records`,
    '',
    '| Verifier | Median | Worst | Runs | Budget |',
    '| --- | --- | --- | --- | --- |',
    `| TypeScript \`granivan-ledger verify\` | ${seconds(r.ts.medianMs)} | ${seconds(r.ts.worstMs)} | ${r.ts.runsMs.map(seconds).join(', ')} | under ${seconds(r.budgetMs)}: ${r.ts.medianMs < r.budgetMs ? 'met' : 'NOT met'} |`,
    `| Python \`python -m granivan_core.ledger verify\` | ${seconds(r.py.medianMs)} | ${seconds(r.py.worstMs)} | ${r.py.runsMs.map(seconds).join(', ')} | recorded beside it |`,
    '',
    `- Chain: \`${r.seed.chainId}\`, ${r.seed.records} records, seed ${String(r.seed.seed)}; payload median ${String(r.seed.payloadBytes.median)} B, p99 ${String(r.seed.payloadBytes.p99)} B, max ${String(r.seed.payloadBytes.max)} B; ${String(r.seed.withRefs)} records with payload_refs (${String(r.seed.refs)} refs, every blob absent); sealed in ${seconds(r.seed.ms)}.`,
    `- Runner: ${Object.entries(r.runner).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
    `- Postgres: ${r.postgres}.`,
    `- Commit: \`${r.commit}\`.`,
    '',
  ].join('\n');
}
