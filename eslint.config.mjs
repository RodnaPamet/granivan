// ESLint flat config for the TypeScript and JavaScript in this repository.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
// This repository's own rules, CommonJS on purpose (eslint-rules/README.md).
import localRules from './eslint-rules/index.js';

export default defineConfig(
  // packages/db/src/generated: the Prisma client, generated and gitignored (Step 0c).
  { ignores: ['**/node_modules/**', '**/.venv/**', '**/dist/**', 'coverage/**', 'packages/db/src/generated/**'] },
  js.configs.recommended,
  tseslint.configs.strict,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  { plugins: { local: localRules } },
  {
    // G7: no retrying HTTP helper on the order path. An UNKNOWN outcome is never retried.
    // eslint-rules/rules/no-retrying-http.config.test.ts holds this scope.
    files: [
      'services/executor/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}',
      'services/validator/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}',
      'packages/core/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}',
    ],
    rules: { 'local/no-retrying-http': 'error' },
    // An eslint-disable comment cannot switch G7 off on the order path: no inline
    // configuration is read there at all.
    linterOptions: { noInlineConfig: true },
  },
  {
    // §6.3.1: a process throws a coded GranivanError, never a string or a built-in Error.
    // Test files are left out: a test fails by throwing. Widening to packages/** is
    // Step 0f's decision. eslint-rules/rules/no-bare-error.config.test.ts holds this scope.
    files: ['services/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}', 'apps/*/src/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}'],
    ignores: ['**/*.test.{ts,mts,cts,tsx,js,mjs,cjs,jsx}'],
    rules: { 'local/no-bare-error': 'error' },
  },
  {
    // Step 0e (spec 2.4.3, 3.4): a refusal never reads a Zod issue's input, and only
    // start.ts reads the environment (for the PG* check of start step 1b).
    // eslint-rules/rules/no-bare-error.config.test.ts is the pattern; the planted cases are
    // in tests/guards/runtime-reads-no-environment-and-no-issue-input.test.ts.
    files: ['packages/runtime/src/**/*.{ts,mts,cts}', 'apps/*/src/**/*.{ts,mts,cts}', 'services/*/src/**/*.{ts,mts,cts}'],
    ignores: ['packages/runtime/src/start.ts', '**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "MemberExpression[object.name='process'][property.name='env']", message: 'Only packages/runtime/src/start.ts reads process.env (G12: configuration is the file, never the environment).' },
        { selector: "Property[key.name='reportInput']", message: 'A configuration refusal never reports a value (Step 0e, spec 2.5.6).' },
      ],
    },
  },
  {
    // G3: no wall-clock read outside the injected Clock. Every file ESLint lints;
    // packages/core/src/clock.ts is the one reader. eslint-rules/rules/no-wall-clock.config.test.ts
    // holds this scope.
    rules: { 'local/no-wall-clock': ['error', { allow: ['packages/core/src/clock.ts'] }] },
  },
  {
    // G1: decimal.js is loaded only by its wrapper. Step 0f: pg-boss only by the worker's adapter,
    // the test clock and the migration generator, so no other process can hold a queue (G48).
    // Every file ESLint lints.
    rules: {
      'local/single-import-seam': [
        'error',
        {
          'decimal.js': ['packages/core/src/decimal.ts'],
          'pg-boss': [
            'apps/worker/src/queue/pgboss-adapter.ts',
            'apps/worker/src/queue/test-clock.ts',
            'scripts/queue/lib/pgboss-plans.ts',
          ],
        },
      ],
    },
  },
  {
    // G1: no float or number arithmetic on Money, Price, Quantity, Dec or a decimal string.
    // Typed: TypeScript files under packages/, services/ and apps/worker/src (exit rules
    // live there). apps/desk renders preformatted strings and is left out.
    // eslint-rules/rules/no-float-money.config.test.ts holds this scope and the module list.
    files: [
      'packages/**/*.{ts,tsx,mts,cts}',
      'services/**/*.{ts,tsx,mts,cts}',
      'apps/worker/src/**/*.{ts,tsx,mts,cts}',
    ],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      'local/no-float-money': [
        'error',
        {
          // The modules that implement the arithmetic on minor units, counts and decimal
          // strings; the type-based checks do not apply in them (parseFloat still does).
          definingModules: [
            'packages/core/src/decimal.ts',
            'packages/core/src/money.ts',
            'packages/core/src/price.ts',
            'packages/core/src/quantity.ts',
            'packages/core/src/tick-table.ts',
            'packages/core/src/contract-id.ts',
            'packages/core/src/display.ts',
            'packages/core/src/money.test.ts',
            'packages/core/src/money-vectors.test.ts',
          ],
        },
      ],
    },
  },
  {
    // Step 0f (spec 2.5.5): a process logs through the logger (packages/core/src/observability),
    // never the console. Application source only; scripts/ are command-line tools that print.
    // tests/guards/no-console.test.ts holds this scope.
    files: ['apps/*/src/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}', 'services/*/src/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}', 'packages/*/src/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}'],
    rules: { 'no-console': 'error' },
  },
  {
    // G20, G21 (Step 0f): no raw prompt, completion or body in a log, metric or span call where
    // models are called. eslint-rules/rules/no-raw-prompt-logging.config.test.ts holds this scope.
    files: [
      'apps/worker/src/model-slots/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}',
      'services/validator-review/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}',
      'packages/model-client/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}',
    ],
    rules: { 'local/no-raw-prompt-logging': 'error' },
  },
  {
    // G44 (Step 1h): no apps/desk page, server component or layout imports the database client
    // or a repository; a page reads /api/v1 only. eslint-rules/rules/desk-pages-import-no-database.config.test.ts
    // holds this scope; tests/guards/desk-pages-reach-no-database-client.test.ts follows the imports.
    files: ['apps/desk/src/pages/**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}'],
    rules: { 'local/desk-pages-import-no-database': 'error' },
  },
  {
    // eslint-rules/ is CommonJS: require() is how it loads its rules.
    files: ['eslint-rules/**/*.js'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
