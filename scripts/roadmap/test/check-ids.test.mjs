import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPO_ROOT } from '../lib.mjs';
import { checkTree } from '../check-ids.mjs';
import { tree } from './helpers.mjs';

const BASE = {
  'docs/roadmap/00-decisions.md': '| Id | Decision |\n| --- | --- |\n| D1 | x |\n| D14 / D17 | x |\n\n| Id | Q |\n| --- | --- |\n| OD-01 | q |\n\n| Id | A |\n| --- | --- |\n| OA-1 | a |\n',
  'docs/roadmap/02-architecture.md': '# Architecture\n\n## 11. Global rules\n\n- G1. Money.\n- G2. Other.\n\n## 12. Next\n',
  'docs/facts/01-host.md': '## 1. Host\n\n| Id | Fact | Confidence | Source | Binds |\n| --- | --- | --- | --- | --- |\n| MH-1 | A fact. | high | s | 1a, OD-01 |\n',
  'docs/roadmap/05-step-index.md': '| Phase | Step | Title | Depends on | Change class | Tag |\n| --- | --- | --- | --- | --- | --- |\n| 1 | 1a | A | — | Standard | pre-soak |\n| 1 | 1H-review | R | 1a | Standard | pre-soak |\n',
  'docs/roadmap/README.md': '# R\n\n### Old step ids\n\n| Version 1 | Version 2 | What changed |\n| --- | --- | --- |\n| 7a | 7a1, 7a2 | Split. |\n| 1H | 1H-review | Split. |\n\n## Next\n',
};
const withPhase = (text, extra = {}) => tree({ ...BASE, 'docs/roadmap/phases/phase-01.md': text, ...extra });

test('a clean fixture passes', () => {
  assert.deepEqual(checkTree(withPhase('Step 1a reads D1, D17, OD-01, OA-1, G2 and MH-1.\n')), []);
});

test('an unknown OD fails', () => {
  assert.match(checkTree(withPhase('See OD-99.\n')).join('\n'), /phase-01\.md:1: OD id OD-99 is not defined/);
});

test('a dated fact file defines its id, so citing it passes', () => {
  const dated = { 'docs/facts/2027-01-05-x.md': '# MH-2\n\n- Statement: s\n- Confidence: high\n- Source: s\n- Measured: 2027-01-05\n- Binds: 1a\n' };
  assert.deepEqual(checkTree(withPhase('See MH-2.\n', dated)), []);
});

test('an unknown fact id fails', () => {
  assert.match(checkTree(withPhase('See MH-7.\n')).join('\n'), /fact id MH-7 is not defined/);
});

test('an unknown step after "Steps" fails, including later items of the list', () => {
  const p = checkTree(withPhase('Steps 1a, 1b and 1c merged.\n')).join('\n');
  assert.match(p, /step id 1b is not defined/);
  assert.match(p, /step id 1c is not defined/);
});

test('a version-1 step id outside the port documents fails', () => {
  assert.match(checkTree(withPhase('Built in `7a`.\n')).join('\n'), /version-1 step id 7a outside the port documents/);
});

test('a version-1 step id inside a port document passes', () => {
  assert.deepEqual(checkTree(withPhase('ok\n', { 'docs/roadmap/03-port-inflect.md': 'Port this in Step 7a.\n' })), []);
});

test('a version-1 step id in a fact Binds cell fails', () => {
  const facts = BASE['docs/facts/01-host.md'].replace('1a, OD-01', '1H, OD-01');
  assert.match(checkTree(withPhase('ok\n', { 'docs/facts/01-host.md': facts })).join('\n'), /version-1 step id 1H/);
});

test('a number with a unit in prose is not a step id', () => {
  assert.deepEqual(checkTree(withPhase('The window is 24h, the cap 5e and 1d of history.\n')), []);
});

test('an unknown step in a Steps table Depends on cell fails', () => {
  const table = '| Step | Title | Depends on | Change class | Tag |\n| --- | --- | --- | --- | --- |\n| 1a | A | 1q | Standard | pre-soak |\n';
  assert.match(checkTree(withPhase(table)).join('\n'), /step id 1q is not defined/);
});

test('the real roadmap passes', () => {
  assert.deepEqual(checkTree(REPO_ROOT), []);
});
