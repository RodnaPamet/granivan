# evals

- `canonical/vectors.json`: golden vectors for canonical JSON, content ids and the
  decimal-string grammar (Step 0b). `packages/core` and `py/core` both read it. Each
  vector's `canonical` text is written by hand; `canonical_hex` and `ids` are derived
  from it with a plain SHA-256, and a test in each language re-derives them.

Golden snapshots, injection corpora, parser golden pages and display vectors arrive in
later steps.
