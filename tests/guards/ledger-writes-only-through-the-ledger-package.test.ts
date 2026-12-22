// Step 0d item 8 (one writer seam; G25, G35, G36): no file outside packages/ledger/ and the
// Python ledger client of Step 0d2 names a ledger table or write function in a write.
// The classifier (tests/guards/lib/ledger-writes.ts) reads SQL by statement, TypeScript
// through its AST, Python strings by a tokenizer, and fails closed on what it cannot
// classify. There is no allowlist; the 0d migration's own definitions are allowed in that
// one file only.
//
// Known limit: a table name built at run time from pieces carries no guarded token and is
// invisible here (and a bare name in a string is treated as a name, not a write). The
// role grants are the real barrier: no application role can write either table.
//
// The plants below are assembled at run time, so this file itself names no guarded object.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, repoFiles } from '../helpers/repo-files.ts';
import { isScanned, LEDGER_FUNCTION_REPLACEMENTS, ledgerWriteViolations, type Violation } from './lib/ledger-writes.ts';

const RECORD = ['ledger', 'record'].join('_');
const STATUS = ['ledger', 'status'].join('_');
const APPEND = ['ledger', 'append'].join('_');
const STATUS_WRITE = [STATUS, 'write'].join('_');
const DELEGATE = ['ledger', 'Record'].join('');
const MIGRATION = `prisma/migrations/20261210200000_${['ledger', 'core'].join('_')}/migration.sql`;

const population = repoFiles().filter(isScanned);
const real = new Map(population.map((f) => [f, readFileSync(join(REPO_ROOT, f), 'utf8')]));

const show = (vs: readonly Violation[]) => vs.map((v) => `${v.file}:${v.line} ${v.why}`);

test('the population is read from git, is not empty, and holds the seam\'s own files', () => {
  expect(population.length).toBeGreaterThan(100);
  for (const f of [MIGRATION, 'prisma/schema/ledger.prisma', 'packages/ledger/src/append.ts']) expect(population).toContain(f);
});

test('the real repository has no ledger write outside the seams', () => {
  expect(show(ledgerWriteViolations(real))).toEqual([]);
});

test('with the packages/ledger exclusion removed, the classifier reaches the seam: append.ts and the sealer\'s status writes', () => {
  const files = new Set(ledgerWriteViolations(real, ['py/core/src/granivan_core/ledger/']).map((v) => v.file));
  expect(files).toContain('packages/ledger/src/append.ts');
  expect(files).toContain('packages/ledger/src/sealer/db-port.ts');
});

test('with the Python ledger exclusion removed, the classifier reaches the Python seam (Step 0d2)', () => {
  const files = new Set(ledgerWriteViolations(real, ['packages/ledger/']).map((v) => v.file));
  expect(files).toContain('py/core/src/granivan_core/ledger/append.py');
  expect(files).toContain('py/core/src/granivan_core/ledger/sealer/db_port.py');
  expect(files).toContain('py/core/src/granivan_core/ledger/status.py');
});

/** The real repository plus one planted file. */
const withPlant = (file: string, text: string) => ledgerWriteViolations(new Map([...real, [file, text]])).filter((v) => v.file === file);

test.each([
  ['(a) an INSERT string in a service', 'services/executor/src/x.ts', `export const q = 'INSERT INTO ${RECORD} (seq) VALUES (1)';`],
  ['(b) a Prisma create on the delegate', 'services/executor/src/x.ts', `export const f = (tx: any) => tx.${DELEGATE}.create({ data: {} });`],
  ['(c) a verb interpolated into SQL', 'services/executor/src/x.ts', 'export const f = (verb: string) => `${verb} INTO ' + RECORD + ' VALUES (1)`;'],
  ['(d) a Python call of the append function', 'py/collector/x.py', `Q = "SELECT * FROM ${APPEND}(%s, %s)"\n`],
  ['(d) the testing package is not the seam (Step 0d2)', 'py/core/src/granivan_core/testing/x.py', `Q = "SELECT * FROM public.${APPEND}($1::text)"\n`],
  ['(e) a migration UPDATE outside the write function', 'prisma/migrations/20990101000000_x/migration.sql', `UPDATE ${STATUS} SET failure_code = NULL;`],
  ['(f) a trigger disabled in a migration', 'prisma/migrations/20990101000000_x/migration.sql', `ALTER TABLE ${RECORD} DISABLE TRIGGER ALL;`],
  ['(g) EXECUTE granted to a sixth role', 'prisma/migrations/20990101000000_x/migration.sql', `GRANT EXECUTE ON FUNCTION public.${APPEND}(text) TO backtest;`],
  ['(h) INSERT granted on the table', 'prisma/migrations/20990101000000_x/migration.sql', `GRANT INSERT ON public.${RECORD} TO worker;`],
  ['(i) the function made SECURITY INVOKER', 'prisma/migrations/20990101000000_x/migration.sql', `ALTER FUNCTION public.${APPEND}(text) SECURITY INVOKER;`],
  ['(i) the function given to worker', 'prisma/migrations/20990101000000_x/migration.sql', `ALTER FUNCTION public.${APPEND}(text) OWNER TO worker;`],
  ['(j) the status writer dropped', 'prisma/migrations/20990101000000_x/migration.sql', `DROP FUNCTION public.${STATUS_WRITE}(text);`],
  ['(k) the append function replaced in a second migration', 'prisma/migrations/20990101000000_x/migration.sql', `CREATE OR REPLACE FUNCTION public.${APPEND}() RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;`],
  ['(l) the table given to worker', 'prisma/migrations/20990101000000_x/migration.sql', `ALTER TABLE ${RECORD} OWNER TO worker;`],
  ['(m) a table copied from the ledger', 'prisma/migrations/20990101000000_x/migration.sql', `CREATE TABLE x AS SELECT * FROM ${RECORD};`],
  ['(n) a second model mapped to the ledger table', 'prisma/schema/x.prisma', `model Copy {\n  id Int @id\n  @@map("${RECORD}")\n}\n`],
  ['(o) psql in a shell script', 'scripts/db/x.sh', `psql -c "INSERT INTO ${RECORD} VALUES (1)"\n`],
  ['(o) a workflow step', '.github/workflows/x.yml', `steps:\n  - run: echo ${STATUS}\n`],
  ['a write hidden in a DO block', 'prisma/migrations/20990101000000_x/migration.sql', `DO $$ BEGIN EXECUTE 'DELETE FROM ${RECORD}'; END $$;`],
  ['a data-modifying CTE', 'services/executor/src/x.ts', `export const q = 'WITH d AS (DELETE FROM ${RECORD} RETURNING 1) SELECT 1';`],
  ['a delegate reached by name', 'services/executor/src/x.ts', `export const f = (tx: any) => tx['${DELEGATE}'].findMany({ take: 1 });`],
  ['an f-string', 'py/collector/x.py', `Q = f"INSERT INTO {t} SELECT * FROM ${RECORD}"\n`],
  ['a view over the ledger table alone (automatically updatable)', 'prisma/migrations/20990101000000_x/migration.sql', `CREATE VIEW v AS SELECT r.chain_id, r.seq FROM public.${RECORD} r;`],
  ['a materialized view of the ledger', 'prisma/migrations/20990101000000_x/migration.sql', `CREATE MATERIALIZED VIEW v AS SELECT r.seq FROM public.${RECORD} r JOIN public.account a ON a.account_id = r.chain_id;`],
  ['a view that calls the append function', 'prisma/migrations/20990101000000_x/migration.sql', `CREATE VIEW v AS SELECT ${APPEND}(r.type) FROM public.${RECORD} r JOIN public.account a ON a.account_id = r.chain_id;`],
  ['a file TypeScript cannot parse', 'services/executor/src/x.ts', `export const q = 'SELECT 1 FROM ${RECORD}' +;`],
])('%s is flagged', (_name, file, text) => {
  expect(withPlant(file, text).length).toBeGreaterThan(0);
});

