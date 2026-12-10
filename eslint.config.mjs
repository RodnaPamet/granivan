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
    // G3: no wall-clock read outside the injected Clock. Every file ESLint lints;
    // packages/core/src/clock.ts is the one reader. eslint-rules/rules/no-wall-clock.config.test.ts
    // holds this scope.
    rules: { 'local/no-wall-clock': ['error', { allow: ['packages/core/src/clock.ts'] }] },
  },
  {
    // G1: decimal.js is loaded only by its wrapper. Every file ESLint lints.
    rules: { 'local/single-import-seam': ['error', { 'decimal.js': ['packages/core/src/decimal.ts'] }] },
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
    // eslint-rules/ is CommonJS: require() is how it loads its rules.
    files: ['eslint-rules/**/*.js'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
