// The detector for tests/guards/live-binding-enabled-single-definition.test.ts (G31,
// OD-90): only packages/core/src/live-binding.ts defines LIVE_BINDING_ENABLED, as the one
// statement `export const LIVE_BINDING_ENABLED: boolean = false;`. Anywhere else, a
// declaration, an assignment, an alias (which would hide later assignments) or a write
// through defineProperty, Reflect or globalThis is reported. Reads and plain imports pass.
import ts from 'typescript';

export const DEFINING_FILE = 'packages/core/src/live-binding.ts';
const NAME = 'LIVE_BINDING_ENABLED';

const isName = (n: ts.Node | undefined): boolean =>
  n !== undefined && ((ts.isIdentifier(n) && n.text === NAME) || (ts.isStringLiteralLike(n) && n.text === NAME));

/** The target of an assignment: the name, `x.NAME` or `x['NAME']`. */
function targetsName(n: ts.Node): boolean {
  if (ts.isParenthesizedExpression(n)) return targetsName(n.expression);
  if (isName(n)) return true;
  if (ts.isPropertyAccessExpression(n)) return n.name.text === NAME;
  if (ts.isElementAccessExpression(n)) return isName(n.argumentExpression);
  if (ts.isObjectLiteralExpression(n) || ts.isArrayLiteralExpression(n)) {
    return n.getChildren().some((c) => c.getChildren().some((d) => targetsName(d)));
  }
  if (ts.isShorthandPropertyAssignment(n)) return n.name.text === NAME;
  if (ts.isPropertyAssignment(n)) return targetsName(n.initializer);
  return false;
}

const ASSIGNMENT_OPERATORS = new Set([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.CaretEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

function definingFileProblems(file: string, sf: ts.SourceFile): string[] {
  const s = sf.statements;
  const only = s[0];
  if (s.length !== 1 || only === undefined || !ts.isVariableStatement(only)) return [`${file}: must hold exactly one statement, the constant`];
  const exported = only.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) === true;
  const isConst = (only.declarationList.flags & ts.NodeFlags.Const) !== 0;
  const d = only.declarationList.declarations[0];
  if (!exported || !isConst || only.declarationList.declarations.length !== 1 || d === undefined || !isName(d.name)) {
    return [`${file}: must be \`export const ${NAME}: boolean = false;\``];
  }
  if (d.initializer === undefined || d.initializer.kind !== ts.SyntaxKind.FalseKeyword) return [`${file}: the initialiser must be the literal false`];
  if (d.type === undefined || d.type.kind !== ts.SyntaxKind.BooleanKeyword) return [`${file}: the constant must be typed boolean`];
  return [];
}

export function liveBindingProblems(file: string, text: string): string[] {
  const kind = /\.(c|m)?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  if (file === DEFINING_FILE) return definingFileProblems(file, sf);
  const out: string[] = [];
  const at = (n: ts.Node, what: string) => out.push(`${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}: ${what} ${NAME}`);
  const visit = (n: ts.Node): void => {
    if (
      (ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isPropertyDeclaration(n) || ts.isEnumMember(n) || ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) &&
      isName(n.name)
    ) {
      at(n, 'declares');
    } else if (ts.isPropertyAssignment(n) && isName(n.name) && !ts.isObjectLiteralExpression(n.parent.parent)) {
      at(n, 'declares');
    } else if (ts.isBindingElement(n) && (isName(n.name) || isName(n.propertyName))) {
      at(n, isName(n.name) && n.propertyName === undefined ? 'declares' : 'aliases');
    } else if ((ts.isImportSpecifier(n) || ts.isExportSpecifier(n)) && n.propertyName !== undefined && (isName(n.propertyName) || isName(n.name))) {
      at(n, 'aliases');
    } else if (ts.isNamespaceImport(n) || ts.isImportEqualsDeclaration(n)) {
      // `import * as core` is a read; a write through it is an assignment below.
    } else if (ts.isBinaryExpression(n) && ASSIGNMENT_OPERATORS.has(n.operatorToken.kind) && targetsName(n.left)) {
      at(n, 'assigns');
    } else if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken) && targetsName(n.operand)) {
      at(n, 'assigns');
    } else if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const callee = `${n.expression.expression.getText(sf)}.${n.expression.name.text}`;
      if (['Object.defineProperty', 'Object.defineProperties', 'Object.assign', 'Reflect.set', 'Reflect.defineProperty'].includes(callee) && n.arguments.some((a) => isName(a) || targetsName(a))) {
        at(n, 'writes');
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
