// G49 reaches child processes only through tests/py/guarded_main.py (Step 0d2, spec 2.5.2): a
// Python child a test starts any other way runs without the network guard. So every test
// file that starts a Python interpreter is tests/helpers/python-child.ts, or is listed in
// DIRECT_PYTHON_SPAWNS with its reason.
//
// The population is every git-listed *.test.ts and every file under tests/helpers/. In each,
// every call of spawn, spawnSync, execFile, execFileSync, exec, execSync and fork imported
// from node:child_process is read with the TypeScript parser, and its command is resolved,
// not matched as text: a string literal; a template literal with no expression; a const in
// the same file, followed to its initializer; a path.join/resolve call, by its last literal
// argument. A command whose last path segment is uv, python, python3 or python3.<n> is a
// Python spawn. For exec/execSync and for shell: true the first word is resolved the same
// way. A command the resolver cannot reduce is unanalysable and fails, except
// process.execPath (Node itself).
import path from 'node:path';
import ts from 'typescript';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const HELPER = 'tests/helpers/python-child.ts';

/** Files that start Python directly, each with why the network guard is not needed or is already on. */
export const DIRECT_PYTHON_SPAWNS: Readonly<Record<string, string>> = {
  'tests/guards/quarantine-runners.test.ts':
    'runs .venv/bin/python -m pytest, which loads the root conftest.py, and that installs the network guard before any test module; it also needs GRANIVAN_QUARANTINE_FILE, which the helper drops',
  'tests/guards/secret-patterns-compile-in-both-engines.test.ts':
    'runs python -I -c with a fixed program that only compiles regular expressions read from stdin; it imports re and json and opens no socket',
  'packages/core/scripts/secret-patterns.test.ts':
    'runs python -I -c with a fixed program that compares the generated rule tables; it imports the tables and json and opens no socket',
};

const SPAWNERS = new Set(['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork']);
const PYTHON_NAME = /^(uv|python|python3|python3\.\d+)$/;

export interface SpawnFinding {
  readonly kind: 'python' | 'unanalysable';
  readonly line: number;
  readonly text: string;
}

function childProcessNames(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    if (st.moduleSpecifier.text !== 'node:child_process' && st.moduleSpecifier.text !== 'child_process') continue;
    const b = st.importClause?.namedBindings;
    if (b !== undefined && ts.isNamedImports(b)) {
      for (const el of b.elements) if (SPAWNERS.has((el.propertyName ?? el.name).text)) names.add(el.name.text);
    }
  }
  return names;
}

function constInitializers(sf: ts.SourceFile): Map<string, ts.Expression> {
  const out = new Map<string, ts.Expression>();
  const visit = (n: ts.Node): void => {
    if (ts.isVariableDeclarationList(n) && (n.flags & ts.NodeFlags.Const) !== 0) {
      for (const d of n.declarations) if (ts.isIdentifier(d.name) && d.initializer !== undefined) out.set(d.name.text, d.initializer);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** The command as text, or null when it cannot be reduced; 'node' for process.execPath. */
function resolveCommand(e: ts.Expression, consts: Map<string, ts.Expression>, depth = 0): string | null {
  if (depth > 8) return null;
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
  if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) return resolveCommand(e.expression, consts, depth + 1);
  if (ts.isPropertyAccessExpression(e) && e.getText() === 'process.execPath') return 'node';
  if (ts.isIdentifier(e)) {
    const init = consts.get(e.text);
    return init === undefined ? null : resolveCommand(init, consts, depth + 1);
  }
  if (ts.isCallExpression(e)) {
    const callee = e.expression.getText();
    if (/^(path\.)?(join|resolve)$/.test(callee)) {
      const lits = e.arguments.filter((a) => ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a));
      const last = lits[lits.length - 1];
      return last === undefined ? null : (last as ts.StringLiteral).text;
    }
  }
  return null;
}

function usesShell(call: ts.CallExpression): boolean {
  return call.arguments.some(
    (a) => ts.isObjectLiteralExpression(a) && a.properties.some((p) => ts.isPropertyAssignment(p) && p.name.getText() === 'shell' && p.initializer.kind === ts.SyntaxKind.TrueKeyword),
  );
}

export function pythonSpawns(file: string, text: string): SpawnFinding[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const names = childProcessNames(sf);
  if (names.size === 0) return [];
  const consts = constInitializers(sf);
  const out: SpawnFinding[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && names.has(n.expression.text) && n.arguments[0] !== undefined) {
      const line = sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
      let command = resolveCommand(n.arguments[0], consts);
      const fn = n.expression.text;
      if (command !== null && (fn === 'exec' || fn === 'execSync' || usesShell(n))) command = command.trim().split(/\s+/)[0] ?? '';
      if (command === null) out.push({ kind: 'unanalysable', line, text: n.arguments[0].getText() });
      else if (command !== 'node' && PYTHON_NAME.test(path.posix.basename(command))) out.push({ kind: 'python', line, text: command });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const population = repoFiles().filter((f) => /\.test\.ts$/.test(f) || (f.startsWith('tests/helpers/') && f.endsWith('.ts')));

function problems(files: readonly string[], read: (f: string) => string): string[] {
  const out: string[] = [];
  for (const f of files) {
    if (f === HELPER) continue;
    const found = pythonSpawns(f, read(f));
    for (const s of found) {
      if (s.kind === 'unanalysable') out.push(`${f}:${String(s.line)}: a child_process command the guard cannot resolve (${s.text})`);
      else if (!Object.hasOwn(DIRECT_PYTHON_SPAWNS, f)) out.push(`${f}:${String(s.line)}: starts ${s.text} without ${HELPER}`);
    }
  }
  return out;
}

test('the population holds the helper and the listed direct spawns', () => {
  expect(population).toContain('tests/guards/quarantine-runners.test.ts');
  expect(pythonSpawns(HELPER, readRepoFile(HELPER)).map((s) => s.text)).toEqual(['uv']);
});

test('every test file that starts Python goes through the helper or is listed with a reason', () => {
  expect(problems(population, readRepoFile)).toEqual([]);
});

test('every listed file still starts Python (no stale entry)', () => {
  for (const f of Object.keys(DIRECT_PYTHON_SPAWNS)) {
    expect([f, pythonSpawns(f, readRepoFile(f)).some((s) => s.kind === 'python')]).toEqual([f, true]);
  }
});

describe('planted', () => {
  const head = "import { spawn, spawnSync, execFileSync, exec } from 'node:child_process';\nimport path from 'node:path';\n";
  const plant = (body: string) => problems(['packages/ledger/tests/x.test.ts'], () => `${head}${body}\n`);
  test.each([
    ["spawn('uv', ['run', 'python'])", /starts uv/],
    ["execFileSync('python3', ['-c', 'pass'])", /starts python3/],
    ["const py = path.resolve('/repo', '.venv/bin/python'); spawnSync(py, ['-m', 'pytest'])", /starts \.venv\/bin\/python/],
    ["exec('python3.12 -c pass')", /starts python3\.12/],
    ["function f(someParam: string) { spawnSync(someParam, []); }", /cannot resolve/],
  ])('%s is flagged', (body, message) => {
    const found = plant(body);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(message);
  });
  test.each(["spawnSync(process.execPath, ['x.ts'])", "spawnSync('git', ['status'])", "import { spawnPythonChild } from '../../../tests/helpers/python-child.ts'; spawnPythonChild({ module: 'm', args: [] })"])(
    '%s passes',
    (body) => {
      expect(plant(body)).toEqual([]);
    },
  );
});
