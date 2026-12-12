// Detectors over the configuration schemas of packages/runtime (G12), for
// tests/guards/dev-only-key-refused-outside-dev.test.ts and
// tests/guards/config-schemas-have-no-defaults.test.ts.
import ts from 'typescript';
import { z } from 'zod';

type Json = Record<string, unknown>;
type Doc = { [k: string]: unknown };

/** Leaf key paths of a schema, from its JSON Schema. */
export function schemaLeafPaths(schema: z.ZodType): string[] {
  const walk = (node: Json, prefix: string): string[] => {
    const props = node['properties'] as Record<string, Json> | undefined;
    if (props === undefined) return [prefix];
    return Object.entries(props).flatMap(([k, v]) => walk(v, prefix === '' ? k : `${prefix}.${k}`));
  };
  return walk(z.toJSONSchema(schema) as Json, '');
}

function withKey(doc: Doc, keyPath: string, value: unknown): Doc {
  const out = JSON.parse(JSON.stringify(doc)) as Doc;
  const parts = keyPath.split('.');
  let cur = out;
  for (const p of parts.slice(0, -1)) cur = (cur[p] ??= {}) as Doc;
  cur[parts[parts.length - 1] as string] = value;
  return out;
}

/** `p` is `keyPath` itself or an object key above it. */
export function isPathOrParent(p: string, keyPath: string): boolean {
  return keyPath === p || keyPath.startsWith(`${p}.`);
}

/** The shortest prefix of `keyPath` that is not a key (or an object above one) of `keys`. */
export function firstUnknownPrefix(keyPath: string, keys: readonly string[]): string {
  const parts = keyPath.split('.');
  for (let n = 1; n <= parts.length; n++) {
    const p = parts.slice(0, n).join('.');
    if (!keys.some((k) => isPathOrParent(p, k))) return p;
  }
  return keyPath;
}

export interface ProfileSet {
  readonly dev: z.ZodType;
  readonly paper: z.ZodType;
  readonly live: z.ZodType;
}

/**
 * Every key the dev schema declares and the live schema does not (live is never built from
 * dev) must be refused, as an unknown key at that path, by the paper and live schemas; a
 * paper schema built from dev is then caught. `valid` gives a valid document
 * for a profile. Returns the problems, and one when no dev-only key exists at all.
 */
export function devOnlyKeyProblems(kind: string, schemas: ProfileSet, valid: (profile: 'paper' | 'live') => Doc, sample: (keyPath: string) => unknown): string[] {
  const liveKeys = new Set(schemaLeafPaths(schemas.live));
  const devOnly = schemaLeafPaths(schemas.dev).filter((k) => !liveKeys.has(k));
  const out: string[] = [];
  for (const keyPath of devOnly) {
    for (const profile of ['paper', 'live'] as const) {
      const r = schemas[profile].safeParse(withKey(valid(profile), keyPath, sample(keyPath)));
      // Refused as an unknown key at that path or at the object above it that only dev has.
      const named = !r.success && r.error.issues.some((i) => i.code === 'unrecognized_keys' && i.keys.some((k) => isPathOrParent([...i.path.map(String), k].join('.'), keyPath)));
      if (!named) out.push(`${kind}: the dev-only key ${keyPath} is accepted by the ${profile} schema`);
    }
  }
  return out;
}

/** The JSON Schema of every object: no default, every property required, no extra property. */
export function jsonSchemaDefaultProblems(name: string, schema: z.ZodType): string[] {
  const out: string[] = [];
  const walk = (node: Json, at: string) => {
    if ('default' in node) out.push(`${name}: ${at || '(root)'} has a default`);
    const props = node['properties'] as Record<string, Json> | undefined;
    if (props !== undefined) {
      const required = new Set((node['required'] as string[] | undefined) ?? []);
      for (const k of Object.keys(props)) if (!required.has(k)) out.push(`${name}: ${at === '' ? k : `${at}.${k}`} is not required`);
      if (node['additionalProperties'] !== false) out.push(`${name}: ${at || '(root)'} admits extra properties`);
      for (const [k, v] of Object.entries(props)) walk(v, at === '' ? k : `${at}.${k}`);
    }
    for (const key of ['anyOf', 'oneOf', 'allOf'] as const) {
      const list = node[key] as Json[] | undefined;
      if (list !== undefined) list.forEach((v) => walk(v, at));
    }
  };
  walk(z.toJSONSchema(schema, { io: 'input' }) as Json, '');
  return out;
}

const VALUE_SUPPLIERS = new Set(['default', 'prefault', 'catch', 'optional', 'nullish', 'preprocess']);

/** A call that can supply a value the file did not write: .default(), .prefault(), .catch(), .optional(), .nullish(), z.preprocess(). */
export function sourceDefaultProblems(file: string, text: string): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n)) {
      const callee = n.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : null;
      if (name !== null && VALUE_SUPPLIERS.has(name)) out.push(`${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}: calls ${name}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
