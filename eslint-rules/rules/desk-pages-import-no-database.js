'use strict';

/**
 * `local/desk-pages-import-no-database` (G44; Step 1h)
 *
 * G44: no apps/desk page, server component or layout imports the database client or a
 * repository. A desk page reads /api/v1 and nothing else (Step 1h item 5): the page gets an
 * ApiClient, and the API (apps/desk/src/api) is the one part of the desk that holds the
 * database. eslint.config.mjs turns this rule on for apps/desk/src/pages/** (the pages and
 * their layout); tests/guards/desk-pages-reach-no-database-client.test.ts follows every
 * import from them transitively, which this rule cannot.
 *
 * ── What it refuses ─────────────────────────────────────────────────
 *
 * An import, export-from, import() or require() whose specifier is:
 * - a package that holds or opens the database: `@granivan/db`, `@granivan/runtime`,
 *   `@granivan/ledger` (each with any subpath), `@prisma/client`, `.prisma`, `prisma`, `pg`;
 * - a relative path that resolves into packages/db/, packages/runtime/, packages/ledger/,
 *   prisma/, apps/desk/src/api/, or to apps/desk/src/connections.ts or apps/desk/src/server.ts.
 *
 * ── What it leaves alone ────────────────────────────────────────────
 *
 * `import type` (it brings no code: a type cannot open a connection), `@granivan/core`,
 * `zod`, node built-ins, and relative imports inside the pages or of the contract.
 *
 * ── What it cannot see ──────────────────────────────────────────────
 *
 * A computed specifier, and a database reached through a module the page imports (the
 * import-graph guard holds that half).
 */

const path = require('node:path');

const PACKAGES = ['@granivan/db', '@granivan/runtime', '@granivan/ledger', '@prisma/client', '.prisma', 'prisma', 'pg'];
const PATHS = ['packages/db/', 'packages/runtime/', 'packages/ledger/', 'prisma/', 'apps/desk/src/api/'];
const FILES = ['apps/desk/src/connections.ts', 'apps/desk/src/server.ts'];

function forbidden(spec, filename, cwd) {
  if (PACKAGES.some((p) => spec === p || spec.startsWith(`${p}/`))) return spec;
  if (!spec.startsWith('.')) return undefined;
  const rel = path.relative(cwd, path.resolve(path.dirname(filename), spec)).split(path.sep).join('/');
  if (PATHS.some((p) => rel.startsWith(p)) || FILES.includes(rel)) return rel;
  return undefined;
}

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'A desk page imports no database client, repository or API module (G44).' },
    schema: [],
    messages: {
      database: '{{what}} reaches the database. A desk page reads /api/v1 through its ApiClient only (G44).',
    },
  },
  create(context) {
    const check = (node, spec) => {
      if (typeof spec !== 'string') return;
      const what = forbidden(spec, context.filename, context.cwd);
      if (what !== undefined) context.report({ node, messageId: 'database', data: { what } });
    };
    const typeOnly = (node) => node.importKind === 'type' || node.exportKind === 'type';
    return {
      ImportDeclaration(node) {
        if (!typeOnly(node)) check(node, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source && !typeOnly(node)) check(node, node.source.value);
      },
      ExportAllDeclaration(node) {
        if (!typeOnly(node)) check(node, node.source.value);
      },
      ImportExpression(node) {
        if (node.source.type === 'Literal') check(node, node.source.value);
      },
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require' && node.arguments[0] && node.arguments[0].type === 'Literal') check(node, node.arguments[0].value);
      },
    };
  },
};
