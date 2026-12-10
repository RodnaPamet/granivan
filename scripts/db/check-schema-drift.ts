// node scripts/db/check-schema-drift.ts --binding paper|live --host <h> --port <p>
//     [--database <name>] --superuser <name> --superuser-password-file <path>
//     [--schema <dir>]
//
// One database built by granivan's runner (OD-94) against the Prisma schema (Step 0c2,
// item 1): `prisma migrate diff --from-config-datasource --to-schema` (no shadow database)
// must print an empty migration, and the database's enums must list the schema's members
// in the schema's order (Prisma's diff ignores enum order). Run on a fresh database
// (built from the migrations alone) and on an upgraded one (base, then head). Ported
// from inflect-compliance scripts/check-fresh-db-schema-drift.mjs. --schema is for
// planted tests only.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EXIT } from './lib/check-target.ts';
import { enumOrderProblems, schemaEnums, type SchemaEnum } from './lib/prisma-enums.ts';
import { DIFF_CONFIG, PRISMA_CLI, SCHEMA_DIR } from './lib/paths.ts';
import { main, runDatabaseCheck } from './lib/run-check.ts';

main((argv) =>
  runDatabaseCheck(
    argv,
    ['schema'],
    (v) => `schema=${resolve(v.get('schema') ?? SCHEMA_DIR)}`,
    async ({ target, values, role, conn, say }) => {
      const schemaDir = resolve(values.get('schema') ?? SCHEMA_DIR);
      const tables = (
        await conn.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'`)
      ).rows[0]?.n;
      say(`scope schemas=public tables=${tables}`);
      if (tables === 0) {
        say('MIGRATION_SCOPE_EMPTY: no table in public');
        return EXIT.UNAVAILABLE;
      }
      const url = `postgresql://${role.name}:${encodeURIComponent(role.password)}@${target.host}:${target.port}/${target.database}`;
      const engine = process.env['PRISMA_SCHEMA_ENGINE_BINARY'];
      if (engine === undefined || engine === '') {
        say('MIGRATION_CHECK_UNAVAILABLE: PRISMA_SCHEMA_ENGINE_BINARY is not set (the hash-checked engine, .github/toolchain/)');
        return EXIT.UNAVAILABLE;
      }
      const r = spawnSync(
        process.execPath,
        [PRISMA_CLI, 'migrate', 'diff', '--config', DIFF_CONFIG, '--from-config-datasource', '--to-schema', schemaDir, '--script', '--exit-code'],
        {
          encoding: 'utf8',
          timeout: 120_000,
          env: {
            PATH: process.env['PATH'] ?? '',
            HOME: process.env['HOME'] ?? '',
            GRANIVAN_DIFF_URL: url,
            GRANIVAN_DIFF_SCHEMA_DIR: schemaDir,
            PRISMA_SCHEMA_ENGINE_BINARY: engine,
            CHECKPOINT_DISABLE: '1',
            PRISMA_HIDE_UPDATE_MESSAGE: '1',
          },
        },
      );
      const redact = (s: string) => s.split(role.password).join('<redacted>').split(encodeURIComponent(role.password)).join('<redacted>');
      let code: number = EXIT.CLEAN;
      if (r.status === 0) say('prisma migrate diff: empty');
      else if (r.status === 2) {
        say('MIGRATION_SCHEMA_DRIFT: the database differs from prisma/schema:');
        for (const line of redact(r.stdout).split('\n').filter((l) => l.trim() !== '' && !l.startsWith('--'))) say(`  ${line}`);
        code = EXIT.FINDING;
      } else {
        say(`MIGRATION_CHECK_UNAVAILABLE: prisma migrate diff exited ${r.status}: ${redact(`${r.stderr}${r.stdout}`).trim().split('\n').slice(-3).join(' | ')}`);
        return EXIT.UNAVAILABLE;
      }
      const dbEnums = (
        await conn.query<{ name: string; label: string }>(
          `SELECT t.typname AS name, e.enumlabel AS label FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
             JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' ORDER BY t.typname, e.enumsortorder`,
        )
      ).rows.reduce<SchemaEnum[]>((acc, r2) => {
        const last = acc.at(-1);
        if (last !== undefined && last.name === r2.name) (last.members as string[]).push(r2.label);
        else acc.push({ name: r2.name, members: [r2.label] });
        return acc;
      }, []);
      const text = readdirSync(schemaDir).filter((f) => f.endsWith('.prisma')).map((f) => readFileSync(join(schemaDir, f), 'utf8')).join('\n');
      const enumProblems = enumOrderProblems(dbEnums, schemaEnums(text));
      say(`enums database=${dbEnums.length} schema=${schemaEnums(text).length}`);
      for (const p of enumProblems) say(`MIGRATION_ENUM_ORDER_DRIFT: ${p}`);
      return enumProblems.length > 0 ? EXIT.FINDING : code;
    },
  ),
);
