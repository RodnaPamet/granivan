// vendor_blob (Step 0d item 6, G43, G19): vendor-licensed bytes by (licence, sha256), so a
// licence class can be purged (Step 6h) without breaking a chain, which holds only the
// hashes in payload_refs. IBKR-class bytes live in vendor_blob_ibkr, which only validator
// and executor may read and write. put needs SELECT on (licence, sha256) as well as
// INSERT: every form of ON CONFLICT reads the conflict target.
import { createHash } from 'node:crypto';
import type { DbClient, Tx } from '@granivan/db';
import { LicenceClass, LICENCE_CLASSES } from '@granivan/core/schemas/licence-class.ts';
import { LedgerError } from './codes.ts';
import { toLedgerDbError } from './db-error.ts';

export const BLOB_ABSENT = 'BLOB_ABSENT';
export const VENDOR_BLOB_MAX_BYTES = 67_108_864;
export type BlobRead = { readonly status: 'PRESENT'; readonly bytes: Uint8Array } | { readonly status: typeof BLOB_ABSENT };

export interface VendorBlobStore {
  /** Returns the sha256 hex; idempotent. */
  put(licence: LicenceClass, bytes: Uint8Array): Promise<string>;
  get(licence: LicenceClass, sha256: string): Promise<BlobRead>;
  has(licence: LicenceClass, sha256: string): Promise<boolean>;
}

function checkLicence(licence: unknown): LicenceClass {
  if (!(LICENCE_CLASSES as readonly unknown[]).includes(licence)) {
    throw new LedgerError('LEDGER_LICENCE_UNKNOWN', `${JSON.stringify(licence)} is not a licence class`);
  }
  return licence as LicenceClass;
}

function checkHash(sha256: unknown): string {
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new LedgerError('LEDGER_ARGUMENT_INVALID', 'sha256 must be 64 lowercase hex');
  return sha256;
}

const sha256Of = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function checkBytes(bytes: unknown): Uint8Array {
  if (!(bytes instanceof Uint8Array)) throw new LedgerError('LEDGER_ARGUMENT_INVALID', 'bytes must be a Uint8Array');
  if (bytes.length > VENDOR_BLOB_MAX_BYTES) throw new LedgerError('LEDGER_ARGUMENT_INVALID', `a blob is at most ${VENDOR_BLOB_MAX_BYTES} bytes`);
  return bytes;
}

function insertBlob(tx: Tx, l: LicenceClass, sha256: string, buf: Buffer): Promise<number> {
  return l === 'IBKR'
    ? tx.$executeRaw`INSERT INTO public.vendor_blob_ibkr (licence, sha256, bytes) VALUES (${l}::text, ${sha256}::text, ${buf}::bytea)
        ON CONFLICT (licence, sha256) DO NOTHING`
    : tx.$executeRaw`INSERT INTO public.vendor_blob (licence, sha256, bytes) VALUES (${l}::text, ${sha256}::text, ${buf}::bytea)
        ON CONFLICT (licence, sha256) DO NOTHING`;
}

/**
 * Stores `bytes` on the caller's transaction (Step 1c): a worker job stores the bytes it
 * read and seals the record whose payload_refs name them in one claim transaction, so a
 * rolled-back job leaves neither. Returns the sha256 hex; idempotent. The same checks as
 * the store's put; a database refusal (a role without the grant) is a LedgerError.
 */
export async function putVendorBlobInTransaction(tx: Tx, licence: LicenceClass, bytes: Uint8Array): Promise<string> {
  const l = checkLicence(licence);
  const b = checkBytes(bytes);
  const sha256 = sha256Of(b);
  try {
    await insertBlob(tx, l, sha256, Buffer.from(b));
  } catch (err) {
    throw toLedgerDbError(err);
  }
  return sha256;
}

export function createVendorBlobStore(db: DbClient): VendorBlobStore {
  async function run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof LedgerError) throw err;
      throw toLedgerDbError(err);
    }
  }

  return {
    async put(licence, bytes) {
      const l = checkLicence(licence);
      const b = checkBytes(bytes);
      const sha256 = sha256Of(b);
      const buf = Buffer.from(b);
      await run(() => db.transaction((tx) => insertBlob(tx, l, sha256, buf)));
      return sha256;
    },

    async get(licence, sha256) {
      const l = checkLicence(licence);
      const h = checkHash(sha256);
      const rows = await run(() =>
        db.transaction((tx) =>
          l === 'IBKR'
            ? tx.$queryRaw<{ bytes: Uint8Array }[]>`SELECT b.bytes FROM public.vendor_blob_ibkr b WHERE b.licence = ${l}::text AND b.sha256 = ${h}::text`
            : tx.$queryRaw<{ bytes: Uint8Array }[]>`SELECT b.bytes FROM public.vendor_blob b WHERE b.licence = ${l}::text AND b.sha256 = ${h}::text`,
        ),
      );
      const row = rows[0];
      if (row === undefined) return { status: BLOB_ABSENT };
      const bytes = new Uint8Array(row.bytes);
      if (sha256Of(bytes) !== h) throw new LedgerError('LEDGER_ARGUMENT_INVALID', 'stored bytes do not hash to their sha256');
      return { status: 'PRESENT', bytes };
    },

    async has(licence, sha256) {
      const l = checkLicence(licence);
      const h = checkHash(sha256);
      const rows = await run(() =>
        db.transaction((tx) =>
          l === 'IBKR'
            ? tx.$queryRaw<{ n: number }[]>`SELECT 1 AS n FROM public.vendor_blob_ibkr b WHERE b.licence = ${l}::text AND b.sha256 = ${h}::text`
            : tx.$queryRaw<{ n: number }[]>`SELECT 1 AS n FROM public.vendor_blob b WHERE b.licence = ${l}::text AND b.sha256 = ${h}::text`,
        ),
      );
      return rows.length === 1;
    },
  };
}
