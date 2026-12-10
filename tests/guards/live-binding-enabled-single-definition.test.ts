// G31, OD-90: LIVE_BINDING_ENABLED is defined once, in packages/core/src/live-binding.ts,
// as the literal false; no other file declares, assigns, aliases or writes it. Step 7d
// removes it. The population is every script file git lists.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { DEFINING_FILE, liveBindingProblems } from './lib/live-binding-definition.ts';

const population = repoFiles().filter((f) => /\.(ts|mts|cts|js|mjs|cjs)$/.test(f));

test('the repository', () => {
  expect(population.length).toBeGreaterThan(100);
  expect(population).toContain(DEFINING_FILE);
  expect(population.flatMap((f) => liveBindingProblems(f, readRepoFile(f)))).toEqual([]);
});

test('reads and plain imports pass', () => {
  expect(
    liveBindingProblems('packages/runtime/src/x.ts', "import { LIVE_BINDING_ENABLED } from '@granivan/core';\nexport * from './live-binding.ts';\nconst on = brake ?? LIVE_BINDING_ENABLED;\nif (core.LIVE_BINDING_ENABLED) {}\n"),
  ).toEqual([]);
});

test.each([
  ['an assignment in another file', 'LIVE_BINDING_ENABLED = true;', 'assigns'],
  ['a compound assignment', 'LIVE_BINDING_ENABLED ||= true;', 'assigns'],
  ['an assignment through a namespace', 'core.LIVE_BINDING_ENABLED = true;', 'assigns'],
  ['an assignment through globalThis', "globalThis['LIVE_BINDING_ENABLED'] = true;", 'assigns'],
  ['a destructuring alias', 'const { LIVE_BINDING_ENABLED: x } = core;', 'aliases'],
  ['an import alias', "import { LIVE_BINDING_ENABLED as on } from '@granivan/core';", 'aliases'],
  ['a re-export under another name', "export { LIVE_BINDING_ENABLED as ON } from './live-binding.ts';", 'aliases'],
  ['a second definition', 'export const LIVE_BINDING_ENABLED = false;', 'declares'],
  ['a parameter', 'function f(LIVE_BINDING_ENABLED = true) { return LIVE_BINDING_ENABLED; }', 'declares'],
  ['defineProperty', "Object.defineProperty(core, 'LIVE_BINDING_ENABLED', { value: true });", 'writes'],
  ['Reflect.set', "Reflect.set(core, 'LIVE_BINDING_ENABLED', true);", 'writes'],
  ['an increment', 'LIVE_BINDING_ENABLED++;', 'assigns'],
])('a planted %s is reported', (_n, text, what) => {
  const problems = liveBindingProblems('services/x/src/y.ts', text);
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain(`${what} LIVE_BINDING_ENABLED`);
});

test.each([
  ['an initialiser that is not the literal false', 'export const LIVE_BINDING_ENABLED: boolean = !false;'],
  ['a second statement', 'export const LIVE_BINDING_ENABLED: boolean = false;\nexport const OTHER = 1;'],
  ['a let', 'export let LIVE_BINDING_ENABLED: boolean = false;'],
  ['a literal type', 'export const LIVE_BINDING_ENABLED: false = false;'],
])('the defining file with %s is reported', (_n, text) => {
  expect(liveBindingProblems(DEFINING_FILE, text)).toHaveLength(1);
});
