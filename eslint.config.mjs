// ESLint flat config for the TypeScript and JavaScript in this repository.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
// This repository's own rules, CommonJS on purpose (eslint-rules/README.md).
import localRules from './eslint-rules/index.js';

export default defineConfig(
  { ignores: ['**/node_modules/**', '**/.venv/**', '**/dist/**', 'coverage/**'] },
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
    // eslint-rules/ is CommonJS: require() is how it loads its rules.
    files: ['eslint-rules/**/*.js'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
