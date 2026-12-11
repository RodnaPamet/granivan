// The windows the SIGKILL drill kills in, in the order a line passes them: part of a write
// on disk (a torn tail), written but not fsynced, fsynced but not yet acknowledged, inside
// the sealer's transaction after ledger_append and before the commit, and just after the
// commit (the sealed event). The plan's "between the spool fsync and the database commit"
// is the third and fourth; the first is the "middle of a write" the torn-tail expectation needs.
export const WINDOWS = ['mid-write', 'after-write-before-fsync', 'after-fsync-before-ack', 'after-append-before-commit', 'after-commit'] as const;
export type Window = (typeof WINDOWS)[number];
