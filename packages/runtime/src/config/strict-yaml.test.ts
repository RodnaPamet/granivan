// T-YAML-1 and T-YAML-2 (Step 0e, spec 2.4.2): every evals/config/vectors.json `yaml`
// case, and no refusal carries the text of the line it names.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { GranivanError } from '@granivan/core';
import { ConfigRefusal } from './refusal.ts';
import { parseStrictYaml } from './strict-yaml.ts';

interface YamlVector {
  readonly name: string;
  readonly text: string;
  readonly expected?: unknown;
  readonly refused?: string;
  readonly line?: number;
}

const vectors = (
  JSON.parse(readFileSync(path.join(__dirname, '../../../../evals/config/vectors.json'), 'utf8')) as { yaml: YamlVector[] }
).yaml;

test('the vectors hold accepted and refused cases', () => {
  expect(vectors.filter((v) => v.expected !== undefined).length).toBeGreaterThan(2);
  expect(vectors.filter((v) => v.refused !== undefined).length).toBeGreaterThan(30);
});

test.each(vectors.map((v) => [v.name, v] as const))('%s', (_name, v) => {
  if (v.expected !== undefined) {
    expect(parseStrictYaml(v.text, 'v.yaml')).toEqual(v.expected);
    return;
  }
  let err: unknown;
  try {
    parseStrictYaml(v.text, 'v.yaml');
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(ConfigRefusal);
  expect((err as GranivanError).code).toBe(v.refused);
  expect((err as GranivanError).message).toMatch(/^CONFIG_REFUSED: v\.yaml: line \d+: not in the configuration subset$/);
  if (v.line !== undefined) expect((err as ConfigRefusal).fields.line).toBe(v.line);
});

const PLANTED = 'planted-0e-a7f3c9e1d5b2';

test.each([
  ['a duplicate key', `a: "${PLANTED}"\na: "${PLANTED}"\n`],
  ['a bad indent', `a:\n  b: "${PLANTED}"\n c: 2\n`],
  ['an unterminated quote', `a: "${PLANTED}\n`],
  ['a bare word', `a: ${PLANTED}\n`],
  ['a single-quoted value', `a: '${PLANTED}'\n`],
  ['a TAB beside the value', `a: "${PLANTED}\t"\n`],
])('T-YAML-2: %s refuses without the planted value', (_name, text) => {
  expect(() => parseStrictYaml(text, 'v.yaml')).toThrow(ConfigRefusal);
  try {
    parseStrictYaml(text, 'v.yaml');
  } catch (e) {
    expect(String(e)).not.toContain(PLANTED);
    expect(JSON.stringify(e)).not.toContain(PLANTED);
  }
});
