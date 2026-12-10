'use strict';

/**
 * `local/no-bare-error` (Step 0e; 02-architecture §6.3.1)
 *
 * Every refusal a process raises carries a stable code from the closed union in
 * packages/core/src/errors.ts. A thrown string or a built-in Error carries none, so the
 * process exits 70 with "internal error" and nobody can tell one refusal from another.
 *
 * eslint.config.mjs turns this rule on for services/** and apps/** source (test files
 * excepted: a test fails by throwing). The rule reads no path.
 *
 * ── What it refuses ─────────────────────────────────────────────────
 *
 * 1. `throw` of a string literal or a template literal.
 * 2. `throw` of a built-in error, constructed with or without `new`: Error, TypeError,
 *    RangeError, SyntaxError, ReferenceError, EvalError, URIError, AggregateError.
 * 3. `throw e` where `e` is a `const` or `let` declared in the same function and
 *    initialised with such a construction.
 * 4. `Promise.reject(...)` of any of the above.
 *
 * ── What it allows ──────────────────────────────────────────────────
 *
 * `throw new GranivanError(...)` and any other class (a package's own coded error);
 * re-throwing a caught binding (`catch (err) { throw err; }`), since the rule cannot know
 * what was thrown; a variable initialised by anything but a built-in construction.
 */

const BUILTIN = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError', 'AggregateError']);

function isBuiltinConstruction(node) {
  if (node === null || node === undefined) return false;
  if (node.type !== 'NewExpression' && node.type !== 'CallExpression') return false;
  return node.callee.type === 'Identifier' && BUILTIN.has(node.callee.name);
}

function isLiteralString(node) {
  return (node.type === 'Literal' && typeof node.value === 'string') || node.type === 'TemplateLiteral';
}

/** The function (or program) that holds `node`. */
function enclosingFunction(node) {
  let n = node.parent;
  while (n !== null && n !== undefined) {
    if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression' || n.type === 'Program') return n;
    n = n.parent;
  }
  return null;
}

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Refuse throwing a string or a built-in Error where a coded GranivanError belongs' },
    schema: [],
    messages: {
      literal: 'Throw a GranivanError with a code of the union (packages/core/src/errors.ts), not a string.',
      builtin: 'Throw a GranivanError with a code of the union (packages/core/src/errors.ts), not a built-in {{name}}.',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;

    function check(arg, at) {
      if (arg === null || arg === undefined) return;
      if (isLiteralString(arg)) {
        context.report({ node: at, messageId: 'literal' });
        return;
      }
      if (isBuiltinConstruction(arg)) {
        context.report({ node: at, messageId: 'builtin', data: { name: arg.callee.name } });
        return;
      }
      if (arg.type === 'Identifier') {
        const scope = sourceCode.getScope(at);
        let s = scope;
        let variable = null;
        while (s !== null && variable === null) {
          variable = s.set.get(arg.name) ?? null;
          s = s.upper;
        }
        if (variable === null) return;
        for (const def of variable.defs) {
          if (def.type !== 'Variable' || def.parent.kind === 'var') continue;
          if (enclosingFunction(def.node) !== enclosingFunction(at)) continue;
          if (isBuiltinConstruction(def.node.init)) context.report({ node: at, messageId: 'builtin', data: { name: def.node.init.callee.name } });
        }
      }
    }

    return {
      ThrowStatement(node) {
        check(node.argument, node);
      },
      CallExpression(node) {
        const c = node.callee;
        if (c.type === 'MemberExpression' && !c.computed && c.object.type === 'Identifier' && c.object.name === 'Promise' && c.property.type === 'Identifier' && c.property.name === 'reject') {
          check(node.arguments[0], node);
        }
      },
    };
  },
};
