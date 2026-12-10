'use strict';

/**
 * `local/no-float-money` (G1)
 *
 * G1: no float touches a price, a quantity or P&L. Money, Price, Quantity and Dec
 * (packages/core) are classes with no numeric value; a DecimalString is a branded string.
 * This rule refuses the operations that would turn one of them into a JavaScript number,
 * or that would do arithmetic on one outside its own methods. It needs type information:
 * eslint.config.mjs turns it on in a block with `parserOptions.projectService`.
 *
 * ── What it refuses ─────────────────────────────────────────────────
 *
 * 1. `parseFloat(…)` and `Number.parseFloat(…)`, whatever the argument: they have no use
 *    beside money, and a plain string holding a decimal is not branded.
 * 2. When an operand's type is Money, Price, Quantity, Dec, DecimalString or PriceText,
 *    declared in packages/core/src (a type of the same name from elsewhere does not
 *    count), or a union or intersection holding one:
 *    - `Number(x)`, `BigInt(x)` and any `Math.*(x)`;
 *    - unary `+x` and `-x`;
 *    - arithmetic `* / % ** - +` (`+` concatenation of a DecimalString too: render with
 *      a template literal);
 *    - relational `< > <= >=`, and for the classes `== === != !==` too, which compare
 *      identity, not value (a comparison with null or undefined is allowed).
 * 3. The same operations on `m.minor` and `q.count` read off a Money or a Quantity:
 *    arithmetic on minor units outside the types bypasses the currency check.
 *
 * 2 and 3 do not apply in the defining modules the `definingModules` option names by
 * exact path (decimal.ts, money.ts, …): they implement the arithmetic, on bigints and
 * decimal strings. 1 applies everywhere.
 *
 * ── What it leaves alone ────────────────────────────────────────────
 *
 * Every method of the types (`m.plus(n)`, `d.compare(e)`), `String(x)` and template
 * literals, which render; `===` on two DecimalStrings, which compares the strings.
 *
 * ── What it cannot see ──────────────────────────────────────────────
 *
 * A plain `string` holding a decimal (only branded DecimalStrings are proved), an `any`,
 * and a bigint copied out of `minor` into a variable before the arithmetic.
 */

const path = require('node:path');

const CLASSES = new Set(['Money', 'Price', 'Quantity', 'Dec']);
const BRANDS = new Set(['DecimalString', 'PriceText']);
const ARITHMETIC = new Set(['*', '/', '%', '**', '-', '+']);
const RELATIONAL = new Set(['<', '>', '<=', '>=']);
const EQUALITY = new Set(['==', '===', '!=', '!==']);
const MEMBERS = { Money: 'minor', Quantity: 'count' };
const CORE_SRC = `${path.sep}packages${path.sep}core${path.sep}src${path.sep}`;

const declaredInCore = (symbol) => (symbol?.declarations ?? []).some((d) => d.getSourceFile().fileName.split('/').join(path.sep).includes(CORE_SRC));

/** 'Money', 'Price', … or 'DecimalString' when the type is one, or holds one; undefined otherwise. */
function moneyKind(type) {
  if (type === undefined) return undefined;
  const alias = type.aliasSymbol;
  if (alias && BRANDS.has(alias.name) && declaredInCore(alias)) return 'DecimalString';
  const symbol = type.getSymbol();
  if (symbol && CLASSES.has(symbol.name) && declaredInCore(symbol)) return symbol.name;
  if (type.isUnion() || type.isIntersection()) {
    for (const t of type.types) {
      const k = moneyKind(t);
      if (k !== undefined) return k;
    }
    // A branded string: an intersection whose brand property is declared in decimal-string.ts.
    if (type.isIntersection() && type.getProperties().some((p) => p.name.includes('decimalStringBrand') && declaredInCore(p))) {
      return 'DecimalString';
    }
  }
  return undefined;
}

