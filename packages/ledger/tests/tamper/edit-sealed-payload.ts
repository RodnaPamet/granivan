// A tamper helper (Step 1f): edits one sealed record's payload in place, as an attacker with
// the superuser would, the append-only row trigger disabled for the edit and enabled after.
// It lives beside the ledger's own tamper tests, inside the one seam that may name a ledger
// write (tests/guards/ledger-writes-only-through-the-ledger-package.test.ts); the recorded-day
// test (tests/tamper/recorded-day-replays-and-verifies-without-blobs.test.ts) calls it to prove
// that an edited cycle record fails verification.
import type { RoleConnection } from '../../../../tests/helpers/db/harness.ts';

/** Replaces `from` with `to` in the payload of the record at (chain, seq); the hash is left as sealed. */
export async function editSealedPayload(su: RoleConnection, chainId: string, seq: string, from: string, to: string): Promise<void> {
  await su.query('ALTER TABLE public.ledger_record DISABLE TRIGGER ledger_record_append_only_row');
  try {
    await su.query('UPDATE public.ledger_record SET payload = replace(payload, $3, $4) WHERE chain_id = $1 AND seq = $2::bigint', [chainId, seq, from, to]);
  } finally {
    await su.query('ALTER TABLE public.ledger_record ENABLE TRIGGER ledger_record_append_only_row');
  }
}
