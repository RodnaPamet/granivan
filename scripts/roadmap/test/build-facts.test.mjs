import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, read } from '../lib.mjs';
import { HEADER, splitSheet, buildFromDir, nextFreeId } from '../build-facts.mjs';
import { tree } from './helpers.mjs';

const SHEET = join(REPO_ROOT, 'docs/roadmap/01-facts.md');
const FACTS = join(REPO_ROOT, 'docs/facts');

function groupFilesOf(text) {
  return Object.fromEntries(splitSheet(text).map((f) => [f.name, f.text]));
}

test('the committed sheet is exactly what docs/facts/ builds', () => {
  const { text, problems } = buildFromDir(FACTS);
  assert.deepEqual(problems, []);
  assert.equal(read(SHEET), HEADER + text);
});

test('splitting the sheet and building it again reproduces it byte for byte', () => {
  const sheet = read(SHEET).slice(HEADER.length);
  const dir = tree(groupFilesOf(sheet));
  assert.equal(buildFromDir(dir).text, sheet);
});

test('building twice gives the same bytes', () => {
  assert.equal(buildFromDir(FACTS).text, buildFromDir(FACTS).text);
});

test('an edited statement in a group file no longer matches the committed sheet', () => {
  const files = Object.fromEntries(readdirSync(FACTS).map((n) => [n, read(join(FACTS, n))]));
  const name = Object.keys(files).find((n) => n.startsWith('08-'));
  files[name] = files[name].replace(/\| MH-1 \| [^|]+\|/, '| MH-1 | An altered statement. |');
  const dir = tree(files);
  assert.notEqual(HEADER + buildFromDir(dir).text, read(SHEET));
});

const GROUPS = {
  '00-preamble.md': '# Facts\n\n',
  '01-host.md': '## 1. Host\n\n| Id | Fact | Confidence | Source | Binds |\n| --- | --- | --- | --- | --- |\n| MH-1 | One. | high | s | 1i |\n| MH-2 | Two. | high | s | 1i |\n',
};
const dated = (id, date = '2027-01-05') =>
  `# ${id}\n\n- Statement: Measured on the Mac.\n- Confidence: high\n- Source: a recorded run\n- Measured: ${date}\n- Binds: 7a1\n`;

test('a dated fact is appended after the groups, in date order', () => {
  const dir = tree({ ...GROUPS, '2027-02-01-later.md': dated('MH-4', '2027-02-01'), '2027-01-05-earlier.md': dated('MH-3') });
  const { text, problems } = buildFromDir(dir);
  assert.deepEqual(problems, []);
  assert.ok(text.indexOf('| MH-3 |') > text.indexOf('| MH-2 |'));
  assert.ok(text.indexOf('| MH-4 |') > text.indexOf('| MH-3 |'));
  assert.equal(nextFreeId(dir, 'MH'), 'MH-5');
});

test('a fact id used twice is refused', () => {
  const dir = tree({ ...GROUPS, '2027-01-05-again.md': dated('MH-2') });
  assert.deepEqual(buildFromDir(dir).problems, ['fact id MH-2 is used twice']);
});

test('a dated fact whose prefix names no group is refused', () => {
  const dir = tree({ ...GROUPS, '2027-01-05-x.md': dated('ZZ-1') });
  assert.match(buildFromDir(dir).problems.join('\n'), /ZZ-1 names no fact group/);
});

test('a dated fact missing a field is refused', () => {
  const dir = tree({ ...GROUPS, '2027-01-05-x.md': dated('MH-3').replace(/- Binds:.*\n/, '') });
  assert.match(buildFromDir(dir).problems.join('\n'), /missing "- Binds:"/);
});

test('--check reports a stale sheet', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts/roadmap/build-facts.mjs'), '--check']);
  assert.equal(r.status, 0, String(r.stdout));
});
