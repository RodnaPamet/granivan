'use strict';

/**
 * `local/single-import-seam` (G1)
 *
 * A library that must be wrapped is imported by its wrapper and nowhere else. Today that
 * is decimal.js, wrapped by packages/core/src/decimal.ts: its defaults (precision 20,
 * HALF_UP, a toFixed that rounds implicitly, a div that rounds twice) are exactly what
 * the wrapper exists to keep away from money.
 *
 * The option maps a module to the files allowed to load it, by exact path relative to
 * the repository root: `{ "decimal.js": ["packages/core/src/decimal.ts"] }`. No glob, so
 * a new importer is a reviewed change to eslint.config.mjs.
 *
 * ── What it refuses ─────────────────────────────────────────────────
 *
 * Every way to load the module or one of its subpaths (`decimal.js/decimal.mjs`) from a
 * file the option does not name: an import (`import type` too: it names the library's
 * types outside the wrapper), `import x = require()`, `export … from`, `export * from`,
 * `import()` with a literal and `require()` with a literal.
 *
 * ── What it cannot see ──────────────────────────────────────────────
 *
 * A computed specifier (`import(name)`), `createRequire`, and a re-export of the library
 * by the wrapper itself, which the wrapper's own review covers.
 *
 * It is a rule and not `no-restricted-imports` because a later config block that sets
 * `no-restricted-imports` for the same files replaces the earlier list silently.
 */

const path = require('node:path');

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'A wrapped library is loaded only by its wrapper (G1).' },
    schema: [{ type: 'object', additionalProperties: { type: 'array', items: { type: 'string' }, uniqueItems: true } }],
    messages: {
      seam: '"{{source}}" is loaded only by {{allowed}}. Import the wrapper instead.',
    },
  },
  create(context) {
    const seams = context.options[0] || {};
    const rel = path.relative(context.cwd, context.filename).split(path.sep).join('/');

    function check(node, source) {
      if (typeof source !== 'string') return;
      for (const [module, allowed] of Object.entries(seams)) {
        if (source !== module && !source.startsWith(`${module}/`)) continue;
        if (allowed.includes(rel)) return;
        context.report({ node, messageId: 'seam', data: { source, allowed: allowed.join(', ') } });
      }
    }

    const literal = (n) => (n && n.type === 'Literal' && typeof n.value === 'string' ? n.value : undefined);

    return {
      ImportDeclaration: (node) => check(node, node.source.value),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source.value),
      ExportAllDeclaration: (node) => check(node, node.source.value),
      ImportExpression: (node) => check(node, literal(node.source)),
      TSImportEqualsDeclaration: (node) =>
        node.moduleReference.type === 'TSExternalModuleReference' && check(node, literal(node.moduleReference.expression)),
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require' && node.arguments.length > 0) {
          check(node, literal(node.arguments[0]));
        }
      },
    };
  },
};
