> **Status: living design** — draft ledger vectors for Steps 0d and 0d2, made on 2026-12-10 from the 0d spec. Step 0d's own generator (`packages/ledger/scripts/generate-vectors.ts`) writes the files it commits under `evals/ledger/`; these drafts are an independent check of that output.

# Draft ledger vectors (0d spec §2.11)

| File | What it holds |
|---|---|
| `record-hash-v1.json` | 13 cases of the record hash of 0d spec §2.2. The ten single records cover genesis on `system`, an account chain, `seq` at 2^63−1, a large `schema_version`, a payload with é, a CJK character and an astral emoji, a payload holding the escape `\u0000`, payloads of 300 and 70,000 bytes, two refs, and `written_at` with `.999999`; the last three cases are a linked chain. `preimage_hex` is given for every case under 1 KB. |
| `spool-line-v1.json` | 5 valid spool lines (`granivan.ledger-spool-line/1`, 0d spec §2.4.2) with their `line_hash`, and 10 reader cases with the classification 0d spec §2.4.3 expects: `OK`, three `TORN` (closed file), three `CORRUPT`, one with an unknown format, `NOT_OWNED` and `BINDING_MISMATCH`. |

## How they were checked (2026-12-10)

- **Record hash, three independent implementations, all 13 cases agree:**
  1. Python (`hashlib`, `struct.pack('>I', …)`): the generator.
  2. Node 26.14.0 (`node:crypto`, `Buffer.writeUInt32BE`): a separate checker. It also confirmed
     that every `payload` and `payload_refs` text is canonical under core's own
     `canonicalJsonText(parseJson(text))`, the `\u0000` case included.
  3. PostgreSQL 16.15: 0d spec §2.2's `ledger_hash_field` and `ledger_record_hash`, copied
     verbatim. 0d pins Postgres 18.7, which was not run here.
- **Spool lines:** written with core's `canonicalJsonText` and `contentId` (TypeScript, as merged
  at 0b); Python core's `content_id` and `canonical_json_text` reproduce every `line_hash` and
  every line byte for byte (5 of 5).
- The record type `ledger-synthetic` v1 is the one 0d registers (0d spec §2.8.1). The spool ids
  are fixed UUID v4 strings (`00000000-0000-4000-8000-…`), not random, so the files are stable.

## Not covered

- The tampered-chain fixtures of 0d spec §2.11 item 7 (`chain-fixtures.ts`, 0d2's
  `chain-v1.jsonl`): they come from 0d's seeded `buildChain` and are defined by its code.
- Values read back from a database (`written_at` from epoch microseconds): those are 0d's and
  0d2's database tests.
