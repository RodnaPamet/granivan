# evals

- `canonical/vectors.json`: golden vectors for canonical JSON, content ids and the
  decimal-string grammar (Step 0b). `packages/core` and `py/core` both read it. Each
  vector's `canonical` text is written by hand; `canonical_hex` and `ids` are derived
  from it with a plain SHA-256, and a test in each language re-derives them.
- `secret-patterns/vectors.json`: must-fire and must-not-fire vectors for
  `.secret-patterns` (Step 0a2). The TypeScript matcher (`scripts/ci/lib/secret-scan.ts`)
  and the Python reader (`tests/py/secret_patterns.py`) both read it, line by line. A
  must-fire text is stored in parts and joined at test time, so the file does not match
  itself; it names the exact rule ids it fires. Must-not-fire covers digests, content
  ids, public keys, signatures and lock-file hashes, which carry no key-like name.
- `egress-scan/vectors.json`: hit and clean values for the egress scanner (Step 0f;
  `packages/core/src/egress-scan.ts`, `py/core/src/granivan_core/egress_scan.py`), each a
  JSON value with the exact rule ids it gives. A hit value's planted secret is stored as
  `fill` tokens whose parts are joined at test time, so the file does not match itself.
  Clean values hold OCC symbols, ISINs, CUSIPs, order, contract, job and trace ids,
  content ids, hashes, public keys and signatures. Both tests also run every
  `secret-patterns` vector through the scanner; `secret_pattern_vectors_folded` names
  the must-not-fire texts that NFKC folds into a secret (a Kelvin sign, a long s). Only
  code points assigned by Unicode 15.0 with an unchanged NFKC mapping are used.
- `ledger/record-hash-v1.json` and `ledger/spool-line-v1.json`: the record hash and the
  spool line (Step 0d, `npm run ledger:vectors`); `packages/ledger` and the Python twin in
  `py/core` both read them. `ledger/chain-v1.jsonl`: the golden chain (Step 0d2), 20
  linked records on `system` with their expected `record_hash`, written by the stdlib-only
  `scripts/evals/derive_ledger_chain_v1.py`, which imports neither language's ledger. The
  TypeScript hash, the Python hash and the SQL function each give the same 20 values.

- `money/vectors.json`: hand-chosen vectors for decimals, money and FX, prices,
  quantities, tick tables, contract ids, notional, OCC symbols, instants and calendar
  dates (Step 0b2). `packages/core` and `py/core` both read it. A vector carries one of
  `expected` or `refused` (an error code, with `refused_field` and `refused_reason` when
  the error names them). The inputs were chosen by hand; each expected value was
  computed by an independent reference and re-derived with `fractions.Fraction` (the 0b2
  implementation note says how).
- `money/tick-tables.json`: the dated test tick tables the vectors and fixtures name, all
  called `test-…`. The real tables arrive in Step 2d.
- `display/vectors.json`: display vectors (Step 0b2, `02-architecture.md` §9.5). Each
  vector is the 4-tuple `(value, instrument, kind, context)` and the string every client
  must render for it; `refused` lists inputs the formatter must refuse with
  `DISPLAY_INPUT_INVALID`. `packages/core` and `py/core` both read it, and the Swift
  client will. Price vectors name a test table in `money/tick-tables.json`, which gives
  the display scale. The stale group fixes `now` as an input.

Every leaf of the `money/` and `display/` files is a string, `null`, a boolean (money
only), an object or an array, never a JSON number: Swift would read a number as a float.

- `config/vectors.json`: the process configuration vectors (Step 0e): `tokens` (the
  whole-token binding matcher), `yaml` (the YAML subset: each case gives the parsed value
  or `CONFIG_REFUSED`, with the line where both languages were checked to agree) and
  `loader` (a `worker-paper` configuration, a secrets directory with modes and contents,
  and the expected code and key path or secret name). `packages/runtime`, `packages/core`
  and `py/core` all read it. Every value is a planted string that does not match
  `.secret-patterns`.

Golden snapshots, injection corpora and parser golden pages arrive in later steps.
- `analyzer/ids.json`, `analyzer/risk.json` and `analyzer/session-table.json`: the
  Analyzer's content ids (snapshot, candidate, candidate set, strategy parameters and
  version), the put-credit-vertical risk numbers (maximum loss with its known worst case
  and sign check, maximum profit, the profit-take limit) and the session-table reader over
  the test-only fixture (Step 1c). `packages/core` reads all three; py/core reads the
  session table and `py/quant` the ids and the risk. The risk vectors are worked by hand,
  each with its sum in `note`; the ids and the table hash were derived once by
  `packages/core` and are re-derived by the Python twin, so a drift in either fails.
