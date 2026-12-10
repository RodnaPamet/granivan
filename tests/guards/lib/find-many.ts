// Every findMany call names `take` (Step 0c2, item 3): an unbounded read of an account's
// records grows without limit. Read over the TypeScript AST, syntax only. Adapted from
// inflect-compliance tests/guardrails/query-shape-guardrails.test.ts.
import ts from 'typescript';

export interface FindManyCall {
  /** path::nearest named declaration::delegate expression: the exemption key. */
  readonly key: string;
  readonly line: number;
  readonly verdict: 'bounded' | 'NO_ARGUMENT' | 'NOT_AN_OBJECT_LITERAL' | 'NO_TAKE';
}

/** The files a scan reads: non-test sources under apps/, services/, packages/, scripts/. */
export function inFindManyScope(file: string): boolean {
  if (!/^(apps|services|packages|scripts)\//.test(file)) return false;
  if (!/\.(ts|tsx|mts|cts|js|mjs)$/.test(file)) return false;
  return !/\.test\.|(^|\/)(__tests__|tests)\//.test(file) && !file.includes('/generated/');
}

function enclosingName(node: ts.Node): string {
  for (let n: ts.Node | undefined = node.parent; n !== undefined; n = n.parent) {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isClassDeclaration(n)) && n.name !== undefined) return n.name.getText();
    if (ts.isPropertyAssignment(n) || ts.isVariableDeclaration(n)) return n.name.getText();
  }
  return '<top>';
}

export function findManyCalls(file: string, text: string): FindManyCall[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const out: FindManyCall[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      let target: ts.Expression | undefined;
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'findMany') target = callee.expression;
      if (ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression) && callee.argumentExpression.text === 'findMany') target = callee.expression;
      if (target !== undefined) {
        const arg = node.arguments[0];
        let verdict: FindManyCall['verdict'] = 'bounded';
        if (arg === undefined) verdict = 'NO_ARGUMENT';
        else if (!ts.isObjectLiteralExpression(arg)) verdict = 'NOT_AN_OBJECT_LITERAL';
        else {
          const take = arg.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === 'take') as ts.PropertyAssignment | undefined;
          const shorthand = arg.properties.some((p) => ts.isShorthandPropertyAssignment(p) && p.name.text === 'take');
          if ((take === undefined && !shorthand) || (take !== undefined && take.initializer.getText(sf) === 'undefined')) verdict = 'NO_TAKE';
        }
        out.push({
          key: `${file}::${enclosingName(node)}::${target.getText(sf)}`,
          line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
          verdict,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}
