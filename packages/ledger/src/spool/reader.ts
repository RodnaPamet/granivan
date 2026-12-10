// Reading one spool file from a byte cursor (Step 0d, spec 2.4.3):
//   - the last line of a CLOSED file with no newline, or failing checks 1-3: cut
//     (ftruncate to the line start, fsync), event spool.torn_tail_cut;
//   - the last line of the ACTIVE file in that state: not yet written; left for the next
//     pass, never cut (the writer may be mid-write);
//   - any other line failing checks 1-4: stop with LEDGER_SPOOL_CORRUPT; nothing after it;
//   - any line failing check 5: stop with LEDGER_SPOOL_NOT_OWNED or _BINDING_MISMATCH.
// A file is closed when a higher fileSeq exists or no live owner lock does.
import type { LedgerCode } from '../codes.ts';
import type { RecordTypeRegistry } from '../record-types.ts';
import { SPOOL_FLAGS, type SpoolFs } from './fs.ts';
import { decodeSpoolLine, type SpoolContext, type SpoolLineRecord } from './line.ts';

export interface ReadLine {
  readonly line: SpoolLineRecord;
  /** Byte offset of the line's first byte in the file. */
  readonly offset: number;
}

export type TornTailCut = { readonly type: 'spool.torn_tail_cut'; readonly file: string; readonly offset: number; readonly bytes: number };

export interface FileRead {
  readonly lines: readonly ReadLine[];
  /** Where the next pass starts reading. */
  readonly cursor: number;
  readonly stop: { readonly code: LedgerCode; readonly offset: number; readonly detail: string } | null;
  readonly cut: TornTailCut | null;
}

export async function readSpoolFile(
  fs: SpoolFs,
  path: string,
  o: { readonly from: number; readonly closed: boolean; readonly ctx: SpoolContext; readonly registry: RecordTypeRegistry },
): Promise<FileRead> {
  const bytes = await fs.readFrom(path, o.from);
  const lines: ReadLine[] = [];
  let pos = 0;
  const at = (p: number) => o.from + p;
  while (pos < bytes.length) {
    const nl = bytes.indexOf(0x0a, pos);
    const end = nl < 0 ? bytes.length : nl;
    const isLast = nl < 0 || nl + 1 === bytes.length;
    const decoded = nl < 0 ? null : decodeSpoolLine(bytes.subarray(pos, end), o.ctx, o.registry);
    const torn = decoded === null || (decoded.kind === 'CORRUPT' && decoded.step <= 3);
    if (torn && isLast) {
      if (!o.closed) return { lines, cursor: at(pos), stop: null, cut: null };
      const h = await fs.open(path, SPOOL_FLAGS.rewrite, 0);
      try {
        await h.truncate(at(pos));
        await h.fsync();
      } finally {
        await h.close();
      }
      return { lines, cursor: at(pos), stop: null, cut: { type: 'spool.torn_tail_cut', file: path, offset: at(pos), bytes: bytes.length - pos } };
    }
    if (decoded === null || decoded.kind === 'CORRUPT') {
      return { lines, cursor: at(pos), stop: { code: 'LEDGER_SPOOL_CORRUPT', offset: at(pos), detail: decoded?.detail ?? 'no newline' }, cut: null };
    }
    if (decoded.kind === 'NOT_OWNED') return { lines, cursor: at(pos), stop: { code: 'LEDGER_SPOOL_NOT_OWNED', offset: at(pos), detail: decoded.detail }, cut: null };
    if (decoded.kind === 'BINDING_MISMATCH') {
      return { lines, cursor: at(pos), stop: { code: 'LEDGER_SPOOL_BINDING_MISMATCH', offset: at(pos), detail: decoded.detail }, cut: null };
    }
    lines.push({ line: decoded.line, offset: at(pos) });
    pos = end + 1;
  }
  return { lines, cursor: at(pos), stop: null, cut: null };
}
