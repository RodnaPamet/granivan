// The Step 0H-review "ledger_append made unexecutable" drill (scripts/drills/phase-0/)
// revokes and restores EXECUTE on the append function on the real granivan_paper of a
// throwaway harness cluster. The statements live here, in the ledger package, because the
// single-writer guard (tests/guards/ledger-writes-only-through-the-ledger-package.test.ts)
// allows a statement naming the write function only under packages/ledger/; the same
// statements as tests/tamper/revoked-execute.test.ts, which rehearses the drill on a clone.
// The caller passes a connection as the function's owner (the binding's migrator).

/** The append function's full signature, as GRANT and REVOKE need it. */
export const APPEND_FUNCTION = 'public.ledger_append(text, text, integer, text, text, text, integer)';

/** The group roles a drill may take the grant from: the two Phase 0 sealing processes. */
export type AppendGrantee = 'worker' | 'executor';

interface Queryable {
  query(sql: string): Promise<unknown>;
}

export async function revokeAppend(owner: Queryable, roles: readonly AppendGrantee[]): Promise<void> {
  for (const r of roles) await owner.query(`REVOKE EXECUTE ON FUNCTION ${APPEND_FUNCTION} FROM ${grantee(r)}`);
}

export async function grantAppend(owner: Queryable, roles: readonly AppendGrantee[]): Promise<void> {
  for (const r of roles) await owner.query(`GRANT EXECUTE ON FUNCTION ${APPEND_FUNCTION} TO ${grantee(r)}`);
}

function grantee(r: AppendGrantee): string {
  if (r !== 'worker' && r !== 'executor') throw new Error(`not a drill grantee: ${JSON.stringify(r)}`);
  return r;
}
