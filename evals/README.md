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

Golden snapshots, injection corpora, parser golden pages and display vectors arrive in
later steps.
