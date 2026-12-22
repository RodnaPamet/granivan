// @granivan/ledger: the append-only, hash-chained ledger (Step 0d). One write seam:
// sealInTransaction (in the caller's transaction) and openSpool(...).seal (through the
// fsync'd spool and the sealer); one verifier; the writable signal; the vendor_blob store.
// See packages/ledger/CLAUDE.md.
export const PACKAGE_NAME = '@granivan/ledger';

export * from './codes.ts';
export * from './chain-id.ts';
export * from './hash.ts';
export * from './record-types.ts';
export * from './record.ts';
export { sealInTransaction, type AppendOptions, type SealedRecord } from './append.ts';
export * from './status.ts';
export { findSealedRecord, sealedRecordIsPresent, type FoundSealedRecord, type SealedRecordKey } from './lookup.ts';
export * from './vendor-blob.ts';
export { openSpool, ROTATE_AT_BYTES, ROTATE_AT_LINES, type SealAccepted, type SpoolHealth, type SpoolOptions, type SpoolWriter } from './spool/writer.ts';
export type { SpoolFs } from './spool/fs.ts';
export type { ProcessInfo } from './spool/process-info.ts';
export { createSealer, type Sealer, type SealerEvent, type SealerOptions, type SealerState } from './sealer/sealer.ts';
export { postgresSealerDbPort, type SealerDbPort } from './sealer/db-port.ts';
export { startSealerChild, type SealerChildExit, type SealerChildHandle, type SealerChildOptions } from './sealer/child-handle.ts';
export { PAGE_SIZE, postgresChainSource, verifyChain, type ChainPageSource, type StoredRecordRow, type VerifyResult } from './verify/verify.ts';
