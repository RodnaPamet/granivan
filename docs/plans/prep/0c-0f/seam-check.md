> **Status: living design** — the cross-step seam check of the 0b2 to 0f prep specs, made by hand on 2026-12-10 after the prep workflow stopped. Read-only input; where merged code differs, the code wins.

# Seam check: 0b2, 0c, 0c2, 0d, 0d2, 0e and 0f

## What was checked

Each name that one spec defines and another uses, counted in all seven specs
(`0b2-0c/0b2-spec.md` and the six `0c-0f/*-spec.md`):

- database objects: `database_binding`, `granivan_migration`, `ledger_record`, `ledger_status`,
  `ledger_append`, `ledger_status_write`, `ledger_writable`, the role bases (`ROLE_BASES`) and
  the secret file names `db-<base>-<binding>`;
- helpers and options: `createDbClient`, `dbClientAs`, `readPasswordFile`, `t.scratchDatabase`,
  `withSuperuserForTamperTest`, `assertTamperCaller`, `transactionTimeoutMs`,
  `SECURITY_DEFINER_FUNCTIONS`, `INVOKER_FUNCTION_GRANTS`, `openSpool`, `startSealerChild`,
  `childEntry`, `readLedgerWritable`, the sealer and reader option names, `queueTxPort`;
- error codes: every `LEDGER_*` code, `DB_PASSWORD_FILE_INVALID` and the 0e union;
- near misses: every backticked identifier used in only one spec was compared with the names of
  the others (difflib, cutoff 0.85).

## Findings

| # | Seam | Finding | Resolution |
|---|---|---|---|
| S1 | 0c → 0d → 0e: `database_binding` SELECT | 0d's sealer reads `database_binding` at `start()` (0d spec 2.4.6), but 0c grants no role SELECT on it, and 0d's grants table did not grant it either. 0d2 raised this as request R5; 0d had not taken it. As written, every sealer would fail to start with SQLSTATE 42501 until 0e merged, and 0e's grant would arrive one step too late. | Fixed in both specs. 0d grants SELECT on `database_binding` to its five ledger roles (`worker`, `validator`, `executor`, `registrar`, `updater`) and updates 0c's refusal test. 0e grants only `desk` and `validator_review`. 0e's T-DB-4 asserts that these seven roles can read the table and the other six cannot. |
| S2 | 0c → 0c2: the migration runner | 0c's own runner (`granivan_migration`) against 0c2's Prisma history. | Settled by OD-94 (2026-12-10): the runner. The 0c2 spec already reads `granivan_migration`; Step 0c2's prompt is amended. |
| S3 | 0c2 → 0f: transaction control in a migration file | pg-boss's construction plan carries its own `BEGIN; … COMMIT;`, which 0c2's guard refuses and which would end the runner's transaction. | Already fixed by the 0f revision (wrapper stripped, a test that none remains). Consistent with OD-94's one transaction per file. |
| S4 | 0d → 0e: spool ownership | 0e forked the sealer without opening the spool; 0d's child refuses `LEDGER_SPOOL_NOT_OWNED`. | Already fixed by the 0e revision (start step 11, T-LED-3). |
| S5 | 0d → 0e: ledger option names | 0e's config keys (`ledger.lock_timeout_ms`, `pass_interval_ms`, `sealer_seen_limit_ms`, `oldest_unsealed_limit_ms`, `spool_root`, `sealer_child_entry`) against 0d's `SealerOptions` and `LedgerWritableReaderOptions`. | Consistent: each key maps one to one to a 0d camelCase option (0e technical default T14). |
| S6 | 0d → 0e: `ledger_writable` security | 0e said it was SECURITY DEFINER; 0d makes it SECURITY INVOKER over its SELECT grant. | Fixed in 0e 2.7.4. |
| S7 | 0b2, 0c, 0d → 0e: the error-code union | 0e's union must hold every code the merged steps raise. | 0e's T-ERR-2 now reads each package's exported code list and walks the source; it no longer compares against a hand-written list. |
| S8 | near misses | `ledgerRecord` / `ledger_record` and `ledgerStatus` / `ledger_status` (Prisma model and table, intended); `granivan_test_role_x` / `granivan_test_role_` (an example and its prefix); `scramVerifies` / `scramVerifier` (a function and a value). | None needed. |

## Not checked

- Line-number citations between specs (`0d-spec.md:553-555` and the like). The revisions moved
  lines; each step re-reads its sources as built anyway (§13.3).
- Anything against merged code: 0b2 to 0f are unmerged, so every seam above is design against design.
