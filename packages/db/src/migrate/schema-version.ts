// The schema version (G42, §4.15): the SHA-256 of the canonical JSON of the applied
// migrations' [name, sha256] pairs in order, lowercase hex. The release manifest (7d)
// names it with the migration ids.
import { createHash } from 'node:crypto';
import { canonicalJsonText } from '@granivan/core';

export interface AppliedMigration {
  readonly name: string;
  readonly sha256: string;
}

export function schemaVersionOf(applied: readonly AppliedMigration[]): string {
  const text = canonicalJsonText(applied.map((m) => [m.name, m.sha256]));
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
