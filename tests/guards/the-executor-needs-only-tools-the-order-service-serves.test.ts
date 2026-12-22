// The Executor needs only tools ibkr-orders serves (§3.5, G10). The Executor's start gate
// (`services/executor/src/order-service.ts`) refuses an order service that does not list
// every tool of `EXECUTOR_ORDER_TOOLS`; ibkr-orders' default-deny table
// (`ORDER_TOOLS` in py/broker_ibkr/src/granivan_broker_ibkr/orders.py) lists what it serves.
// A needed tool missing from that table means the Executor never opens its session at IBKR:
// no exit goes and the Reconciler never runs, so no break is ever seen. The fake broker
// serves every tool, so only this guard catches the drift before a paper start does. A
// tool IBKR cannot serve (today `get_activities`, which IBKR's API has no feed for) is an
// optional tool (`EXECUTOR_OPTIONAL_TOOLS`), never a needed one.
//
// The needed list is the Executor's own constant, imported. The served list is read from
// the Python source, git-listed, bounded by the table's own braces; every line inside must
// be one `"tool": "read" | "write",` entry, so a table this reader cannot read fails rather
// than passing empty.
import { EXECUTOR_OPTIONAL_TOOLS, EXECUTOR_ORDER_TOOLS } from '../../services/executor/src/order-service.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

export const ORDER_SERVICE_TABLE_FILE = 'py/broker_ibkr/src/granivan_broker_ibkr/orders.py';

const TABLE_START = /^ORDER_TOOLS\b[^=\n]*=\s*\{\s*$/m;
const ENTRY = /^\s*"([a-z_]+)"\s*:\s*"(read|write)"\s*,?\s*$/;

/** Blanks a Python `#` comment that is not inside a string on one line. */
function pythonCodeOfLine(line: string): string {
  let quote: string | undefined;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote !== undefined) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = undefined;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '#') return line.slice(0, i);
  }
  return line;
}

/** The tools of ibkr-orders' table, or the problems that stop the read. */
export function servedTools(pySource: string): { tools: string[]; problems: string[] } {
  const start = TABLE_START.exec(pySource);
  if (start === null) return { tools: [], problems: ['ORDER_TOOLS: no table found'] };
  const lines = pySource.slice(start.index + start[0].length).split('\n');
  const tools: string[] = [];
  const problems: string[] = [];
  for (const raw of lines) {
    const line = pythonCodeOfLine(raw);
    if (/^\s*\}\s*$/.test(line)) {
      if (tools.length === 0 && problems.length === 0) problems.push('ORDER_TOOLS: the table is empty');
      return { tools, problems };
    }
    if (line.trim() === '') continue;
    const m = ENTRY.exec(line);
    if (m === null) problems.push(`ORDER_TOOLS: cannot read the entry ${JSON.stringify(raw.trim())}`);
    else tools.push(m[1] as string);
  }
  return { tools: [], problems: ['ORDER_TOOLS: the table has no closing brace'] };
}

/** Every needed tool the service does not serve, and every tool that is both needed and optional. */
export function neededToolProblems(needed: readonly string[], optional: readonly string[], served: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of needed) if (!served.includes(t)) out.push(`${t}: the Executor needs it and ibkr-orders does not serve it`);
  for (const t of optional) if (needed.includes(t)) out.push(`${t}: listed both as needed and as optional`);
  return out;
}

test('the repository: every tool the Executor needs is in ibkr-orders\' table', () => {
  expect(repoFiles()).toContain(ORDER_SERVICE_TABLE_FILE);
  const { tools, problems } = servedTools(readRepoFile(ORDER_SERVICE_TABLE_FILE));
  expect(problems).toEqual([]);
  expect(tools).toEqual(expect.arrayContaining(['place_order', 'cancel_order', 'replace_order', 'get_order']));
  expect(EXECUTOR_ORDER_TOOLS.length).toBeGreaterThan(5);
  expect(neededToolProblems(EXECUTOR_ORDER_TOOLS, EXECUTOR_OPTIONAL_TOOLS, tools)).toEqual([]);
});

describe('planted failures', () => {
  const table = (...entries: string[]) => ['x = 1', 'ORDER_TOOLS: Final[Mapping[str, ToolKind]] = {', ...entries, '}', ''].join('\n');

  test('a needed tool the service does not serve is reported', () => {
    const { tools } = servedTools(table('    "place_order": "write",', '    "get_order": "read",'));
    expect(neededToolProblems(['place_order', 'get_order', 'get_activities'], [], tools)).toEqual([
      'get_activities: the Executor needs it and ibkr-orders does not serve it',
    ]);
  });

  test('the real needed list against a table without get_account is reported', () => {
    const { tools, problems } = servedTools(readRepoFile(ORDER_SERVICE_TABLE_FILE).replace(/^\s*"get_account": "read",\n/m, ''));
    expect(problems).toEqual([]);
    expect(neededToolProblems(EXECUTOR_ORDER_TOOLS, EXECUTOR_OPTIONAL_TOOLS, tools)).toEqual(['get_account: the Executor needs it and ibkr-orders does not serve it']);
  });

  test('a tool commented out of the table is not served', () => {
    const { tools, problems } = servedTools(table('    "place_order": "write",', '    # "get_order": "read",'));
    expect(problems).toEqual([]);
    expect(tools).toEqual(['place_order']);
  });

  test('an optional tool may be absent, but a tool may not be both needed and optional', () => {
    const { tools } = servedTools(table('    "place_order": "write",'));
    expect(neededToolProblems(['place_order'], ['get_activities'], tools)).toEqual([]);
    expect(neededToolProblems(['place_order', 'get_activities'], ['get_activities'], [...tools, 'get_activities'])).toEqual([
      'get_activities: listed both as needed and as optional',
    ]);
  });

  test('a table this reader cannot read fails instead of passing empty', () => {
    expect(servedTools('NOT_THE_TABLE = {}\n').problems).toEqual(['ORDER_TOOLS: no table found']);
    expect(servedTools(table()).problems).toEqual(['ORDER_TOOLS: the table is empty']);
    expect(servedTools(table('    **READ_TOOLS,')).problems).toEqual(['ORDER_TOOLS: cannot read the entry "**READ_TOOLS,"']);
    expect(servedTools('ORDER_TOOLS: Final = {\n    "place_order": "write",\n').problems).toEqual(['ORDER_TOOLS: the table has no closing brace']);
  });
});
