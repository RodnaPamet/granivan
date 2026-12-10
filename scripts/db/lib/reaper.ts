// The reaper's decision (Step 0c, item 8). Mechanism adapted from inflect-compliance
// scripts/reap-test-databases.ts: report or drop, a plain DROP DATABASE without FORCE,
// never a database with a connection. granivan decides by the test prefix, a parsable
// run marker and its age by the server's clock; granivan_paper and granivan_live are
// refused whatever their comment says, and a database without a marker is never dropped.
import { parseRunMarker } from './run-marker.ts';

export const TEST_DB_PREFIX = 'granivan_test_';
export const REAP_AFTER_SECONDS = 7200;
export const REAL_DATABASES: readonly string[] = ['granivan_paper', 'granivan_live'];

export interface DbRow {
  readonly name: string;
  readonly comment: string | null;
  /** The listing's one clock_timestamp() reading, ISO 8601; the same on every row. */
  readonly serverNow: string;
  readonly connections: number;
}

export type KeepReason = 'NOT_A_TEST_DATABASE' | 'REAPER_NAME_REFUSED' | 'NO_MARKER' | 'FRESH' | 'IN_USE';

export interface ReapPlan {
  readonly drop: readonly string[];
  readonly keep: readonly { readonly name: string; readonly reason: KeepReason }[];
}

export function planReap(rows: readonly DbRow[]): ReapPlan {
  const drop: string[] = [];
  const keep: { name: string; reason: KeepReason }[] = [];
  for (const r of rows) {
    if (REAL_DATABASES.includes(r.name)) {
      keep.push({ name: r.name, reason: 'REAPER_NAME_REFUSED' });
      continue;
    }
    if (!r.name.startsWith(TEST_DB_PREFIX)) {
      keep.push({ name: r.name, reason: 'NOT_A_TEST_DATABASE' });
      continue;
    }
    const marker = parseRunMarker(r.comment);
    const created = marker === null ? NaN : Date.parse(marker.createdAt);
    const now = Date.parse(r.serverNow);
    if (marker === null || Number.isNaN(created) || Number.isNaN(now)) {
      keep.push({ name: r.name, reason: 'NO_MARKER' });
      continue;
    }
    if ((now - created) / 1000 <= REAP_AFTER_SECONDS) {
      keep.push({ name: r.name, reason: 'FRESH' });
      continue;
    }
    if (r.connections > 0) {
      keep.push({ name: r.name, reason: 'IN_USE' });
      continue;
    }
    drop.push(r.name);
  }
  return { drop, keep };
}

/**
 * Casts nothing: a cast of one stray comment to jsonb would fail the whole listing.
 * The server's clock is read once.
 */
export const REAP_LISTING_SQL = `WITH now AS (SELECT clock_timestamp() AS t)
SELECT d.datname AS name,
       shobj_description(d.oid, 'pg_database') AS comment,
       to_char((SELECT t FROM now) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "serverNow",
       (SELECT count(*)::int FROM pg_stat_activity a WHERE a.datid = d.oid) AS connections
  FROM pg_database d
 WHERE d.datname LIKE 'granivan\\_test\\_%' OR d.datname = ANY($1)
 ORDER BY d.datname`;
