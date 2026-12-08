import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { REPO_ROOT, read } from '../lib.mjs';
import { parsePhase, buildIndex, readPhases } from '../build-step-index.mjs';

const HEAD = '| Step | Title | Depends on | Change class | Tag |\n| --- | --- | --- | --- | --- |\n';
const phase = (n, rows, head = HEAD) => parsePhase(`phase-0${n}.md`, `# Phase ${n} — P\n\n## Steps\n\n${head}${rows}\n`);
const problemsOf = (...phases) => buildIndex(phases).problems.join('\n');

test('the real phase files build the committed index with no problem', () => {
  const { text, problems } = buildIndex(readPhases(join(REPO_ROOT, 'docs/roadmap/phases')));
  assert.deepEqual(problems, []);
  assert.equal(read(join(REPO_ROOT, 'docs/roadmap/05-step-index.md')), text);
  assert.doesNotMatch(text, /Status/);
});

test('a step defined twice is refused, naming the id', () => {
  const p = problemsOf(phase(1, '| 1a | A | — | Standard | pre-soak |\n'), phase(2, '| 1a | B | — | Standard | pre-soak |\n'));
  assert.match(p, /step 1a is defined twice/);
});

test('a dependency on an unknown step is refused, naming both ids', () => {
  assert.match(problemsOf(phase(1, '| 1a | A | 1z | Standard | pre-soak |\n')), /step 1a depends on 1z, which no phase defines/);
});

test('a cycle is refused, naming the id', () => {
  const p = problemsOf(phase(1, '| 1a | A | 1c | Standard | pre-soak |\n| 1b | B | 1a | Standard | pre-soak |\n| 1c | C | 1b | Standard | pre-soak |\n'));
  assert.match(p, /dependency cycle through step 1[abc]/);
});

test('a second sitting may name steps that depend on the first sitting', () => {
  const p = problemsOf(
    phase(2, '| 2a | A | — | Standard | pre-soak |\n| 2H-review | R | 2a (sitting 2: 2b) | Significant | pre-soak (sitting 2: in-soak) |\n| 2b | B | 2H-review | Standard | in-soak |\n'),
  );
  assert.equal(p, '');
});

test('a second sitting that names an unknown step is refused', () => {
  assert.match(problemsOf(phase(2, '| 2a | A | 2a0 (sitting 2: 2q) | Standard | pre-soak |\n| 2a0 | Z | — | Standard | pre-soak |\n')), /depends on 2q/);
});

test('owner actions and decisions in a Depends on cell are not step dependencies', () => {
  assert.equal(problemsOf(phase(5, '| 5a0 | P | OA-1, OA-2 | Standard | pre-soak |\n| 5a | G | 5a0; OD-48 and OD-15 answered | Standard | pre-soak |\n')), '');
});

test('a Steps table with a Status column is refused', () => {
  const head = '| Step | Title | Depends on | Change class | Tag | Status |\n| --- | --- | --- | --- | --- | --- |\n';
  assert.match(problemsOf(phase(1, '| 1a | A | — | Standard | pre-soak | done |\n', head)), /must have exactly the columns/);
});
