// G50: pull-request CI wall time, p50 and p90 by the nearest-rank method.
export interface RunTiming {
  id: number;
  startedAt: string;
  updatedAt: string;
}

export function percentile(sortedSeconds: readonly number[], p: number): number | null {
  if (sortedSeconds.length === 0) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * sortedSeconds.length));
  return sortedSeconds[Math.min(rank, sortedSeconds.length) - 1] ?? null;
}

export function wallSeconds(run: RunTiming): number {
  return Math.round((Date.parse(run.updatedAt) - Date.parse(run.startedAt)) / 1000);
}

export const BUDGET_SECONDS = 15 * 60;

export function summarise(runs: readonly RunTiming[], days: number): string {
  const seconds = runs.map(wallSeconds).sort((a, b) => a - b);
  const p50 = percentile(seconds, 50);
  const p90 = percentile(seconds, 90);
  const fmt = (s: number | null): string => (s === null ? 'no runs' : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`);
  const verdict =
    p90 === null ? 'NOT MEASURED: no completed pull-request run in the window' : p90 <= BUDGET_SECONDS ? 'within the 15-minute budget' : 'OVER the 15-minute budget';
  return [
    `## Pull-request CI wall time, last ${days} days`,
    '',
    '| Runs | p50 | p90 | G50 |',
    '| --- | --- | --- | --- |',
    `| ${seconds.length} | ${fmt(p50)} | ${fmt(p90)} | ${verdict} |`,
    '',
  ].join('\n');
}
