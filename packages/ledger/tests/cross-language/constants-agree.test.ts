// X8 (Step 0d2, spec 3.3): every constant the two languages must share has one value. The
// Python side is read from the driver child, so a one-sided change to a page size, a limit,
// a domain tag, the licence classes, the record-type table or the code set turns this red.
import { LEDGER_RECORD_TYPE_TABLE } from '../../../core/schemas/ledger-record-types.ts';
import { LICENCE_CLASSES } from '../../../core/schemas/licence-class.ts';
import { LEDGER_CODES } from '../../src/codes.ts';
import { LEDGER_RECORD_DOMAIN, ZERO_HASH } from '../../src/hash.ts';
import { MAX_SPOOL_LINE_BYTES } from '../../src/record.ts';
import { SPOOL_LINE_FORMAT } from '../../src/spool/line.ts';
import { ROTATE_AT_BYTES, ROTATE_AT_LINES } from '../../src/spool/writer.ts';
import { VENDOR_BLOB_MAX_BYTES } from '../../src/vendor-blob.ts';
import { PAGE_SIZE } from '../../src/verify/verify.ts';
import { startDriver } from './driver.ts';

jest.setTimeout(60_000);

test('the Python ledger reports the same constants as TypeScript', async () => {
  const driver = startDriver();
  let py: Record<string, unknown>;
  try {
    py = await driver.send({ cmd: 'constants' });
  } finally {
    await driver.close();
  }
  expect(py).toEqual({
    ok: true,
    PAGE_SIZE,
    MAX_SPOOL_LINE_BYTES,
    ROTATE_AT_BYTES,
    ROTATE_AT_LINES,
    VENDOR_BLOB_MAX_BYTES,
    ZERO_HASH,
    RECORD_HASH_DOMAIN: LEDGER_RECORD_DOMAIN,
    SPOOL_LINE_DOMAIN: SPOOL_LINE_FORMAT,
    LICENCE_CLASSES: [...LICENCE_CLASSES],
    RECORD_TYPES: LEDGER_RECORD_TYPE_TABLE.map((e) => [e.type, e.schemaVersion]),
    CODES: [...LEDGER_CODES].sort(),
  });
});
