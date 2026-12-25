// Jest runs every *.test.ts file in the TypeScript workspaces and tests/.
// SWC transforms TypeScript without type-checking it; `npm run typecheck` is the type gate.
// The ES-module-only packages under node_modules that Jest must transform (Step 0f).
const ESM_ONLY = ['pg-boss', 'serialize-error', 'non-error', 'rrule-temporal', 'temporal-spec', 'fast-check'];

export default {
  testEnvironment: 'node',
  testMatch: ['**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/.venv/'],
  transform: {
    '^.+\\.ts$': [
      '@swc/jest',
      { jsc: { parser: { syntax: 'typescript' }, target: 'es2024' }, module: { type: 'commonjs' } },
    ],
    // Step 0f: pg-boss and four of its dependencies ship ES modules only; Jest's CommonJS
    // runtime loads them after SWC rewrites them. A process started with node loads the ESM.
    [`/node_modules/(${ESM_ONLY.join('|')})/.+\\.js$`]: [
      '@swc/jest',
      { jsc: { parser: { syntax: 'ecmascript' }, target: 'es2024' }, module: { type: 'commonjs' } },
    ],
  },
  transformIgnorePatterns: [`/node_modules/(?!(${ESM_ONLY.join('|')})/)`],
  // Step 0c: the generated Prisma client (ESM) loads its query compiler as .mjs, which
  // Jest's CommonJS runtime cannot require. Prisma ships a CommonJS twin of each file;
  // Jest alone loads that. A process started with node loads the .mjs.
  moduleNameMapper: { '^@prisma/client/runtime/(query_compiler_.*)\\.mjs$': '@prisma/client/runtime/$1.js' },
  // G49: refuse every outbound socket before any test code runs.
  setupFiles: ['<rootDir>/tests/setup/network-guard.setup.ts'],
  // Step 0c: one template database per binding, one clone per worker (tests/setup/db-*).
  globalSetup: '<rootDir>/tests/setup/db-global-setup.ts',
  globalTeardown: '<rootDir>/tests/setup/db-global-teardown.ts',
  // G51: skip only the tests named in tests/quarantine.json.
  setupFilesAfterEnv: ['<rootDir>/tests/setup/quarantine.setup.ts'],
};
