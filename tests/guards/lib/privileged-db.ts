// Tests connect as the role under test, never as the superuser or a migrator, except
// through withSuperuserForTamperTest under a tamper directory (Step 0c, item 8). Read
// over the TypeScript AST of every git-listed test file and every file under
// tests/helpers/, tests/setup/ and tests/fixtures/. A review aid that catches the ways
// this happens by mistake; not a sandbox: a test that builds a path at run time, or
// loads code with eval, escapes it (packages/db/CLAUDE.md).
import { dirname, join, normalize } from 'node:path';
import ts from 'typescript';
import { TAMPER_PATH_RE } from '../../helpers/db/tamper-path.ts';

const TAMPER_HELPER = 'tests/helpers/db/tamper.ts';
const PRIVILEGED_HELPER = 'tests/helpers/db/privileged.ts';
const HELPERS_DB = 'tests/helpers/db/';

/** Files that may import the privileged record reader. */
export const PRIVILEGED_IMPORTERS: readonly string[] = [
  'tests/setup/db-global-setup.ts',
  'tests/setup/db-global-teardown.ts',
  TAMPER_HELPER,
];

/** Names that point at a privileged credential. */
export const PRIVILEGED_NAMES: readonly RegExp[] = [
  /GRANIVAN_TEST_PG_SUPERUSER_FILE/,
  /GRANIVAN_TEST_PG_SECRETS_DIR/,
  /GRANIVAN_TEST_PRIVILEGED_FILE/,
  /\bmigrator_(paper|live)\b/,
  /db-migrator-/,
];
/**
 * Where those names may appear: the setup, the privileged helpers, tamper tests, the
 * guards, and packages/db, which defines the names and unit-tests their refusal.
 */
const mayNamePrivileged = (file: string): boolean =>
  file.startsWith('packages/db/src/') ||
  file === 'tests/setup/db-global-setup.ts' ||
  file === PRIVILEGED_HELPER ||
  file === TAMPER_HELPER ||
  TAMPER_PATH_RE.test(file) ||
  file.startsWith('tests/guards/');

const CLIENTS = new Set(['psql', 'pg_dump', 'pg_restore', 'createdb', 'dropdb', 'pg_ctl']);
const SPAWNS = new Set(['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']);

export function inScope(file: string): boolean {
  return (
    file.endsWith('.test.ts') ||
    ((file.startsWith('tests/helpers/') || file.startsWith('tests/setup/') || file.startsWith('tests/fixtures/')) && /\.[cm]?ts$/.test(file))
  );
}

function resolveSpecifier(file: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  return normalize(join(dirname(file), spec)).split('\\').join('/').replace(/\.ts$/, '') + '.ts';
}

export function privilegedDbProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  const at = (node: ts.Node, sf: ts.SourceFile, why: string) =>
    problems.push(`${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}: ${why}`);
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const isTest = file.endsWith('.test.ts');
  const inTamperDir = TAMPER_PATH_RE.test(file);

  const checkImport = (node: ts.Node, spec: string) => {
    const target = resolveSpecifier(file, spec);
    if (target === TAMPER_HELPER && !inTamperDir) at(node, sf, `imports ${TAMPER_HELPER} outside a tamper directory`);
    if (target === PRIVILEGED_HELPER && !PRIVILEGED_IMPORTERS.includes(file)) at(node, sf, `imports ${PRIVILEGED_HELPER}`);
  };

  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      checkImport(node, node.moduleSpecifier.text);
    }
    if (ts.isCallExpression(node) && node.arguments[0] !== undefined && ts.isStringLiteralLike(node.arguments[0])) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) {
        checkImport(node, node.arguments[0].text);
      }
    }
    if ((ts.isStringLiteralLike(node) || ts.isIdentifier(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) && !mayNamePrivileged(file)) {
      const t = node.text;
      for (const re of PRIVILEGED_NAMES) if (re.test(t)) at(node, sf, `names ${re.source}`);
      if (t.includes('privileged.json')) at(node, sf, 'names privileged.json');
    }
    if (ts.isNewExpression(node) && !file.startsWith(HELPERS_DB)) {
      const callee = node.expression.getText(sf);
      if (/(^|\.)(Client|Pool)$/.test(callee)) at(node, sf, `opens a database connection (new ${callee}) outside ${HELPERS_DB}`);
    }
    if (isTest && ts.isElementAccessExpression(node) && /^process\.env$/.test(node.expression.getText(sf)) && !ts.isStringLiteralLike(node.argumentExpression)) {
      at(node, sf, 'reads process.env with a computed key');
    }
    if (ts.isCallExpression(node) && !file.startsWith(HELPERS_DB)) {
      const name = ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : '';
      const first = node.arguments[0];
      if (SPAWNS.has(name) && first !== undefined && ts.isStringLiteralLike(first) && CLIENTS.has(first.text.split(/\s+/)[0] ?? '')) {
        at(node, sf, `runs ${first.text.split(/\s+/)[0]} outside ${HELPERS_DB}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  if (file === TAMPER_HELPER) {
    for (const st of sf.statements) {
      const exported = ts.canHaveModifiers(st) && (ts.getModifiers(st) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
      if (ts.isExportDeclaration(st) || ts.isExportAssignment(st)) at(st, sf, 'tamper.ts re-exports; its one export is withSuperuserForTamperTest');
      if (!exported || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) continue;
      const name = ts.isFunctionDeclaration(st) ? st.name?.text : ts.isVariableStatement(st) ? st.declarationList.declarations.map((d) => d.name.getText(sf)).join(',') : '?';
      if (name !== 'withSuperuserForTamperTest') at(st, sf, `tamper.ts exports ${name}; its one export is withSuperuserForTamperTest`);
    }
  }
  return problems;
}
