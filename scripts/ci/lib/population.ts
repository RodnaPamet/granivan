// Suite population pin: a test job runs exactly the test files git knows about,
// and never zero. A job that silently runs nothing fails.
export type Runner = 'jest' | 'pytest';

export function isTestFile(runner: Runner, file: string): boolean {
  if (runner === 'jest') return file.endsWith('.test.ts');
  return /(^|\/)test_[^/]*\.py$/.test(file) && (file.startsWith('py/') || file.startsWith('tests/py/'));
}

export function populationProblems(runner: Runner, expected: readonly string[], ran: readonly string[]): string[] {
  const problems: string[] = [];
  if (expected.length === 0) problems.push(`${runner}: git lists no test files; the expected population is empty`);
  if (ran.length === 0) problems.push(`${runner}: the job ran zero test files`);
  const ranSet = new Set(ran);
  const expectedSet = new Set(expected);
  for (const file of expected) if (!ranSet.has(file)) problems.push(`${runner}: ${file} exists but did not run`);
  for (const file of ran) if (!expectedSet.has(file)) problems.push(`${runner}: ${file} ran but git does not list it as a test file`);
  return problems;
}

/** Reads the files a runner reports, as paths relative to the repository root. */
export function ranFiles(runner: Runner, report: unknown, root: string): string[] {
  if (runner === 'pytest') return Array.isArray(report) ? report.map(String) : [];
  const results = (report as { testResults?: { name?: unknown }[] } | null)?.testResults ?? [];
  const prefix = root.endsWith('/') ? root : `${root}/`;
  return results
    .map((r) => String(r.name ?? ''))
    .map((name) => (name.startsWith(prefix) ? name.slice(prefix.length) : name));
}
