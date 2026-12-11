// Reading a pytest run's verdict the way tests/helpers/jest-summary.ts reads Jest's
// (Step 0H-review): parse the final summary line, refuse to guess when it is missing, and
// treat "ran nothing" as its own answer rather than as a pass.
//
// pytest ends every run with one line of counts and a duration, bare under -q and between
// rules of `=` otherwise:
//
//     1 failed, 29 passed, 2 skipped in 0.87s
//     ===== 1 error in 0.12s =====
//     no tests ran in 0.01s
//
// A module that fails to import is an `error`, not a `failed` test, and a run whose -k or
// node id selected nothing reports only `deselected` with exit status 5. Both are read as
// "not green"; the second is also "ran nothing". The exit status is read beside the line:
// 0 all passed, 1 some failed, 2 interrupted, 3 internal error, 4 usage error, 5 nothing
// collected. A run whose status and counts disagree is refused.

export interface PytestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly errors: number;
  readonly skipped: number;
  readonly exitStatus: number;
}

const SUMMARY_LINE = /^=*\s*((?:\d+ \w+(?:, )?)+|no tests ran)(?:, (?:\d+ \w+(?:, )?)+)? in [\d.]+s(?: \([^)]*\))?\s*=*$/;

/** The last line that has pytest's summary shape. */
function summaryLine(output: string): string {
  const lines = output.split('\n').map((l) => l.trim());
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i] ?? '';
    if (SUMMARY_LINE.test(l)) return l;
  }
  throw new Error(
    'no pytest summary line in the output: the run may have crashed before summarising. ' +
      'Refusing to report a verdict rather than assuming a clean one.',
  );
}

function count(line: string, word: string): number {
  const m = new RegExp(`(\\d+) ${word}\\b`).exec(line);
  return m ? Number(m[1]) : 0;
}

export function parsePytestSummary(output: string, exitStatus: number | null): PytestSummary {
  if (exitStatus === null) throw new Error('pytest was killed by a signal: no verdict');
  const line = summaryLine(output);
  const s: PytestSummary = {
    passed: count(line, 'passed'),
    failed: count(line, 'failed'),
    errors: count(line, 'errors?'),
    skipped: count(line, 'skipped'),
    exitStatus,
  };
  if (exitStatus === 0 && (s.failed > 0 || s.errors > 0)) {
    throw new Error(`pytest exited 0 but its summary reads "${line}"`);
  }
  if (exitStatus === 1 && s.failed === 0 && s.errors === 0) {
    throw new Error(`pytest exited 1 but its summary reads "${line}"`);
  }
  return s;
}

/** Did this run execute any test? Exit status 5 is pytest's own "nothing collected". */
export function pytestRanSomething(s: PytestSummary): boolean {
  return s.exitStatus !== 5 && s.passed + s.failed > 0;
}

/** Green: something ran, nothing failed, nothing errored, and pytest exited 0. */
export function pytestIsGreen(s: PytestSummary): boolean {
  return pytestRanSomething(s) && s.exitStatus === 0 && s.failed === 0 && s.errors === 0;
}
