// When a watched job class is stale (Step 0f, spec 2.4; Q16 "from the last due occurrence").
// Pure. A class is stale when an occurrence came due after its last finished run (or after
// the watch started) and more than the limit has passed since that occurrence. A market-hours
// cron is not stale overnight: the first occurrence after the evening's last run is the next
// morning's.
export type Preview = (cron: string, from: Date, count: number) => Date[];

export function isStale(cron: string, since: Date, dbNow: Date, limitS: number, preview: Preview): boolean {
  const firstDue = preview(cron, since, 1)[0];
  if (firstDue === undefined || firstDue.getTime() <= since.getTime()) return false;
  return dbNow.getTime() - firstDue.getTime() > limitS * 1000;
}

/** The shortest gap between consecutive occurrences over the given previews, in seconds. */
export function cadenceSeconds(occurrences: readonly Date[]): number {
  let min = Number.POSITIVE_INFINITY;
  for (let i = 1; i < occurrences.length; i++) {
    const gap = ((occurrences[i] as Date).getTime() - (occurrences[i - 1] as Date).getTime()) / 1000;
    if (gap < min) min = gap;
  }
  return min;
}
