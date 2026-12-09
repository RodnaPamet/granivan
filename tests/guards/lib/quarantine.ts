// G51: a flaky test is quarantined by name, with an issue link and at most 14 days.
// A money-path test is never quarantined; it is fixed first.
export const MAX_DAYS = 14;
const MONEY_PATH = [/^services\/executor\//, /^services\/validator\//, /^packages\/ledger\//, /^py\/broker_[^/]+\//];
const ISSUE = /^https:\/\/github\.com\/RodnaPamet\/granivan\/issues\/\d+$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const dayNumber = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const isDate = (v: unknown): v is string => typeof v === 'string' && DATE.test(v) && !Number.isNaN(dayNumber(v));

export function quarantineProblems(data: unknown, today: string): string[] {
  if (data === null || typeof data !== 'object' || !Array.isArray((data as { entries?: unknown }).entries)) {
    return ['tests/quarantine.json: must be an object with an "entries" array'];
  }
  const problems: string[] = [];
  const entries = (data as { entries: unknown[] }).entries;
  entries.forEach((raw, i) => {
    const e = (raw ?? {}) as Record<string, unknown>;
    const label = typeof e['name'] === 'string' ? e['name'] : `entry ${i}`;
    if (typeof e['name'] !== 'string' || !e['name'].includes('::')) {
      problems.push(`${label}: name must be "<path>::<test>"`);
    } else if (MONEY_PATH.some((re) => re.test(e['name'] as string))) {
      problems.push(`${label}: a money-path test is never quarantined (G51); fix it first`);
    }
    if (typeof e['issue'] !== 'string' || !ISSUE.test(e['issue'])) problems.push(`${label}: missing or invalid issue link`);
    if (!isDate(e['entered'])) problems.push(`${label}: entered must be a YYYY-MM-DD date`);
    if (!isDate(e['expires'])) problems.push(`${label}: expires must be a YYYY-MM-DD date`);
    if (isDate(e['entered']) && isDate(e['expires'])) {
      const span = dayNumber(e['expires']) - dayNumber(e['entered']);
      if (span < 0) problems.push(`${label}: expires before it was entered`);
      if (span > MAX_DAYS) problems.push(`${label}: expires ${span} days after entry; the limit is ${MAX_DAYS}`);
    }
    if (isDate(e['expires']) && dayNumber(e['expires']) < dayNumber(today)) problems.push(`${label}: expired on ${e['expires']}`);
  });
  return problems;
}
