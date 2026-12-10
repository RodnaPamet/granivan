// Two static rules over the migration files (Step 0c2), read through the statement
// splitter of scripts/db/lib/migration-sql.ts:
//
// - Enum members are append-only (item 2): replaying CREATE TYPE … AS ENUM and ALTER
//   TYPE … ADD VALUE in file order, a value is only ever appended; BEFORE/AFTER, RENAME
//   VALUE, a renamed or dropped enum type fail, and so does enum DDL built at run time.
//   The replayed lists must equal the Prisma schema's enums, in order. Adapted from
//   inflect-compliance tests/guardrails/enum-member-order-matches-migrations.test.ts.
// - Every file runs in one transaction: granivan's runner wraps each file in one
//   (OD-94), and a file that commits on its own, or runs a statement that cannot run in
//   a transaction, can half-apply with no history row. The static half of "a failed
//   migration".
import { classifyStatement, splitSqlStatements } from '../../../scripts/db/lib/migration-sql.ts';
import type { SchemaEnum } from '../../../scripts/db/lib/prisma-enums.ts';

export interface MigrationText {
  readonly name: string;
  readonly sql: string;
}

const IDENT = String.raw`(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_$]*)`;
const QNAME = String.raw`(${IDENT}(?:\.${IDENT})?)`;
const unquote = (s: string): string => (s.startsWith('"') ? s.slice(1, -1) : s.toLowerCase());

/** The enum's name in the public schema, or null when another schema qualifies it. */
function publicName(q: string): string | null {
  const parts = q.match(new RegExp(IDENT, 'g')) ?? [];
  if (parts.length === 2) return unquote(parts[0] as string) === 'public' ? unquote(parts[1] as string) : null;
  return unquote(parts[0] as string);
}

const literals = (s: string): string[] => [...s.matchAll(/'((?:[^']|'')*)'/g)].map((m) => (m[1] as string).replace(/''/g, "'"));

export interface EnumReplay {
  readonly enums: SchemaEnum[];
  readonly problems: string[];
  readonly statements: number;
}

export function replayEnums(files: readonly MigrationText[]): EnumReplay {
  const enums = new Map<string, string[]>();
  const problems: string[] = [];
  let statements = 0;
  for (const f of files) {
    for (const s of splitSqlStatements(f.sql)) {
      statements++;
      const at = `${f.name}:${s.line}`;
      const t = s.text;
      let m: RegExpExecArray | null;
      if (/^DO\b/i.test(t)) {
        // A DO block is read through the statements of its body.
      } else if (/\bEXECUTE\b/i.test(t) && /\b(ALTER\s+TYPE|AS\s+ENUM|DROP\s+TYPE)\b/i.test(t)) {
        problems.push(`${at}: ENUM_DDL_UNREADABLE enum DDL built at run time`);
      } else if ((m = new RegExp(`^CREATE\\s+TYPE\\s+${QNAME}\\s+AS\\s+ENUM\\s*\\(([\\s\\S]*)\\)$`, 'i').exec(t)) !== null) {
        const name = publicName(m[1] as string);
        if (name === null) continue;
        if (enums.has(name)) problems.push(`${at}: ENUM_TYPE_DROPPED ${name} is created a second time`);
        enums.set(name, literals(m[2] as string));
      } else if ((m = new RegExp(`^ALTER\\s+TYPE\\s+${QNAME}\\s+ADD\\s+VALUE\\s+(IF\\s+NOT\\s+EXISTS\\s+)?'((?:[^']|'')*)'(.*)$`, 'i').exec(t)) !== null) {
        const name = publicName(m[1] as string);
        if (name === null) continue;
        const value = (m[3] as string).replace(/''/g, "'");
        const list = enums.get(name) ?? [];
        if (/\b(BEFORE|AFTER)\b/i.test(m[4] as string)) problems.push(`${at}: ENUM_INSERTED_OUT_OF_ORDER ${name} '${value}'`);
        else if (!(m[2] !== undefined && list.includes(value))) list.push(value);
        enums.set(name, list);
      } else if ((m = new RegExp(`^ALTER\\s+TYPE\\s+${QNAME}\\s+RENAME\\s+VALUE\\b`, 'i').exec(t)) !== null) {
        if (publicName(m[1] as string) !== null) problems.push(`${at}: ENUM_VALUE_RENAMED ${publicName(m[1] as string)}`);
      } else if ((m = new RegExp(`^ALTER\\s+TYPE\\s+${QNAME}\\s+RENAME\\s+TO\\b`, 'i').exec(t)) !== null) {
        const name = publicName(m[1] as string);
        if (name !== null && enums.has(name)) problems.push(`${at}: ENUM_TYPE_RENAMED ${name}`);
      } else if ((m = new RegExp(`^DROP\\s+TYPE\\s+(?:IF\\s+EXISTS\\s+)?${QNAME}`, 'i').exec(t)) !== null) {
        const name = publicName(m[1] as string);
        if (name !== null && enums.has(name)) {
          problems.push(`${at}: ENUM_TYPE_DROPPED ${name}`);
          enums.delete(name);
        }
      }
    }
  }
  return { enums: [...enums].map(([name, members]) => ({ name, members })), problems, statements };
}

/** The replayed enums against the schema's, by type and in order. */
export function enumSchemaProblems(replayed: readonly SchemaEnum[], schema: readonly SchemaEnum[]): string[] {
  const out: string[] = [];
  const s = new Map(schema.map((e) => [e.name, e.members]));
  for (const e of replayed) {
    const want = s.get(e.name);
    if (want === undefined) out.push(`enum ${e.name}: in the migrations, not in the schema`);
    else if (JSON.stringify(want) !== JSON.stringify(e.members)) out.push(`enum ${e.name}: migrations [${e.members.join(',')}] schema [${want.join(',')}]`);
  }
  for (const name of s.keys()) if (!replayed.some((e) => e.name === name)) out.push(`enum ${name}: in the schema, not in the migrations`);
  return out;
}

/** Statements that end the runner's transaction or cannot run inside one. */
export function transactionProblems(files: readonly MigrationText[]): string[] {
  const out: string[] = [];
  for (const f of files) {
    for (const s of splitSqlStatements(f.sql)) {
      const kind = classifyStatement(s);
      if (kind === 'transaction-control') out.push(`${f.name}:${s.line}: MIGRATION_TRANSACTION_CONTROL ${s.text.slice(0, 40)}`);
      if (kind === 'not-transactional') out.push(`${f.name}:${s.line}: MIGRATION_NOT_TRANSACTIONAL ${s.text.slice(0, 40)}`);
    }
  }
  return out;
}
