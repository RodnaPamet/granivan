// Where the cycle's session table comes from (Step 1c item 1a; G3). Step 1g0 builds the
// session and ex-dividend tables and fills this interface; until then only the dev stack has
// one: the `session_table` member of its recorded day file (deploy/dev/days/), named by the
// dev-only key `dev_session_table.day_file`. On paper and live this answers null and a cycle
// is refused before it writes anything. No production path loads the test fixture under
// tests/fixtures/sessions/ (tests/guards/session-fixture-is-loaded-only-by-tests.test.ts).
import { readFileSync } from 'node:fs';
import { GranivanError, parseJson, sessionTableFromDocument, type SessionTableReader } from '@granivan/core';

export function sessionTableFromDayFile(dayFile: string): SessionTableReader {
  let doc: unknown;
  try {
    doc = parseJson(readFileSync(dayFile, 'utf8'));
  } catch {
    throw new GranivanError('CONFIG_REFUSED', 'dev_session_table.day_file cannot be read as JSON');
  }
  const table = typeof doc === 'object' && doc !== null && !Array.isArray(doc) ? (doc as Record<string, unknown>)['session_table'] : undefined;
  if (table === undefined) throw new GranivanError('CONFIG_REFUSED', 'dev_session_table.day_file holds no session_table');
  return sessionTableFromDocument(table);
}

/** The process's session table: the dev day's, or null where none exists yet. */
export function sessionTableFor(devSessionTableDayFile: string | null): SessionTableReader | null {
  return devSessionTableDayFile === null ? null : sessionTableFromDayFile(devSessionTableDayFile);
}
