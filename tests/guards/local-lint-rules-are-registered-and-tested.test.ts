// Every rule in eslint-rules/ is registered in the plugin under its file name, and has
// a declaration and a RuleTester test beside it (eslint-rules/README.md).
import plugin from '../../eslint-rules/index.js';
import { repoFiles } from '../helpers/repo-files.ts';
import { lintPluginLayoutProblems } from './lib/lint-plugin-layout.ts';

const files = repoFiles().filter((f) => f.startsWith('eslint-rules/'));
const registered = Object.keys(plugin.rules);

// The planted failures start from a fixed, sound layout, so each one fails only
// when the check it names is broken, whatever the real directory holds.
const SOUND = [
  'eslint-rules/README.md',
  'eslint-rules/index.js',
  'eslint-rules/index.d.ts',
  'eslint-rules/rules/no-sound.js',
  'eslint-rules/rules/no-sound.d.ts',
  'eslint-rules/rules/no-sound.test.ts',
  'eslint-rules/rules/no-sound.config.test.ts',
];

test('every rule file is registered under its name, with a .d.ts and a test beside it', () => {
  expect(lintPluginLayoutProblems(files, registered)).toEqual([]);
});

test('index.js registers each rule file itself, under that file name', () => {
  for (const name of registered) {
    expect(plugin.rules[name]).toBe(jest.requireActual(`../../eslint-rules/rules/${name}.js`));
  }
});

test('the fixed layout the planted failures start from is sound', () => {
  expect(lintPluginLayoutProblems(SOUND, ['no-sound'])).toEqual([]);
});

test('an unregistered rule file with no test or declaration fails, and so does a stray file', () => {
  const problems = lintPluginLayoutProblems([...SOUND, 'eslint-rules/rules/no-planted.js', 'eslint-rules/rules/helpers.ts'], ['no-sound']);
  expect(problems).toEqual([
    'eslint-rules/rules/no-planted.js is not registered in eslint-rules/index.js as "no-planted"',
    'eslint-rules/rules/no-planted.js has no no-planted.d.ts beside it',
    'eslint-rules/rules/no-planted.js has no no-planted.test.ts beside it',
    'eslint-rules/rules/helpers.ts belongs to no rule in eslint-rules/rules/',
  ]);
});

test('a registered name with no rule file fails', () => {
  expect(lintPluginLayoutProblems(SOUND, ['no-sound', 'no-ghost'])).toEqual([
    'eslint-rules/index.js registers "no-ghost", but eslint-rules/rules/no-ghost.js does not exist',
  ]);
});

test('a rule whose test was deleted fails', () => {
  const withoutTest = SOUND.filter((f) => f !== 'eslint-rules/rules/no-sound.test.ts');
  expect(lintPluginLayoutProblems(withoutTest, ['no-sound'])).toEqual([
    'eslint-rules/rules/no-sound.js has no no-sound.test.ts beside it',
  ]);
});

test('a rule whose declaration was deleted fails', () => {
  const withoutDeclaration = SOUND.filter((f) => f !== 'eslint-rules/rules/no-sound.d.ts');
  expect(lintPluginLayoutProblems(withoutDeclaration, ['no-sound'])).toEqual([
    'eslint-rules/rules/no-sound.js has no no-sound.d.ts beside it',
  ]);
});

test('a plugin with no rule file fails', () => {
  expect(lintPluginLayoutProblems([], [])).toEqual(['eslint-rules/rules/ holds no rule file']);
});
