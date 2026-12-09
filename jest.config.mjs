// Jest runs every *.test.ts file in the TypeScript workspaces and tests/.
// SWC transforms TypeScript without type-checking it; `npm run typecheck` is the type gate.
export default {
  testEnvironment: 'node',
  testMatch: ['**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/.venv/'],
  transform: {
    '^.+\\.ts$': [
      '@swc/jest',
      { jsc: { parser: { syntax: 'typescript' }, target: 'es2024' }, module: { type: 'commonjs' } },
    ],
  },
  // G49: refuse every outbound socket before any test code runs.
  setupFiles: ['<rootDir>/tests/setup/network-guard.setup.ts'],
  // G51: skip only the tests named in tests/quarantine.json.
  setupFilesAfterEnv: ['<rootDir>/tests/setup/quarantine.setup.ts'],
};
