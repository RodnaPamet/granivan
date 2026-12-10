// G12: no configuration key gets a value the file did not write. Two checks, because a
// JSON Schema walk does not see .prefault(), .catch() or z.preprocess(): every profile
// schema's JSON Schema has no default, every property required and no extra property;
// and no schema module calls default, prefault, catch, optional, nullish or preprocess.
import { z } from 'zod';
import { SCHEMAS_BY_KIND } from '../../packages/runtime/src/config/schemas/index.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { jsonSchemaDefaultProblems, sourceDefaultProblems } from './lib/config-schema-rules.ts';

const schemaFiles = repoFiles().filter((f) => f.startsWith('packages/runtime/src/config/schemas/') && f.endsWith('.ts') && !f.endsWith('.test.ts'));

test('every profile schema of every kind', () => {
  const all = Object.entries(SCHEMAS_BY_KIND).flatMap(([k, set]) => Object.entries(set).map(([p, s]) => [`${k}/${p}`, s as z.ZodType] as const));
  expect(all).toHaveLength(15);
  expect(all.flatMap(([name, s]) => jsonSchemaDefaultProblems(name, s))).toEqual([]);
});

test('every schema module', () => {
  expect(schemaFiles.length).toBeGreaterThanOrEqual(6);
  expect(schemaFiles.flatMap((f) => sourceDefaultProblems(f, readRepoFile(f)))).toEqual([]);
});

test('a planted schema: the JSON Schema walk sees .default() and .optional()', () => {
  const planted = z.strictObject({ a: z.int().default(1), b: z.int().optional(), c: z.int().prefault(1), d: z.preprocess((v) => v ?? 1, z.int()) });
  const problems = jsonSchemaDefaultProblems('planted', planted);
  expect(problems).toEqual(expect.arrayContaining(['planted: a has a default', 'planted: b is not required']));
});

test('a planted module: the source check sees every value supplier', () => {
  const text = "const s = z.strictObject({ a: z.int().default(1), b: z.int().optional(), c: z.int().prefault(1), d: z.preprocess((v) => v, z.int()), e: z.int().catch(0), f: z.int().nullish() });";
  expect(sourceDefaultProblems('packages/runtime/src/config/schemas/x.ts', text).map((p) => p.replace(/^.*: calls /, ''))).toEqual(['default', 'optional', 'prefault', 'preprocess', 'catch', 'nullish']);
});
