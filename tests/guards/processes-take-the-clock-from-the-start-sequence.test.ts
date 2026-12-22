// G3, Step 1a2: every service of the dev stack reads time from the clock its start gives
// it, so the replay clock reaches every one. Under apps/, services/, packages/runtime and
// packages/ledger, no source file but the start sequence's processClock (packages/runtime/
// src/start.ts) names `systemClock`; the ledger's sealer child names it for monotonic
// pacing only (it stores no process time: every stored instant is the database's). The
// Python services of the stack (py/broker_fake, py/devstack) name SYSTEM_CLOCK only in the
// replay clock service, which is the clock. The behaviour is tested beside each part:
// processClock and REPLAY_CLOCK_UNREACHABLE in packages/runtime/src, the fake broker on the
// replay clock in py/broker_fake/tests, and the dev stack's smoke test.
import ts from 'typescript';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

export const ALLOWED: Readonly<Record<string, string>> = {
  'packages/runtime/src/start.ts': 'processClock chooses the replay clock in dev, the system clock otherwise',
  'packages/ledger/src/sealer/child-run.ts': 'monotonic pacing only; stored times are the database clock',
  'py/devstack/src/granivan_devstack/replay_clock_service.py': 'the replay clock service is the clock',
  'apps/console/src/granivan.ts': "the host-console CLI is run by the owner on the host, never by a process of the stack; a signed owner command carries the host's time (Step 1g)",
};

const TS_ROOTS = /^(apps|services)\/[^/]+\/src\/|^packages\/(runtime|ledger)\/src\//;
const PY_ROOTS = /^py\/(broker_fake|devstack)\/src\//;
const isTest = (f: string) => /\.test\.ts$|\.type-test\.ts$|\/tests?\//.test(f);

/** Whether a TypeScript source names the identifier `systemClock` (comments and strings do not count). */
export function namesSystemClock(file: string, text: string): boolean {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (ts.isIdentifier(n) && n.text === 'systemClock') found = true;
    else ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

/** Whether a Python source names SYSTEM_CLOCK outside a comment. */
export function namesPythonSystemClock(text: string): boolean {
  return text.split('\n').some((line) => /\bSYSTEM_CLOCK\b/.test(line.replace(/#.*$/, '')));
}

export function clockProblems(files: readonly { path: string; text: string }[]): string[] {
  const out: string[] = [];
  for (const f of files) {
    if (Object.hasOwn(ALLOWED, f.path)) continue;
    if (f.path.endsWith('.ts') && namesSystemClock(f.path, f.text)) out.push(`${f.path} names systemClock; take the clock from the start sequence`);
    if (f.path.endsWith('.py') && namesPythonSystemClock(f.text)) out.push(`${f.path} names SYSTEM_CLOCK; take an injected clock`);
  }
  return out;
}

const population = () =>
  repoFiles()
    .filter((f) => ((TS_ROOTS.test(f) && f.endsWith('.ts')) || (PY_ROOTS.test(f) && f.endsWith('.py'))) && !isTest(f))
    .map((f) => ({ path: f, text: readRepoFile(f) }));

test('the population is the services of the dev stack, and not empty', () => {
  const paths = population().map((f) => f.path);
  for (const p of ['apps/worker/src/main.ts', 'services/executor/src/main.ts', 'apps/desk/src/main.ts', 'py/broker_fake/src/granivan_broker_fake/__main__.py']) expect(paths).toContain(p);
  for (const p of Object.keys(ALLOWED)) expect(paths).toContain(p);
});

test('no service of the dev stack takes the system clock outside the start sequence', () => {
  expect(clockProblems(population())).toEqual([]);
});

test('a planted systemClock in a worker module, or SYSTEM_CLOCK in the fake broker, is reported', () => {
  const planted = [
    { path: 'apps/worker/src/queue/x.ts', text: "import { systemClock } from '@granivan/core';\nexport const c = systemClock;\n" },
    { path: 'py/broker_fake/src/granivan_broker_fake/x.py', text: 'from granivan_core.clock import SYSTEM_CLOCK\n' },
    { path: 'apps/worker/src/queue/y.ts', text: '// systemClock is named in a comment only\nexport const s = "systemClock";\n' },
    { path: 'py/devstack/src/granivan_devstack/y.py', text: '# SYSTEM_CLOCK in a comment only\n' },
  ];
  expect(clockProblems(planted)).toEqual([
    'apps/worker/src/queue/x.ts names systemClock; take the clock from the start sequence',
    'py/broker_fake/src/granivan_broker_fake/x.py names SYSTEM_CLOCK; take an injected clock',
  ]);
});