test('(p) a second directory ending _ledger_core is flagged', () => {
  const twice = new Map([...real, [MIGRATION.replace('20261210200000', '20990101000000'), real.get(MIGRATION) as string]]);
  expect(show(ledgerWriteViolations(twice)).some((v) => v.includes('exactly one migration directory'))).toBe(true);
});

test.each([
  ['a read', 'services/executor/src/x.ts', `export const q = 'SELECT r.seq FROM public.${RECORD} r WHERE r.chain_id = $1';`],
  ['a read grant in a later migration', 'prisma/migrations/20990101000000_x/migration.sql', `GRANT SELECT ON public.${RECORD} TO backtest;`],
  ['a comment', 'prisma/migrations/20990101000000_x/migration.sql', `COMMENT ON TABLE public.${RECORD} IS 'the chain';`],
  ['an index', 'prisma/migrations/20990101000000_x/migration.sql', `CREATE INDEX x ON public.${RECORD} (written_at);`],
  ['the writable verdict call', 'services/executor/src/x.ts', `export const q = 'SELECT * FROM public.ledger_writable($1, $2, 1000, 1000)';`],
  ['a delegate read', 'services/executor/src/x.ts', `export const f = (tx: any) => tx.${DELEGATE}.findMany({ take: 1 });`],
  ['a bare name in a manifest', 'packages/db/src/x.ts', `export const t = '${RECORD}';`],
  ['a joined read-only view (Step 1h, the desk projections)', 'prisma/migrations/20990101000000_x/migration.sql', `CREATE VIEW v AS SELECT r.chain_id, r.seq FROM public.${RECORD} r JOIN public.account a ON a.account_id = r.chain_id;`],
  ['a write under packages/ledger/', 'packages/ledger/src/x.ts', `export const q = 'INSERT INTO ${RECORD} VALUES (1)';`],
])('%s is not flagged', (_name, file, text) => {
  expect(show(withPlant(file, text))).toEqual([]);
});

test('the 0d migration itself passes; the same text under another name does not', () => {
  const text = real.get(MIGRATION) as string;
  expect(show(ledgerWriteViolations(real).filter((v) => v.file === MIGRATION))).toEqual([]);
  const moved = new Map([...real].filter(([f]) => f !== MIGRATION));
  moved.set('prisma/migrations/20990101000000_moved/migration.sql', text);
  expect(ledgerWriteViolations(moved).filter((v) => v.file.includes('_moved')).length).toBeGreaterThan(0);
});

test('a named function replacement passes; the same text under another name, a missing one, or a table write in it does not', () => {
  const name = `prisma/migrations/${LEDGER_FUNCTION_REPLACEMENTS[0]}/migration.sql`;
  const text = real.get(name) as string;
  expect(show(ledgerWriteViolations(real).filter((v) => v.file === name))).toEqual([]);
  const moved = new Map([...real].filter(([f]) => f !== name));
  moved.set('prisma/migrations/20990101000000_moved/migration.sql', text);
  const v = show(ledgerWriteViolations(moved));
  expect(v.some((x) => x.includes('_moved'))).toBe(true);
  expect(v.some((x) => x.includes('a named ledger function replacement is missing'))).toBe(true);
  const widened = new Map([...real, [name, `${text}\nDELETE FROM public.${RECORD};\n`]]);
  expect(show(ledgerWriteViolations(widened)).some((x) => x.startsWith(name))).toBe(true);
});
