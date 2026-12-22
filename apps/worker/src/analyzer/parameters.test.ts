// The worker's reader of the skeleton parameter file (Step 1c item 2): the same file and the
// same refusals as py/quant's (evals/analyzer/parameters.json, which
// py/quant/tests/test_parameters.py runs too), and the same pin for the committed file.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { canonicalJsonText, codeOf, parseJson } from '@granivan/core';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { SKELETON_PARAMETERS_FILE } from '../../../../tests/helpers/cycle.ts';
import { loadSkeleton, skeletonFromDocument } from './parameters.ts';

interface Case {
  readonly name: string;
  readonly path: string[];
  readonly value: unknown;
  readonly also?: { path: string[]; value: unknown };
}
const VECTORS = parseJson(readFileSync(path.join(REPO_ROOT, 'evals/analyzer/parameters.json'), 'utf8')) as { committed_pin: unknown; refused: Case[]; accepted: Case[] };
const DOC = parseJson(readFileSync(SKELETON_PARAMETERS_FILE, 'utf8')) as Record<string, unknown>;

function edited(c: Case): unknown {
  const doc = parseJson(canonicalJsonText(DOC)) as Record<string, unknown>;
  for (const { path: p, value } of [{ path: c.path, value: c.value }, ...(c.also === undefined ? [] : [c.also])]) {
    let node = doc as Record<string, unknown>;
    for (const k of p.slice(0, -1)) node = node[k] as Record<string, unknown>;
    node[p[p.length - 1] as string] = value;
  }
  return doc;
}

test('the committed file is marked skeleton only and pins as py/quant pins it', () => {
  expect(DOC['skeleton_only']).toBe(true);
  const s = loadSkeleton(SKELETON_PARAMETERS_FILE);
  expect(s.pin).toEqual(VECTORS.committed_pin);
  expect([s.daysToExpiryMin, s.daysToExpiryMax, s.creditMin.text(), s.widthMax.text()]).toEqual([2, 7, '0.05', '5.00']);
});

test.each(VECTORS.refused.map((c) => [c.name, c] as const))('refused: %s', (_n, c) => {
  let code = 'accepted';
  try {
    skeletonFromDocument(edited(c));
  } catch (err) {
    code = codeOf(err) ?? String(err);
  }
  expect(code).toBe('STRATEGY_PARAMETERS_INVALID');
});

test.each(VECTORS.accepted.map((c) => [c.name, c] as const))('accepted: %s', (_n, c) => {
  expect(skeletonFromDocument(edited(c)).pin.name).toBe('spy-put-credit-skeleton');
});

test('reformatting keeps the pin; a changed value changes it', () => {
  const a = skeletonFromDocument(DOC);
  const b = skeletonFromDocument(parseJson(JSON.stringify(DOC, null, 7)));
  expect(b.pin).toEqual(a.pin);
  const c = skeletonFromDocument(edited({ name: 'x', path: ['rules_twin', 'credit_min'], value: { currency: 'USD', price: '0.06' } }));
  expect(c.pin.version).not.toBe(a.pin.version);
  expect(c.pin.parameters_hash).not.toBe(a.pin.parameters_hash);
});

test('a missing or unparsable file is refused', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'granivan-params-'));
  expect(() => loadSkeleton(path.join(dir, 'absent.json'))).toThrow(expect.objectContaining({ code: 'STRATEGY_PARAMETERS_INVALID' }));
  writeFileSync(path.join(dir, 'bad.json'), '{not json');
  expect(() => loadSkeleton(path.join(dir, 'bad.json'))).toThrow(expect.objectContaining({ code: 'STRATEGY_PARAMETERS_INVALID' }));
});
