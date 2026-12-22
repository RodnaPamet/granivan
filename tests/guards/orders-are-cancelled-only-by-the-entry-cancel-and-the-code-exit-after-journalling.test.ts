// G8, G6, G38 and §6.4.5 (Steps 1g and 1g2): the Executor cancels an order in two places and no
// other. cancel-entries.ts cancels a working ENTRY when the account enters REDUCING or HALTED
// (cancelWorkingEntries); code-exit.ts cancels the resting profit-take before a code exit, or
// its own order for the ladder's next rung (cancelOnce). In both, the journal row moves to
// CANCEL_ATTEMPTED before cancel_order is called, inside the same function: the state then
// moves only on the broker's record (G8), and the code exit sends its order only after that
// record confirms the cancel (code-exit.db.test.ts proves the behaviour). A cancel added
// anywhere else, or a call that does not journal first, turns this guard red.
//
// The population is every production source under services/executor/src, read from git.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { codeOf, functionBodyOf } from '../helpers/source-blocks.ts';

/** The one function of each file that may call cancel_order. */
const CANCELLERS: Readonly<Record<string, string>> = {
  'services/executor/src/cancel-entries.ts': 'cancelWorkingEntries',
  'services/executor/src/code-exit.ts': 'cancelOnce',
};

const CANCEL_CALL = /\.call\(\s*['"`]cancel_order['"`]/g;
const JOURNAL_FIRST = /settle\([^;]*['"`]CANCEL_ATTEMPTED['"`]/;

function problemsOf(rel: string, text: string): string[] {
  const code = codeOf(text);
  const calls = [...code.matchAll(CANCEL_CALL)].length;
  if (calls === 0) return [];
  const owner = CANCELLERS[rel];
  if (owner === undefined) return [`${rel} calls cancel_order`];
  let body: string;
  try {
    body = codeOf(functionBodyOf(text, owner));
  } catch {
    return [`${rel} calls cancel_order outside ${owner}`];
  }
  const out: string[] = [];
  const inBody = [...body.matchAll(CANCEL_CALL)];
  if (inBody.length !== calls) out.push(`${rel} calls cancel_order outside ${owner}`);
  if (inBody.length !== 1) out.push(`${rel}: ${owner} calls cancel_order ${String(inBody.length)} times`);
  const first = inBody[0]?.index ?? -1;
  const journal = JOURNAL_FIRST.exec(body);
  if (journal === null || journal.index > first) out.push(`${rel}: ${owner} calls cancel_order before CANCEL_ATTEMPTED commits`);
  return out;
}

const sources = repoFiles().filter((f) => f.startsWith('services/executor/src/') && f.endsWith('.ts') && !f.endsWith('.test.ts'));

test('the real Executor sources: cancel_order only in the two cancellers, each after CANCEL_ATTEMPTED', () => {
  expect(sources).toEqual(expect.arrayContaining(Object.keys(CANCELLERS)));
  expect(sources.flatMap((f) => problemsOf(f, readRepoFile(f)))).toEqual([]);
  for (const f of Object.keys(CANCELLERS)) expect(codeOf(readRepoFile(f))).toMatch(CANCEL_CALL);
});

describe('each planted path turns it red', () => {
  test('a cancel in another module', () => {
    const rel = 'services/executor/src/exit.ts';
    expect(problemsOf(rel, `${readRepoFile(rel)}\nasync function x(s: any) { await s.call('cancel_order', { client_order_id: 'a' }); }\n`)).toEqual([`${rel} calls cancel_order`]);
  });

  test('a cancel in the code exit outside cancelOnce', () => {
    const rel = 'services/executor/src/code-exit.ts';
    expect(problemsOf(rel, `${readRepoFile(rel)}\nasync function y(s: any) { await s.call("cancel_order", { client_order_id: 'a' }); }\n`).join('\n')).toMatch(/outside cancelOnce/);
  });

  test('the journal moved after the call', () => {
    const rel = 'services/executor/src/code-exit.ts';
    const real = readRepoFile(rel);
    const settleLine = real.split('\n').find((l) => /settle\(.*'CANCEL_ATTEMPTED'/.test(l));
    const callLine = real.split('\n').find((l) => /\.call\('cancel_order'/.test(l));
    if (settleLine === undefined || callLine === undefined) throw new Error('the code exit changed shape');
    const swapped = real.replace(settleLine, '__SETTLE__').replace(callLine, settleLine).replace('__SETTLE__', callLine);
    expect(problemsOf(rel, swapped).join('\n')).toMatch(/before CANCEL_ATTEMPTED commits/);
  });

  test('the journal step removed from the entry cancel', () => {
    const rel = 'services/executor/src/cancel-entries.ts';
    const real = readRepoFile(rel);
    const without = real.split('\n').filter((l) => !/settle\(.*'CANCEL_ATTEMPTED'/.test(l)).join('\n');
    expect(without).not.toBe(real);
    expect(problemsOf(rel, without).join('\n')).toMatch(/before CANCEL_ATTEMPTED commits/);
  });

  test('a second cancel in one canceller', () => {
    const rel = 'services/executor/src/cancel-entries.ts';
    const real = readRepoFile(rel);
    const twice = real.replace("const answer = await s.call('cancel_order', { client_order_id: r.clientOrderId });", "const answer = await s.call('cancel_order', { client_order_id: r.clientOrderId });\n    await s.call('cancel_order', { client_order_id: r.clientOrderId });");
    expect(twice).not.toBe(real);
    expect(problemsOf(rel, twice).join('\n')).toMatch(/calls cancel_order 2 times/);
  });

  test('a comment that names the tool is not a call', () => {
    expect(problemsOf('services/executor/src/run.ts', "// s.call('cancel_order', ...) is the cancellers'\nconst x = 1;")).toEqual([]);
  });
});
