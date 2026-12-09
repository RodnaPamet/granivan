// G51: a quarantined test is skipped by name, and nothing else is.
// A name is "<path from the repository root>::<test title>", the title being the
// innermost one passed to test() or it(). tests/guards/quarantine.test.ts
// validates the file: issue link, expiry, and no money-path entry.
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const root = resolve(__dirname, '..', '..');
// GRANIVAN_QUARANTINE_FILE lets a test point the runner at a fixture file.
const file = process.env['GRANIVAN_QUARANTINE_FILE'] ?? resolve(root, 'tests', 'quarantine.json');
const parsed = JSON.parse(readFileSync(file, 'utf8')) as { entries?: { name?: unknown }[] };
const names = new Set(
  (parsed.entries ?? []).map((entry) => entry.name).filter((name): name is string => typeof name === 'string'),
);

if (names.size > 0) {
  const testPath = expect.getState().testPath;
  const prefix = testPath === undefined ? '' : relative(root, testPath).split('\\').join('/');
  for (const key of ['test', 'it'] as const) {
    const original = globalThis[key];
    const wrapped = ((title: string, ...rest: unknown[]) =>
      names.has(`${prefix}::${title}`)
        ? (original.skip as (...a: unknown[]) => void)(title, ...rest)
        : (original as (...a: unknown[]) => void)(title, ...rest)) as typeof original;
    Object.assign(wrapped, original);
    globalThis[key] = wrapped;
  }
}
