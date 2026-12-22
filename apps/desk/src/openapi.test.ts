// OpenAPI 3.1 from the Zod schemas (Step 1h item 1; OD-36): the committed apps/desk/openapi.json
// is what the generator writes (CI fails on drift here, in test-ts, and in schema-drift's
// `npm run openapi:check`), every /api/v1 endpoint is in it, and no schema in it admits a
// JSON number (G1: money, prices, quantities and sequences are strings).
import { readFileSync } from 'node:fs';
import { REPO_ROOT } from '../../../tests/helpers/repo-files.ts';
import { API_PREFIX, ENDPOINTS } from './contract.ts';
import { openApiDocument, openApiText } from './openapi.ts';

const committed = (): string => readFileSync(`${REPO_ROOT}/apps/desk/openapi.json`, 'utf8');

test('the committed OpenAPI file is the generated one', () => {
  expect(committed()).toBe(openApiText());
});

test('it is OpenAPI 3.1 and names every endpoint, the stream included', () => {
  const doc = openApiDocument() as { openapi: string; paths: Record<string, Record<string, unknown>> };
  expect(doc.openapi).toBe('3.1.0');
  expect(Object.keys(doc.paths).sort()).toEqual([...ENDPOINTS.map((e) => `${API_PREFIX}${e.path}`), `${API_PREFIX}/stream`].sort());
  for (const e of ENDPOINTS) expect(Object.keys(doc.paths[`${API_PREFIX}${e.path}`] ?? {})).toEqual([e.method]);
});

/** Every `type` a schema names, anywhere in the document. */
function types(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(types);
  if (typeof v !== 'object' || v === null) return [];
  // A property named `type` (LedgerEvent's) is a schema, not a type keyword: walk into it.
  return Object.entries(v).flatMap(([k, x]) => (k === 'type' && typeof x === 'string' ? [x] : k === 'type' && Array.isArray(x) ? (x as string[]) : types(x)));
}

test('no schema admits a JSON number', () => {
  const t = new Set(types(openApiDocument()));
  expect(t.has('number')).toBe(false);
  expect(t.has('integer')).toBe(false);
  expect([...t].sort()).toEqual(['array', 'boolean', 'null', 'object', 'string']);
});
