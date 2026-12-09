// A deferred check carries a date a guard parses, and the guard fails after it.
// The marker is built from parts so that this file does not match itself.
export const DEFERRAL_MARKER = ['DEFERRED', 'UNTIL'].join('-') + ':';
const FOUND = new RegExp(`${DEFERRAL_MARKER}\\s*(\\S*)`, 'g');
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function deferralProblems(file: string, text: string, today: string): string[] {
  const problems: string[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    for (const match of line.matchAll(FOUND)) {
      const date = match[1] ?? '';
      const where = `${file}:${index + 1}`;
      if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) problems.push(`${where}: deferral date "${date}" is not YYYY-MM-DD`);
      else if (date < today) problems.push(`${where}: the deferral ran out on ${date}`);
    }
  });
  return problems;
}
