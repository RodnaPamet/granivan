// Where the worker's session table comes from (Steps 1c and 1g0; G3). On paper and live it is
// the one committed table (`py/quant/calendar/session-table.json`, written by py/quant's
// generator), named by `session_table.file`; under the dev profile it is the `session_table`
// member of the stack's recorded day file (deploy/dev/days/), named by the dev-only key
// `dev_session_table.day_file`. Both are read once at start, through the one reader: a file
// that cannot be read, or that the reader refuses, stops the start (CONFIG_REFUSED). No
// production path loads the hand-written test-only fixture
// (tests/guards/session-fixture-is-loaded-only-by-tests.test.ts).
import { readFileSync } from 'node:fs';
import { GranivanError, codeOf, parseJson, sessionTableFromDocument, type SessionTableReader } from '@granivan/core';

function readJson(file: string, key: string): unknown {
  try {
    return parseJson(readFileSync(file, 'utf8'));
  } catch {
    throw new GranivanError('CONFIG_REFUSED', `${key} cannot be read as JSON`);
  }
}

function read(document: unknown, key: string): SessionTableReader {
  try {
    return sessionTableFromDocument(document);
  } catch (err) {
    throw new GranivanError('CONFIG_REFUSED', `${key}: the session-table reader refuses it (${codeOf(err) ?? 'SCHEMA_INVALID'})`);
  }
}

export function sessionTableFromDayFile(dayFile: string): SessionTableReader {
  const doc = readJson(dayFile, 'dev_session_table.day_file');
  const table = typeof doc === 'object' && doc !== null && !Array.isArray(doc) ? (doc as Record<string, unknown>)['session_table'] : undefined;
  if (table === undefined) throw new GranivanError('CONFIG_REFUSED', 'dev_session_table.day_file holds no session_table');
  return read(table, 'dev_session_table.day_file');
}

/** The committed session table (Step 1g0). */
export function sessionTableFromFile(file: string): SessionTableReader {
  return read(readJson(file, 'session_table.file'), 'session_table.file');
}

/** The process's session table: the committed one on paper and live, the dev day's under the dev profile. */
export function sessionTableFor(c: { readonly sessionTableFile: string | null; readonly devSessionTableDayFile: string | null }): SessionTableReader {
  if (c.sessionTableFile !== null) return sessionTableFromFile(c.sessionTableFile);
  if (c.devSessionTableDayFile !== null) return sessionTableFromDayFile(c.devSessionTableDayFile);
  throw new GranivanError('CONFIG_REFUSED', 'the worker needs session_table.file (or, under the dev profile, dev_session_table.day_file)');
}
