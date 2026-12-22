// G44 (Step 1h): local/desk-pages-import-no-database, run through ESLint's RuleTester. A page
// imports the contract, the core formatter and its own helpers; the database client, a
// repository, the runtime, the ledger, Prisma, pg and the desk's own API and server are
// refused, by package name and by relative path, statically, dynamically and by require.
import path from 'node:path';
import { RuleTester } from 'eslint';
import { parser } from 'typescript-eslint';
import rule from './desk-pages-import-no-database.js';

const ruleTester = new RuleTester({ languageOptions: { parser, ecmaVersion: 2024, sourceType: 'module' } });
const PAGE = path.join(process.cwd(), 'apps/desk/src/pages/planted.ts');
const at = (code: string) => ({ code, filename: PAGE });
const refused = (code: string, what: string) => ({ code, filename: PAGE, errors: [{ messageId: 'database' as const, data: { what } }] });

ruleTester.run('desk-pages-import-no-database', rule, {
  valid: [
    at("import { CyclesResponse } from '../contract.ts';"),
    at("import { formatDisplayVector } from '@granivan/core';"),
    at("import { z } from 'zod';"),
    at("import { esc } from './html.ts';"),
    at("import { deskTickTables } from '../display-tables.ts';"),
    at("import type { DeskCycleRow } from '@granivan/db';"),
    at("import type { ApiRequest } from '../api/router.ts';"),
    at("export type { DbClient } from '@granivan/db';"),
    at("import { readFileSync } from 'node:fs';"),
    at("const m = await import(name);"),
    at("import x from '@granivan/dbx';"),
  ],
  invalid: [
    refused("import { DeskViewRepository } from '@granivan/db';", '@granivan/db'),
    refused("import { createDbClient } from '@granivan/db/src/client.ts';", '@granivan/db/src/client.ts'),
    refused("import { startProcess } from '@granivan/runtime';", '@granivan/runtime'),
    refused("import { sealInTransaction } from '@granivan/ledger';", '@granivan/ledger'),
    refused("import { PrismaClient } from '@prisma/client';", '@prisma/client'),
    refused("import pg from 'pg';", 'pg'),
    refused("import { DeskViewRepository } from '../../../../packages/db/src/repositories/desk-view.ts';", 'packages/db/src/repositories/desk-view.ts'),
    refused("import { createDeskApi } from '../api/router.ts';", 'apps/desk/src/api/router.ts'),
    refused("import { readFrom } from '../connections.ts';", 'apps/desk/src/connections.ts'),
    refused("import { createDeskServer } from '../server.ts';", 'apps/desk/src/server.ts'),
    refused("export { DeskViewRepository } from '@granivan/db';", '@granivan/db'),
    refused("export * from '@granivan/db';", '@granivan/db'),
    refused("const db = await import('@granivan/db');", '@granivan/db'),
    refused("const db = require('@granivan/db');", '@granivan/db'),
  ],
});
