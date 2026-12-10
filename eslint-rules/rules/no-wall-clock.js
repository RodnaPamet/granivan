'use strict';

/**
 * `local/no-wall-clock` (G3)
 *
 * G3: every time is a UTC instant from an injected clock. packages/core/src/clock.ts is
 * the one module that reads the process clock (systemClock); everything else takes a
 * Clock and calls now(), so a test can fix the time and no value is read as of a time
 * the caller did not choose.
 *
 * eslint.config.mjs turns this rule on for every file ESLint lints, and names the
 * allowed files in the rule's `allow` option, exactly, by path relative to the
 * repository root. A path the option names is not checked at all.
 *
 * ── What it refuses ─────────────────────────────────────────────────
 *
 * - `Date.now` (called or not), `new Date()` with no argument, and `Date()` called as a
 *   function (it returns the current time as a string);
 * - `performance.now` and `performance.timeOrigin`;
 * - `process.hrtime` and `process.hrtime.bigint`;
 * - any member of `Temporal.Now`.
 *
 * Each also when reached through `globalThis.`, `window.` or `self.`
 * (`globalThis.Date.now()`). A name counts only when it is the global: a local `Date`
 * or `performance` that shadows it is someone else's.
 *
 * ── What it leaves alone ────────────────────────────────────────────
 *
 * `new Date(x)` with an argument: a conversion of a given instant, not a clock read.
 * `Date.UTC(…)` and `Date.parse(…)`. A member named `now` on anything else
 * (`clock.now()`).
 *
 * ── What it cannot see ──────────────────────────────────────────────
 *
 * Computed access (`globalThis['Da' + 'te'].now()`), destructuring (`const { now } =
 * Date`), a clock read inside a dependency, and a binding passed in from a file that is
 * allowed. A green rule proves these shapes are absent, not that no code reads the time.
 */

const path = require('node:path');

const GLOBAL_OBJECTS = new Set(['globalThis', 'window', 'self']);
const BANNED_MEMBERS = {
  Date: new Set(['now']),
  performance: new Set(['now', 'timeOrigin']),
  process: new Set(['hrtime']),
  Temporal: new Set(['Now']),
};

/** Is `name` unbound in every scope from `scope` outwards (a global)? */
function isGlobal(scope, name) {
  for (let s = scope; s !== null; s = s.upper) {
    const variable = s.set.get(name);
    if (variable !== undefined && variable.defs.length > 0) return false;
  }
  return true;
}

const propertyName = (member) =>
  !member.computed && member.property.type === 'Identifier'
    ? member.property.name
    : member.computed && member.property.type === 'Literal' && typeof member.property.value === 'string'
      ? member.property.value
      : undefined;

/** The global this node names, directly (`Date`) or through a global object (`globalThis.Date`). */
function globalNameOf(node, scope) {
  if (node.type === 'Identifier') return isGlobal(scope, node.name) ? node.name : undefined;
  if (node.type === 'MemberExpression' && node.object.type === 'Identifier' && GLOBAL_OBJECTS.has(node.object.name) && isGlobal(scope, node.object.name)) {
    return propertyName(node);
  }
  return undefined;
}

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Refuse a read of the wall clock outside the injected Clock (G3).' },
    schema: [
      {
        type: 'object',
        properties: { allow: { type: 'array', items: { type: 'string' }, uniqueItems: true } },
        additionalProperties: false,
      },
    ],
    messages: {
      member: '{{what}} reads the wall clock. Take a Clock (packages/core/src/clock.ts) and call now() (G3).',
      newDate: 'new Date() with no argument reads the wall clock. Take a Clock and call now() (G3).',
      callDate: 'Date() reads the wall clock. Take a Clock and call now() (G3).',
    },
  },
  create(context) {
    const allow = new Set((context.options[0] && context.options[0].allow) || []);
    const rel = path.relative(context.cwd, context.filename).split(path.sep).join('/');
    if (allow.has(rel)) return {};
    const scopeOf = (node) => context.sourceCode.getScope(node);
    return {
      MemberExpression(node) {
        const owner = globalNameOf(node.object, scopeOf(node));
        const prop = propertyName(node);
        if (owner === undefined || prop === undefined) return;
        const banned = BANNED_MEMBERS[owner];
        if (banned !== undefined && Object.hasOwn(BANNED_MEMBERS, owner) && banned.has(prop)) {
          context.report({ node, messageId: 'member', data: { what: `${owner}.${prop}` } });
        }
      },
      NewExpression(node) {
        if (node.arguments.length === 0 && globalNameOf(node.callee, scopeOf(node)) === 'Date') {
          context.report({ node, messageId: 'newDate' });
        }
      },
      CallExpression(node) {
        if (globalNameOf(node.callee, scopeOf(node)) === 'Date') context.report({ node, messageId: 'callDate' });
      },
    };
  },
};
