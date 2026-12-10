// A reader of the Prisma schema (prisma/schema/*.prisma): models, their fields with the
// database column name, the native type and relations, and the `///` doc tags above
// each model. Written for granivan in Step 0c after the shape of inflect-compliance
// tests/helpers/prisma-schema-models.ts (models, fields, dbColumn from @map, tableName
// from @@map, relations), which this session could not read; nothing was copied. Takes
// text, so a guard can read a planted schema exactly as it reads the real one. Step 0c2
// added block indexes (@@index, @@unique, @@id, with their field order) and @unique.
import { readRepoFile, repoFiles } from './repo-files.ts';

export interface SchemaField {
  readonly name: string;
  /** The Prisma type without ? or []: String, BigInt, Decimal, Float, a model name … */
  readonly type: string;
  readonly optional: boolean;
  readonly list: boolean;
  readonly isId: boolean;
  /** The column name: @map("…") or the field name. */
  readonly dbColumn: string;
  /** The @db.* native type, e.g. 'Uuid', 'Timestamptz', 'Decimal'; null when none. */
  readonly nativeType: string | null;
  /** True when the field carries @relation or its type is another model. */
  readonly isRelation: boolean;
  /** For a relation field, the scalar fields it names in @relation(fields: [...]). */
  readonly relationFields: readonly string[];
  /** True when the field carries @unique. */
  readonly isUnique: boolean;
}

/** An @@index, @@unique or @@id, with its fields in order (field names, not columns). */
export interface SchemaIndex {
  readonly kind: 'index' | 'unique' | 'id';
  readonly fields: readonly string[];
}

export interface SchemaModel {
  readonly name: string;
  readonly tableName: string;
  readonly docTags: readonly string[];
  readonly fields: readonly SchemaField[];
  readonly indexes: readonly SchemaIndex[];
  readonly file: string;
}

const MODEL_RE = /^model\s+([A-Za-z][A-Za-z0-9_]*)\s*\{\s*$/;

/** The number of `model X {` lines: the denominator a guard compares its parse with. */
export function countModelLines(text: string): number {
  return text.split(/\r?\n/).filter((l) => MODEL_RE.test(l.trim())).length;
}

export function parseSchemaModels(text: string, file = '<text>'): SchemaModel[] {
  const lines = text.split(/\r?\n/);
  const raw: { name: string; docTags: string[]; body: string[] }[] = [];
  let doc: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] as string).trim();
    if (line.startsWith('///')) {
      doc.push(line.slice(3).trim());
      continue;
    }
    const m = MODEL_RE.exec(line);
    if (m !== null) {
      const body: string[] = [];
      for (i++; i < lines.length && (lines[i] as string).trim() !== '}'; i++) body.push((lines[i] as string).trim());
      raw.push({ name: m[1] as string, docTags: doc.filter((d) => d.startsWith('@')), body });
    }
    doc = [];
  }
  const modelNames = new Set(raw.map((r) => r.name));
  return raw.map((r) => {
    let tableName = r.name;
    const fields: SchemaField[] = [];
    const indexes: SchemaIndex[] = [];
    for (const line of r.body) {
      if (line === '' || line.startsWith('//')) continue;
      if (line.startsWith('@@')) {
        const map = /^@@map\("([^"]+)"\)/.exec(line);
        if (map !== null) tableName = map[1] as string;
        const block = /^@@(index|unique|id)\(\s*(?:fields:\s*)?\[([^\]]*)\]/.exec(line);
        if (block !== null) {
          indexes.push({
            kind: block[1] as SchemaIndex['kind'],
            fields: (block[2] as string).split(',').map((x) => x.trim().replace(/\(.*$/, '')).filter(Boolean),
          });
        }
        continue;
      }
      const f = /^([A-Za-z][A-Za-z0-9_]*)\s+([A-Za-z][A-Za-z0-9_]*)(\[\])?(\?)?(.*)$/.exec(line);
      if (f === null) continue;
      const attrs = f[5] ?? '';
      const type = f[2] as string;
      const relation = /@relation\(([^)]*)\)/.exec(attrs);
      fields.push({
        name: f[1] as string,
        type,
        list: f[3] !== undefined,
        optional: f[4] !== undefined,
        isId: /(^|\s)@id(\s|$|\()/.test(attrs),
        dbColumn: /@map\("([^"]+)"\)/.exec(attrs)?.[1] ?? (f[1] as string),
        nativeType: /@db\.([A-Za-z]+)/.exec(attrs)?.[1] ?? null,
        isRelation: relation !== null || modelNames.has(type),
        isUnique: /(^|\s)@unique(\s|$|\()/.test(attrs),
        relationFields: relation === null ? [] : (/fields:\s*\[([^\]]*)\]/.exec(relation[1] ?? '')?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean),
      });
    }
    return { name: r.name, tableName, docTags: r.docTags, fields, indexes, file };
  });
}

/** Every model of prisma/schema/*.prisma, read through the git population. */
export function repoSchemaModels(): SchemaModel[] {
  return repoFiles()
    .filter((f) => /^prisma\/schema\/[^/]+\.prisma$/.test(f))
    .flatMap((f) => parseSchemaModels(readRepoFile(f), f));
}
