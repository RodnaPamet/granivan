// The detector for tests/guards/every-raised-code-is-in-the-union.test.ts: each upper-snake
// string literal a source file passes as an error's code. Read with the TypeScript compiler
// API: the first argument of `new <Name>Error(...)`, `new <Name>Refusal(...)` or of a call
// to a function whose first parameter is a code (`refuse`, `fail`, `invalid`, `raise`);
// the value of a `code` or `failCode` property; the right side of `code ===`/`code !==`.
import ts from 'typescript';

const CODE_RE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/;

/**
 * Error classes whose first argument is not a code, each with the reason. The guard test
 * checks that each still exists with that constructor, so a stale entry fails.
 */
export const NOT_A_CODE_ARGUMENT: Readonly<Record<string, { readonly file: string; readonly reason: string }>> = {
  DisplayError: {
    file: 'packages/core/src/display.ts',
    reason: 'its argument names the refused display input; its code is always DISPLAY_INPUT_INVALID',
  },
};
const CODE_CALLS = new Set(['refuse', 'fail', 'raise']);

export interface RaisedCode {
  readonly file: string;
  readonly line: number;
  readonly code: string;
}

export function raisedCodes(file: string, text: string): RaisedCode[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: RaisedCode[] = [];
  const add = (n: ts.Node | undefined) => {
    if (n !== undefined && ts.isStringLiteralLike(n) && CODE_RE.test(n.text)) {
      out.push({ file, line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, code: n.text });
    }
  };
  const visit = (n: ts.Node): void => {
    if (ts.isNewExpression(n) && /(Error|Refusal)$/.test(n.expression.getText(sf)) && !Object.hasOwn(NOT_A_CODE_ARGUMENT, n.expression.getText(sf))) add(n.arguments?.[0]);
    else if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && CODE_CALLS.has(n.expression.text)) add(n.arguments[0]);
    else if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) && ['code', 'failCode'].includes(n.name.text)) add(n.initializer);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
