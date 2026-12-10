// The run marker of a test database: a database COMMENT the harness writes, read by the
// reaper. A database without a parsable marker is never dropped.
export const RUN_MARKER_FORMAT = 'granivan.test-db/1';

export interface RunMarker {
  readonly format: typeof RUN_MARKER_FORMAT;
  readonly runId: string;
  readonly kind: 'template' | 'clone' | 'scratch';
  readonly createdAt: string;
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

export function parseRunMarker(comment: string | null): RunMarker | null {
  if (comment === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(comment);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (o['format'] !== RUN_MARKER_FORMAT) return null;
  if (typeof o['runId'] !== 'string' || !/^[0-9a-f]{12}$/.test(o['runId'])) return null;
  if (o['kind'] !== 'template' && o['kind'] !== 'clone' && o['kind'] !== 'scratch') return null;
  if (typeof o['createdAt'] !== 'string' || !ISO_RE.test(o['createdAt'])) return null;
  return { format: RUN_MARKER_FORMAT, runId: o['runId'], kind: o['kind'], createdAt: o['createdAt'] };
}

export function runMarkerText(runId: string, kind: RunMarker['kind'], createdAt: string): string {
  return JSON.stringify({ format: RUN_MARKER_FORMAT, runId, kind, createdAt });
}
