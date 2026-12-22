// G10, G8 and §5.5 (Step 1e2): the Reconciler holds triggers and never lifts one; it never
// cancels, replaces or places an order of its own (a missing profit-take goes through the
// Executor's exit path, exitOne, and its checks); and no code path adopts a position until the
// signed ADOPT_POSITION exists. A lift, an unfreeze and an adoption are owner-signed commands
// (G39, Step 1g), so:
//
// - no production source under services/executor/src writes `cleared_at` or calls a
//   TradingTriggerRepository method other than hold and held, except the one module that
//   applies the owner's verified lift and unfreeze (owner-control.ts, Step 1g), which may call
//   clearCode and clearStructure and nothing else beside hold and held;
// - the Reconciler's own modules (reconciler.ts, contract-net.ts) name no write tool;
// - the one adoptPosition throws ADOPT_POSITION_UNAVAILABLE (its behaviour is proven in
//   services/executor/tests/reconcile.db.test.ts; here no other module defines or calls one).
//
// The behaviour is proven on real Postgres and the fake broker in reconcile.db.test.ts (the
// triggers stay held after an explanation; an untracked order is never cancelled). This guard
// keeps a later change from adding the path the tests cannot see.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const RECONCILER_MODULES = ['services/executor/src/reconciler.ts', 'services/executor/src/contract-net.ts'];
/** The one module that applies a verified owner lift or unfreeze, and the two clears it may call. */
const OWNER_CONTROL = 'services/executor/src/owner-control.ts';
const OWNER_CLEARS = ['clearCode', 'clearStructure'];
const WRITE_TOOLS = ['place_order', 'cancel_order', 'replace_order'];

/** The problems of one production source of the Executor. */
function problemsOf(rel: string, text: string): string[] {
  const out: string[] = [];
  const code = text.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  if (/\bcleared_at\b/.test(code)) out.push(`${rel} writes cleared_at: a trigger is lifted only by a signed command`);
  for (const m of code.matchAll(/TradingTriggerRepository\.(\w+)/g)) {
    if (m[1] === 'hold' || m[1] === 'held' || (rel === OWNER_CONTROL && OWNER_CLEARS.includes(m[1] ?? ''))) continue;
    out.push(`${rel} calls TradingTriggerRepository.${m[1] ?? ''}`);
  }
  if (RECONCILER_MODULES.includes(rel)) {
    for (const t of WRITE_TOOLS) if (new RegExp(`['"\`]${t}['"\`]`).test(code)) out.push(`${rel} names the write tool ${t}`);
  }
  const adopts = [...code.matchAll(/\bfunction\s+adoptPosition\b|\badoptPosition\s*=/g)].length;
  if (adopts > 0 && rel !== 'services/executor/src/reconciler.ts') out.push(`${rel} defines an adoptPosition`);
  return out;
}

const sources = repoFiles().filter((f) => f.startsWith('services/executor/src/') && /\.ts$/.test(f) && !/\.test\.ts$/.test(f));

test('the real Executor sources: no lift, no write tool in the Reconciler, no adoption', () => {
  expect(sources).toEqual(expect.arrayContaining([...RECONCILER_MODULES, 'services/executor/src/run.ts']));
  expect(sources.flatMap((f) => problemsOf(f, readRepoFile(f)))).toEqual([]);
  // The one adoptPosition refuses.
  expect(readRepoFile('services/executor/src/reconciler.ts')).toMatch(/export function adoptPosition\(\): never \{\s*throw new GranivanError\('ADOPT_POSITION_UNAVAILABLE'/);
});

describe('each planted path turns it red', () => {
  const real = readRepoFile('services/executor/src/reconciler.ts');
  test.each<[string, string, string, RegExp]>([
    ['a cleared_at write', 'services/executor/src/run.ts', "await tx.$executeRaw`UPDATE trading_trigger SET cleared_at = now()`;", /writes cleared_at/],
    ['a trigger method other than hold and held', 'services/executor/src/exit.ts', 'await TradingTriggerRepository.lift(tx, accountId, code);', /TradingTriggerRepository\.lift/],
    ['a cancel in the Reconciler', 'services/executor/src/reconciler.ts', "await s.call('cancel_order', { client_order_id: o.client_order_id });", /names the write tool cancel_order/],
    ['a place in the Reconciler', 'services/executor/src/reconciler.ts', 'await s.call("place_order", { order });', /names the write tool place_order/],
    ['a second adoptPosition', 'services/executor/src/run.ts', 'export function adoptPosition() { return true; }', /defines an adoptPosition/],
    ['a clear outside the owner-control module', 'services/executor/src/reconciler.ts', 'await TradingTriggerRepository.clearCode(tx, accountId, code);', /TradingTriggerRepository\.clearCode/],
    ['another trigger method in the owner-control module', OWNER_CONTROL, 'await TradingTriggerRepository.clearAll(tx, accountId);', /TradingTriggerRepository\.clearAll/],
  ])('%s', (_name, rel, planted, want) => {
    const base = rel === 'services/executor/src/reconciler.ts' ? real : readRepoFile(rel);
    expect(problemsOf(rel, base)).toEqual([]);
    expect(problemsOf(rel, `${base}\n${planted}\n`).join('\n')).toMatch(want);
  });

  test('the owner-control module may clear by code and by structure', () => {
    expect(sources).toContain(OWNER_CONTROL);
    expect(readRepoFile(OWNER_CONTROL)).toMatch(/TradingTriggerRepository\.clearCode/);
  });

  test('a comment that names a write tool is not a call', () => {
    expect(problemsOf('services/executor/src/reconciler.ts', "// never calls 'cancel_order'\nconst x = 1;")).toEqual([]);
  });
});