const isNullish = (node) => (node.type === 'Literal' && node.value === null) || (node.type === 'Identifier' && node.name === 'undefined');

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Refuse float and number arithmetic on Money, Price, Quantity, Dec and decimal strings (G1).' },
    schema: [
      {
        type: 'object',
        properties: { definingModules: { type: 'array', items: { type: 'string' }, uniqueItems: true } },
        additionalProperties: false,
      },
    ],
    messages: {
      parseFloat: '{{name}} reads a float. Parse a decimal string with Dec.parse, Money.parse or Price.parse (G1).',
      operation: '{{op}} on a {{kind}} turns it into a number or compares identity. Use its methods (G1).',
      member: '{{op}} on {{kind}}.{{member}} outside its module bypasses the currency and unit checks (G1).',
      noTypes: 'local/no-float-money needs type information: turn it on in a block with parserOptions.projectService.',
    },
  },
  create(context) {
    const services = context.sourceCode.parserServices;
    if (!services || !services.program || !services.esTreeNodeToTSNodeMap) {
      context.report({ loc: { line: 1, column: 0 }, messageId: 'noTypes' });
      return {};
    }
    const checker = services.program.getTypeChecker();
    const rel = path.relative(context.cwd, context.filename).split(path.sep).join('/');
    const defining = new Set((context.options[0] && context.options[0].definingModules) || []);
    const typedRules = !defining.has(rel);

    const kindOf = (node) => moneyKind(checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node)));

    /** The class owning a `.minor` / `.count` read, when this node is one. */
    function memberOf(node) {
      if (node.type !== 'MemberExpression' || node.computed || node.property.type !== 'Identifier') return undefined;
      const owner = kindOf(node.object);
      return owner !== undefined && MEMBERS[owner] === node.property.name ? owner : undefined;
    }

    function judge(node, operand, op, equality) {
      if (!typedRules) return false;
      const kind = kindOf(operand);
      if (kind !== undefined && !(equality && kind === 'DecimalString')) {
        context.report({ node, messageId: 'operation', data: { op, kind } });
        return true;
      }
      const owner = memberOf(operand);
      if (owner !== undefined) {
        context.report({ node, messageId: 'member', data: { op, kind: owner, member: MEMBERS[owner] } });
        return true;
      }
      return false;
    }

    const isGlobalName = (callee, name) => callee.type === 'Identifier' && callee.name === name;
    const isMember = (callee, object, prop) =>
      callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.object.name === object && callee.property.type === 'Identifier' && (prop === undefined || callee.property.name === prop);

    return {
      CallExpression(node) {
        const callee = node.callee;
        if (isGlobalName(callee, 'parseFloat') || isMember(callee, 'Number', 'parseFloat')) {
          context.report({ node, messageId: 'parseFloat', data: { name: context.sourceCode.getText(callee) } });
          return;
        }
        const converting = isGlobalName(callee, 'Number') || isGlobalName(callee, 'BigInt') || isMember(callee, 'Math', undefined);
        if (!converting) return;
        const op = `${context.sourceCode.getText(callee)}()`;
        for (const arg of node.arguments) if (judge(node, arg, op, false)) return;
      },
      UnaryExpression(node) {
        if (node.operator === '+' || node.operator === '-') judge(node, node.argument, `unary ${node.operator}`, false);
      },
      BinaryExpression(node) {
        const op = node.operator;
        const equality = EQUALITY.has(op);
        if (!ARITHMETIC.has(op) && !RELATIONAL.has(op) && !equality) return;
        if (equality && (isNullish(node.left) || isNullish(node.right))) return;
        if (!judge(node, node.left, op, equality)) judge(node, node.right, op, equality);
      },
      AssignmentExpression(node) {
        const op = node.operator.slice(0, -1);
        if (ARITHMETIC.has(op)) {
          if (!judge(node, node.left, node.operator, false)) judge(node, node.right, node.operator, false);
        }
      },
    };
  },
};
