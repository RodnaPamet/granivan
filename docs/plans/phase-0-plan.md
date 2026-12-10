# Phase 0: plan for the remaining steps

> **Status: living design** — the plan for the steps of Phase 0 that had not merged on 2026-12-09. It is updated as steps merge; the phase file (`docs/roadmap/phases/phase-00-foundation.md`) and the register (`docs/roadmap/00-decisions.md`) win wherever they differ from it.

Written 2026-12-09 against `main` at 11ccc6c by a planning workflow (one analyst and one adversarial verifier per step group, then a writer, a completeness critic and a reviser). Two housekeeping PRs that are not roadmap steps are labelled H1 and H2, so they cannot be confused with the merged steps 0a and 0b. The working tree is fb21225, which has no diff against 11ccc6c. Every claim below cites a file I read or comes from a verified group result. Where an analysis and its verification disagreed, the verification wins. I settled one conflict myself: npm 11 install scripts, see §6. This revision applies the critic's gaps that I could confirm in the files. The list at the end names what was not applied, or was applied only in part, and why.

---

## 1. Where we are

- **Merged:** 0-pre (c23bde8), 0a (939baf9, #2) and 0b (11ccc6c, #8). Their notes are `docs/implementation-notes/2026-12-08-step-0-pre.md`, `2026-12-09-step-0a.md` and `2026-12-09-step-0b.md`.
- **Required checks:** `lint, typecheck, test-ts, test-py, roadmap, audit, schema-drift, required-checks` (`.github/workflows/ci.yml:3-4`, `tests/guards/required-checks.test.ts:6`). Read from the API on 2026-12-09: the `main` ruleset (id 29114388, active) requires all eight by name, requires a PR, and blocks force pushes and deletion. That is OA-30 as it stands today; no file in the repository records it yet (§6).
- **Dependabot:** #3–#7 (python 3.12.16 → 3.15.0 in the five `py/*` Dockerfiles) are closed, and no PR is open. Without `ignore` entries Dependabot will open them again; see §6, row 1.
- **Remaining:** 10 steps, all Significant (`phase-00-foundation.md:158`, `:160-168`): 0a2, 0b2, 0c, 0c2, 0d, 0d2, 0e, 0f, 0H-review and 0H-evidence.
- **Next:** 0a2 is the only step whose dependencies have all merged. Every other step stops under its own read-as-built check (§13.3, `02-architecture.md:1490-1495`) until the step before it merges.
- The phase banner still says "no step in this phase has started" (`phase-00-foundation.md:3`).

---

## 2. Order of work

Each step is one session and one PR (G34, `02-architecture.md:1366`). The depends-on column below is the one stated in the steps table (`phase-00-foundation.md:154-168`). I checked it against what each prompt actually reads. No hidden dependency breaks this order, and every extra read sits upstream on the critical path:

- 0e reads 0b2's Clock.
- 0f reads 0a2's `.secret-patterns` and its lint plugin, and 0b2's Clock.
- 0d2 reuses the Python Postgres driver that 0c has to choose, because 0c's pytest fixture needs one (`phase-00:1001-1013`).

| # | Step | Title | Depends on (stated → as read) | Class | Size | Blocked by an owner item |
|---|---|---|---|---|---|---|
| H1 | Housekeeping PR (not a roadmap step) | Dependabot ignores, `docs/decisions/OD-64.md`, phase banner | — | Standard | S | nothing |
| H2 | Roadmap-amendment PR (not a roadmap step) | New OD rows OD-86 to OD-91 (§3) and OD-92 to OD-93 (two later answers), the 7d or 8f3 prompt amendment for the live brake (Q18), the §3.3 row for database credentials (Q19), and stale text (§6) | — | Standard (docs only) | S | nothing: Q18 and Q19 ruled (OD-90, OD-91) |
| 1 | **0a2** | Repository rules, guard helpers, CLAUDE.md | 0a | Significant | L | OA-30 is confirmed (read 2026-12-09); record it in the note. Q4 (similarity-scan SHAs) only if the session cannot read github.com. Q2 ruled (OD-87). |
| 2 | **0b2** | Money, quantity, ContractId, clock, display vectors | 0b, 0a2 | Significant | XL | nothing (OCC spec access, if unreachable) |
| 3 | **0c** | Database, account seam, test harness | 0b2 (+0a2 helpers) | Significant | XL | nothing: Q3 and Q19 ruled (OD-88, OD-91) |
| 4a | **0d** | Ledger core | 0c (+0b2 Clock) | Significant | XL | nothing: Q1 ruled (OD-86) |
| 4b | 0c2 | Migration safety and schema guards | 0c | Significant | M | OA-30: add `migration-safety` after its first run |
| 5 | **0e** | Process skeletons, paper/live split | 0c, 0d | Significant | L | nothing (Q15 has a default; Q18 is a roadmap amendment, not a 0e blocker) |
| 6a | **0f** | Job queue, observability, shutdown, egress scan | 0e (+0a2, 0b2) | Significant | XL | nothing, if Q2 was settled at 0a2 |
| 6b | 0d2 | Python ledger client, cross-language chain | 0d (+0c driver) | Significant | L | nothing |
| 7 | **0H-review** | Hardening review | 0a2, 0c2, 0d2, 0f | Significant | XL | the drill part of Q1 (sealer topology); Q5 if 0d's guard refuses tamper code |
| 8 | **0H-evidence** | Operational evidence | 0H-review | Significant | M | nothing |

**Critical path (8 PRs, the bold rows):** 0a2 → 0b2 → 0c → 0d → 0e → 0f → 0H-review → 0H-evidence.

**Steps that can run in parallel sessions:**
- The two non-roadmap PRs (H1 and H2) can run alongside 0a2. H2 must merge before any later file cites an OD id it adds, because `scripts/roadmap/check-ids.mjs:2-8` requires every OD id cited under `docs/roadmap/`, `docs/facts/` and `docs/decisions/` to resolve to a row.
- **0c2 alongside 0d**, both after 0c. Merge 0c2 first if you can. Its `migration-safety` job then judges the ledger migration from that migration's first run, instead of 0d having to pass it on rebase.
- **0d2 alongside 0e and 0f**, after 0d. Whichever of 0d2 and 0f merges second wires the Python `LEDGER_PAYLOAD_SECRET` check (`phase-00:1412-1415`, `1685-1687`).

### 2.1 Rules for every step's PR

- **Lockfiles are regenerated, never hand-merged.** 0d2, 0e and 0f each add dependencies: Python (asyncpg-stubs, pydantic-settings, PyYAML) and npm (pg-boss, `@opentelemetry/api`). Setup runs `npm ci` and `uv sync --all-packages --frozen` (`.github/actions/setup/action.yml`), so a stale lock fails CI. The PR that merges second rebases, runs `uv lock` or `npm install` to regenerate `uv.lock` or `package-lock.json`, and re-runs the whole of CI.
- **G50 timing.** Every CI job has `timeout-minutes: 10` (`ci.yml:30,54,66,79,93,106,122`), and p90 must stay at or under 15 minutes. Each PR records its own job durations against the 10-minute limit and quotes the most recent `ci-wall-time` p90. Slow suites (0H-review's attack and mutation runs, its drills, 0H-evidence's timing) run in their own non-required workflows, never inside `test-ts` or `test-py`.
- **Guard populations come from git.** Every new guard reads `repoFiles()` (`tests/guards/lib/repo-files.ts`, until 0a2 moves it), never a directory walk.
- **Decision files.** §10 says `docs/decisions/` holds "one file per OD that is settled, or whose default a step applied; the file says which" (`02-architecture.md:1226-1227`). §13.5 (`:1513`) covers settled ODs. A step that applies a default writes the default-applied file, as 0a did for OD-32 (`docs/decisions/OD-32.md`).
- **Hardening ticks.** An item with no proof stays unticked (`02-architecture.md:1509`). Where the proof belongs to a later step, use the repository's dated deferral marker (`tests/guards/lib/deferrals.ts`; the date is parsed and the guard fails once it has passed).

---

## 3. Decisions

**Ruled 2026-12-09.** The owner answered every question in §3.1 and §3.2 on 2026-12-09 and chose the recommended default each time. Q1, Q2, Q3, Q18 and Q19 became OD-86, OD-87, OD-88, OD-90 and OD-91, settled, each with a file under `docs/decisions/`. Q11 became OD-89, which stays open until Step 5f; its Phase 0 part is ruled (the column is kept and no LIVE account row is written in Phase 0). OD-32, OD-54 and OD-64 are settled. Two later answers that day became OD-92 (after Step 7d the desk's live connection is gated by the `desk` role's grants only) and OD-93 (the live account id file is mounted into `executor-live`, `validator-live`, `ibkr-orders-live` and `ibkr-read-live`). Q4, Q5 and Q6 to Q17 are technical defaults that each step applies and records in its own PR. The tables below keep the questions as they were put.

The register's highest OD id at 11ccc6c is OD-85, so the next free id is OD-86 (`docs/roadmap/00-decisions.md`). The ids below are proposals for the H2 roadmap-amendment PR. Re-read the register before using them in case another PR has taken them. Each row gets its decision file when the owner rules or when a step applies the default (§2.1).

### 3.1 Blocking or stop-class

| Q | Register | Question in plain words | Default | Default may ship? | Blocks |
|---|---|---|---|---|---|
| **Q1** | OD-86 (settled) | **How should "ledger writable" work when several processes seal into one chain?** Each process (worker, validator, executor, registrar, updater) has its own spool and its own sealer (`phase-00:1208-1213`), but `ledger_status` holds one row per chain (`phase-00:1227-1230`). A stalled executor sealer is hidden by the worker sealer's fresh row, so the executor reads WRITABLE while its records go unsealed, which defeats G25. Five points to settle together: (a) key `ledger_status` by (chain, sealer), or keep one row per chain; (b) the status table is updated in place, while §3.4 says "the ledger tables are append-only" and that `ledger_status` "is written by the Recorder jobs in `worker`" (`02-architecture.md:197-201`); (c) one failed seal attempt should read UNWRITABLE, as the 0H drill expects (`phase-00:1826-1828`), not only a stale row; (d) where `oldest_unsealed_at` gets its time, since a spool line carries none; (e) which chain readyz asks about (0e item 7 names none, `phase-00:1530-1533`). Also: can the sealer run as its own process, or be paused, so the 0H SIGSTOP drill (`phase-00:1833-1836`) stops it without freezing the writer? | One row per (chain, sealer), written through its own SECURITY DEFINER function, and not append-only. UNWRITABLE when the latest attempt failed or the row is stale. `oldest_unsealed_at` is the database time at which the sealer first saw the oldest unsealed line. readyz reads the calling process's own row on the `system` chain. The sealer loop is a component that can run as a child process. Correct §3.4 in the same PR. | No. It changes §3.4 and the 0d spec. | **0d** (migration shape), plus 0e readyz and the 0H-review drills |
| **Q2** | OD-87 (settled) | **May the secret scanner's raw-hex Ed25519 rule fire only when the hex sits next to a key-like name, or is in PEM or PKCS#8 form?** 0a2 asks for "raw hex of 64 bytes" (`phase-00:564-565`). That shape equals every hex signature, and a 32-byte seed equals every SHA-256 and content id (`packages/core/src/content-id.ts:47-51`). It also matches the RFC 8032 fixture (`packages/core/src/fixtures/rfc8032-ed25519.json`). From 0f on, a hit refuses ledger records (`LEDGER_PAYLOAD_SECRET`) and drops log lines. | A raw-hex rule anchored on a key-like name, plus PEM and PKCS#8. The shared vector file proves no hit on SHA-256 values, content ids, public keys or signatures. The fixture moves to `tests/fixtures/secrets/`. | Yes, as an adapt recorded in the PR. Rule on it now because 0f inherits it. | 0a2 (pattern file); 0f |
| **Q3** | OD-88 (settled) | **May the worker role INSERT trigger holds into `trading_trigger`?** §3.4 lets the worker write "trigger holds it detects" (`02-architecture.md:181`). 0c's guard fails any migration that grants desk or worker INSERT or UPDATE on `trading_trigger` (`phase-00:986-992`). Step 1R requires this settled before 1g0 (`phase-01:383-387`). | The guard refuses UPDATE (clears) for desk and worker, and refuses INSERT for desk only. The alternative is to put holds in their own table. | Yes, recorded. 1R will not loosen the guard itself. | 0c guard design; 1g0 at the latest |
| **Q4** | — | **Similarity-scan commit SHAs.** 0a2 pins each copyleft or unlicensed source repository to a commit "you read". Step 0a's session could not read other GitHub repositories (`2026-12-09-step-0a.md`, Decisions bullet 1). | The session pins with `git ls-remote` if it can. If it cannot, it stops on that one item and asks you. Not checked from this session. | Stop on that item only | 0a2 (one item) |
| **Q5** | — | **Where may tamper and drill code live?** 0d's single-writer guard has no allowlist and covers any file that writes the ledger tables (`phase-00:1268-1272`). 0c allows superuser connections only under "a `tests/tamper/` directory" (`phase-00:1010-1013`). | Tamper tests go in `packages/ledger/tests/tamper/`, which satisfies both rules. 0c defines one tamper directory per test root: `tests/tamper/` for TS and `tests/py/tamper/` for pytest, because pytest only collects from `py/` and `tests/py/` (`pyproject.toml:51-54`, `scripts/ci/lib/population.ts`). Drill scripts call those helpers. | Becomes a stop only if 0d's guard, as built, refuses this | 0d, 0H-review |

### 3.2 Non-blocking (the default may ship)

| Q | Register | Question | Default | Step |
|---|---|---|---|---|
| Q6 | OD-54 | Paper and live storage | (b): one cluster with two databases. The default may ship (`00-decisions.md:203`). Settled on 2026-12-09; `docs/decisions/OD-54.md` exists and 0c writes no file. Phase 1 asks for it to be decided by 0c (`phase-01:48`). | 0c |
| Q7 | — (G33) | Licences in the current or incoming dependency tree that the planned allowlist lacks: BlueOak-1.0.0 (glob 15.0.3, minimatch 11.0.12, graceful-fs, path-scurry, @isaacs/nonrecursive-glob-match); CC-BY-4.0 (caniuse-lite); the 0c Prisma tree (EPL-2.0 elkjs; Unlicense robust-predicates and postgres; `MIT and ISC` @visx/vendor). Also: how to read "MPL-2.0 as a dependency only". | Version-pinned exceptions, each with a reason, and the allowlist ids unchanged. MPL-2.0 files are never vendored, which the similarity scan enforces. Alternatively, add BlueOak-1.0.0 to the list. | 0a2, 0c |
| Q8 | OA-30 | New required checks: `change-class` (0a2, in its own workflow) and `migration-safety` (0c2). A workflow outside `ci.yml` cannot sit in the aggregate's `needs`. | You add each name after its first run. Requiring only the `required-checks` aggregate would save edits for jobs inside `ci.yml`, but not for `change-class`. | 0a2, 0c2 |
| Q9 | — | Python Postgres driver | asyncpg 0.32.0 (Apache-2.0, read from PyPI today). It is async-only and ships no `py.typed`, so pyright strict may need asyncpg-stubs. psycopg 3.3.10 is LGPL-3.0-only and is excluded. | 0c chooses; 0d2 records the fact |
| Q10 | G42 | A new workspace `packages/db` (§10 has no row for it, `02-architecture.md:1191-1229`), and whether it is soak-frozen. | Create it, add a §10 row and the Significant path rule. Review its G42 status at 0H-review. | 0c |
| Q11 | OD-89 (open until 5f; Phase 0 part ruled) | Is the live broker account number ever stored in `granivan_live`? §3.3 keeps it in an owner-only file (`02-architecture.md:169`), while 0c adds a column. Also: plain or keyed hash in records (`phase-05-ibkr.md:1342-1346`). | Keep the column but populate no LIVE row in Phase 0. Decide before Step 5f. | 0c (note), 5f |
| Q12 | — (adapt, recorded in 0c) | 0c item 3 lists nine base names plus the migrator (`phase-00:948-953`). Its hardening line says "every §3.4 role" (`phase-00:1054`), and §3.4 has fifteen rows (`02-architecture.md:180-194`). The roles `collector`, `heartbeat`, `backtest`, `licence_purge` and `library` are in the table, so the sentence "a step that needs a role this table lacks adds the row" (`:198-199`) does not justify leaving them out. | Create every trading-database role of §3.4 per binding (the nine, `migrator`, `collector`, `heartbeat`, `backtest`, `licence_purge`), with CONNECT on their own binding and no table grants until a step needs them. `library` belongs to the library database (OD-71) and is out of scope. Record this in 0c's read-as-built section as an adapt. | 0c |
| Q13 | — | Postgres major version; Prisma version | Postgres 18.7, pinned by digest. Prisma 7.10.1: npm's `latest` tag today is 8.0.0-rc, a release candidate. | 0c |
| Q14 | new codes | Ledger edge cases: a spool_id that repeats with different content; an unknown chain_id; the database clock moving backwards; which roles may read the ledger, and which role the verifier connects as | Stop with `LEDGER_SPOOL_CORRUPT`. Refuse with new codes `LEDGER_CHAIN_UNKNOWN` and `LEDGER_CLOCK_REGRESSION`. SELECT for the five appending roles only. The rows go in §6.3.1. | 0d |
| Q15 | — | 0e's process tests need `/run/secrets` and a database actually named `granivan_paper`. Prepare them with sudo in CI, or let a main take a secrets-root or config argument? | Prove refusals at loader level with an injected root. Spawned tests cover only LIVE_NOT_ENABLED, readyz and SIGTERM, against a `/run/secrets` prepared with sudo and a database bootstrapped in CI. A database that does not answer at start exits with a code. | 0e |
| Q16 | — | Worker heartbeat for schedules that run only in market hours; the date in the deferral marker on the broker account-shape fact | Measure staleness from the last due occurrence. On-demand classes opt out explicitly. The date is the planned 1b start, which you may move. | 0f |
| Q17 | G34 | Split 0f or 0H-review? | No: one PR each. If a session runs out, the rest becomes a named blocker. | 0f, 0H-review |
| **Q18** | OD-90 (settled), under OD-65 | **Which step retires `LIVE_BINDING_ENABLED`?** 0e puts it in soak-frozen `packages/core` and says "Step 7d replaces it with the promoted-manifest check" (`phase-00:1492-1495`). 7d's prompt never names it: it builds `MANIFEST_NOT_PROMOTED` and replaces only the live-migration flag (`phase-07-operations.md:850-938`, items 4-5). 8f3 raises only the 1g LIVE-authority constant and the 8f2 owner-order constant (`phase-08-desk-web.md:1389-1417`). OD-65 (a) says 13b then "changes no source file" (`00-decisions.md:214`). As written, every live process would still refuse with LIVE_NOT_ENABLED at 13b, and lifting that would need an unplanned edit to soak-frozen code (G42). | Amend 7d's prompt so the promoted-manifest check removes the constant, matching 0e's own text. 7d is before the soak, so OD-65 holds. Alternative: add it to 8f3's list of constants raised before the final soak segment. 0e keeps the constant exactly as specified. | H2 roadmap PR; binds 7d or 8f3 |
| **Q19** | OD-91 (settled) | **How do the database LOGIN roles authenticate, and where do their passwords live?** 0c creates per-binding LOGIN roles and a migrator (`phase-00:948-958`, `983-984`) but gives no source for a password. §3.3 has no row for database credentials (`02-architecture.md:154-174`). 7c's `deploy/secrets.yaml` list names none (`phase-07-operations.md:752-757`). 0e's rules (one file per secret, a binding token in each name, the same value refused under two keys; `phase-00:1496-1521`) must carry them. | SCRAM-SHA-256. Bootstrap generates one password per LOGIN role, written to one secret file per role, named with the binding as its last token (`db-<base>-paper`, `db-<base>-live`). The migrator's file is mounted in no service. CI uses throwaway values generated per run, never committed. 0e's config reads a password from a secret file path, never from the connection URL. Add a §3.3 row and a line for 7c. Not checked: the default `pg_hba` auth method of the pinned Postgres image. | 0c (bootstrap), 0e (config), 7c (secrets.yaml) |

### 3.3 Existing ODs (no new id)

- **OD-32** (container runtime): default applied by 0a; settled 2026-12-09 as Docker Desktop for Mac (`docs/decisions/OD-32.md`).
- **OD-64** (development spend cap): default applied by 0a (`deploy/dev-model-budget.yaml:1`); settled 2026-12-09 as option (a) (`docs/decisions/OD-64.md`).
- **OD-54**: see Q6. Settled 2026-12-09 as option (b) (`docs/decisions/OD-54.md`).
- **OD-65**: default (a) carries Q18.

### 3.4 Not owner decisions (recorded so nobody waits on them)

- **Step order** follows the depends-on column, not a choice of yours.
- **Migrator naming.** §3.1 makes every §3.4 role exist "once per binding with the binding in its name" (`02-architecture.md:110-114`), and `migrator` is a §3.4 role (`:192`). So the roles are `migrator_paper` and `migrator_live`. The prompts' single `granivan_migrator` (0c `:952`, `:983`; 0d `:1174`; 0f `:1617`) reads as "the migrator of the binding". 0c item 3 says it "owns every table of its binding's database" (`:952-953`).
- **§6.3.1 rows for new codes** are required by the document itself (`02-architecture.md:812-816`).
- **The hardening report location** is `docs/hardening/phase-0.md` (§10, `02-architecture.md:1228`). 1R reads it (`phase-01:340`).
- **Tail truncation by the superuser** is already covered by OD-19 (`00-decisions.md:168`), whose default may ship.
- **TEMPORARY on the databases:** revoke it. That is a fix, not a choice.
- **0b2 display glyphs:** the implementer applies §9.5 literally and records the reading.

---

## 4. Owner actions (ordered by lead time)

No file records the status of any OA, so every status below is "not checked" unless stated otherwise.

| When | Action | Register | Needed by |
|---|---|---|---|
| Done (read 2026-12-09) | `main` is protected: a PR is required, the 8 check names are required, force pushes and deletion are blocked (`00-decisions.md:685-691`). Still to do: a session records it (a line in 0a2's note, or a dated CI- fact). | OA-30 | Before 0a2 merges |
| Now, weeks of lead time ("Start on day one", `00-decisions.md:697-722`, orders 1-9) | OA-6 ThetaData; OA-14 Alpaca data terms; OA-3 IBKR (with the OA-1 question); OA-13 Anthropic; OA-5 TypeSafe; OA-15 counsel with OA-7; OA-8 tax adviser; OA-4 Alpaca index options (send with OA-14); OA-9 Apple Developer Program | OA-6, -14, -3, -13, -5, -15, -7, -8, -4, -9 | 2a, 2a, 5b, 11H-review, 10e, 12a/13a, 6d2, 17a, 7c |
| Now, days of lead time | Order the Mac, a USB UPS, and a heartbeat account with SMS and phone. Power-on start needs macOS 26.5+ on a Mac mini 2024+, Mac Studio 2025+ or iMac 2024+ (MH-14; see MH-19/MH-20). Healthchecks.io SMS and phone need the USD 20 a month Business plan (MH-28). | OA-10 | Step 1i |
| Now (orders 12-16, 19, 20) | OA-16 Apple ID and second device; OA-18 relicence confirmation; OA-17 second IBKR two-factor method (after OA-3's I6 answer); OA-12 subscriber status (standing); OA-11 funding (after OD-47's floor); OA-26 second paper account; OA-23 backup custody | OA-16, -18, -17, -12, -11, -26, -23 | 4h, 8b1, before 13a, standing, before 13b, 4e, 7b/7e |
| Now, hours to days | Alpaca paper account with options level 3, plus paper keys | OA-20 | Step 1b |
| Soon (under an hour) | Claude and Jev development keys with caps. No Phase 0 test uses a key (`phase-00:51`). | OA-19 | First use is Phase 10 |
| Soon, no OA exists | Create and name the Tailscale tailnet. The name becomes the WebAuthn rp_id, so renaming it later orphans passkeys (UI-28), and the names appear in Certificate Transparency logs (MH-21). | none (raise one) | Step 1h |
| Done (2026-12-09) | OD-32, OD-64 and OD-54 settled; Q18 and Q19 ruled (OD-90, OD-91). | OD-32, OD-64, OD-54, OD-90, OD-91 | 0c |
| During 0a2 | Confirm that no self-hosted runner is registered for the repository or the organisation (MH-24). Supply the similarity SHAs if asked (Q4). After merge, dispatch `similarity-scan` once if the session cannot. Not checked whether a session's token may dispatch a workflow. | — | 0a2 exit |
| After 0a2's first run | Add `change-class` to the ruleset | OA-30 | 0a2 merge |
| Done (2026-12-09) | Q1 ruled | OD-86 | 0d |
| After 0c2's first run | Add `migration-safety` to the ruleset | OA-30 | 0c2 merge |
| During Phase 1 | OA-21 data subscriptions; OA-1 and OA-2 (IBKR settings and second username, needed by 5a0 during Phase 2) | OA-21, -1, -2 | 2a/2c, 5a0 |
| During the soak | OA-22 and OA-24 (model accounts, library material) | OA-22, -24 | 10a, 12a |

---

## 5. The remaining steps

Severity key: **stop** needs your ruling; **adapt** is a mechanical reading recorded in the PR; **note** is information only. Paths in the "Reading" column are what to build.

### 5.1 Step 0a2: repository rules, guard helpers and CLAUDE.md

**Goal.** Secret scanning, a licence allowlist, a weekly similarity scan, CLAUDE.md files, the change-class check, guard helpers, the local ESLint plugin (`local/no-retrying-http`) and a runs-on guard (`phase-00:544-667`).

**Read-as-built differences (verified)**

| Sev | Prompt assumes | As built | Reading |
|---|---|---|---|
| adapt | Helpers are new under `tests/helpers/` and lifted as they are | `tests/guards/lib/repo-files.ts` exists (20 lines, a repo-relative API), and 8 guards import it | Move it to `tests/helpers/repo-files.ts`, keep granivan's API, add `listGitFiles(cwd)`, and repoint the 8 importers. Record the departure from "as is". |
| adapt | inflect's helpers compile unchanged | Under granivan's tsconfig (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), inflect's `source-blocks.ts` has 18 tsc errors, and inflect's `repo-files.ts:93` fails `preserve-caught-error` | Make minimal type-only edits, port inflect's tests (`tests/unit/source-blocks-helpers.test.ts`, `strict-mock.test.ts`), and list each edit. |
| adapt (Q2) | Ed25519 keys appear as raw hex | Hex of that shape is everywhere: the RFC 8032 fixture in `packages/core/src/fixtures/` (5×64 and 5×128 hex), `evals/canonical/vectors.json`, `uv.lock`, digests, `node.sha256` | A raw-hex rule anchored on a key-like name, plus PEM and PKCS#8. Move the fixture to `tests/fixtures/secrets/` and fix `ed25519.test.ts:14`. The real tree must scan clean with no skip list. |
| adapt | One pattern file feeds the hook and the CI guard | 0f's logger and egress scanner read the same file **in TS and Python**, by rule id (`phase-00:1648-1650`, `1676-1682`). inflect's file uses a leading `(?i)`, which Node 26 rejects. | Format `id \| regex \| flags`, restricted to the subset that JavaScript and Python `re` share, with stable ids and a test that compiles every pattern in both engines. |
| adapt | Allowlist ids plus exceptions | The lockfile holds BlueOak (5), CC-BY-4.0 (1), `Apache-2.0 AND MIT` (11 @swc/core-*), `(MIT OR CC0-1.0)`, and 8 UNLICENSED workspaces. Python metadata is mixed (classifiers and free text; jinja2 has only `BSD License`). colorama is win32-only (`uv.lock:655`). | Evaluate SPDX expressions, map Python licence text through one table, skip first-party packages, read `package-lock.json` (it covers darwin-only packages), and ship exceptions (Q7). |
| adapt | The path rule list (`phase-00:599-606`) | (1) It misses `py/core`, which G42 soak-freezes (`02-architecture.md:1404-1407`). (2) It misses the gate files: `.github/actions`, `.github/toolchain`, `.github/dependabot.yml`, the PR template, `jest.config.mjs`, `tests/setup`, `tests/guards`, `scripts/ci`, `eslint.config.mjs`, `eslint-rules`, `tsconfig.json` and root `pyproject.toml` (which holds the ruff and pytest settings). (3) It misses the files that change the resolved dependencies of every soak-frozen image: `package-lock.json`, `uv.lock`, `package.json`, `.npmrc`, `.nvmrc` and `.python-version`. Dependabot's npm and uv updates run at `/` (`.github/dependabot.yml`), so a bump changes only root lockfiles. That defeats the file's own promise that the rule "classes a bump under a money-path directory Significant" (`dependabot.yml:1-3`). (4) A rename reports only the new path. | Add all three groups. Match on directory boundaries. Classify both `filename` and `previous_filename`. Add planted-diff tests: every G42 path classes as Significant, and a lockfile-only diff classes as Significant. |
| adapt | A CI check reads the PR body and changed paths | `ci.yml:13-24`: depth-1 fetch, `contents: read`, default PR types, `cancel-in-progress`. The aggregate fails on a skipped need (`:131-149`). Adding `edited` to `ci.yml` would cancel CI on every body edit and pollute the G50 sample (`scripts/ci/ci-wall-time.ts:20`). | Put it in its own `.github/workflows/change-class.yml` with types `[opened, edited, synchronize, reopened]`. Read the body and files live with `gh api` under `pull-requests: read`, and exit 0 on push and dispatch. Make `required-checks.test.ts` check per workflow; today it reads only `ci.yml`. |
| adapt | `eslint-rules/` is CommonJS with a RuleTester test per rule | Jest runs only `**/*.test.ts`; the population counts only `.test.ts`; tsconfig does not include the folder; `no-require-imports` fails CJS; a `.test.ts` importing a `.js` file fails TS7016 | `eslint-rules/{index.js,rules/*.js}` with `.d.ts` declarations (or a typed `createRequire` wrapper). Add an eslint.config block that allows `require` there. RuleTester uses `tseslint.parser`. The real-config test runs ESLint in a child process, as inflect's does. |
| adapt | A pytest population helper "in py/core" | `py/core` is soak-frozen and uses a src layout; pytest's `pythonpath` is `tests/py` | `tests/py/repo_files.py`, plus a targeted ruff `S` noqa. |
| adapt | Pre-commit hook `scripts/detect-secrets.sh` | No hook manager exists; macOS grep has no `-P` | A thin bash wrapper around one Node matcher over staged blobs (`git show :path`). Install it with a `prepare` script that sets `core.hooksPath`; no new dependency. |
| adapt | `.claude/skills/` can just be added | `.gitignore` has no `.claude` entries, so worktrees and `settings.local.json` would enter repo-files and Jest | Add `.claude/worktrees/` and `.claude/settings.local.json` to `.gitignore` first. The two skills (`granivan-step`, `why-no-trade`) are written here, not vendored, so the port row's "pinned by commit and hash" rule (`phase-00:635-639`) does not apply. Say so in the note. If a skill is ever vendored, add the hash-pin guard then. |
| adapt (Q4) | Sources = the rows of 04-port-github whose licence column reads GPL, AGPL, LGPL or none | Column hits in `04-port-github.md`: lumibot (GPL-3.0, `:70,:71,:140,:206`), thetagang (AGPL, `:107,:168,:169`), jevbot (none, `:128,:131,:135`), alpaca-gatekeeper (none, `:130,:134,:136,:138`), nautilus_trader (LGPL-3.0, `:195-207`, `:268-277`), OpenAlice (AGPL in its licence cell, `:65`), swechencheng (`:407`), beancount (GPL-2.0, `:409`), bgizdov (`:412`), emmett (none, `:416`), vollib lets_be_rational C++ (no licence file, `:401`), and the GPL-3.0 IBC bundled in the gnzsnz image (`:95`). Named only in prose: optopsy (AGPL), gammagrid (AGPL), FinancePy (GPL) and optionlab (GPL) (`:144`, `:156`); Lean's Alpaca plugin, no licence (`:156`); tradememory's AGPL evaluator, mnemox-control (`:62`, `:269`). | Scan every licence-column hit plus every repository named in the prose, because G33 applies to both. Record exclusions with reasons: immudb (BSL-1.1, `:416`, not in the prompt's licence list); OptraBot (`:406`, no public repository to clone); IBC (archived, consumed as an image, never copied). Write down how the set was enumerated (the column filter plus a grep of the prose for "study-only", "no licence", "AGPL", "GPL", "unlicensed"). Note: the historical appendix (`04-port-github-appendix.md:21-54`, `:549`, `:664`) adds openJev-verdict-2.0, paradedb and VectorChord; say whether they are in or out. |
| note | Credential patterns for Alpaca, IBKR, ThetaData, Jev | No fact records a key shape; S1-1 says only "Bearer" | Anchor patterns on names. Where a vendor documents a shape, write a fact under an existing prefix (`build-facts.mjs:108-111`) and regenerate `01-facts.md`. |
| note | The guard-naming port row (`phase-00:100`) | None of items 1-9 asks for it | Add a small guard that refuses step-id names, or record why it is left out. |
| note | A "no vendor secret" guard covers the new workflow | `vendorSecretProblems` skips workflows that have no pull_request trigger (`tests/guards/lib/workflows.ts:53-55`) | Add a workflow-specific check: schedule and dispatch triggers only, and no `secrets.*`. |
| note | — | `deploy/licence-allowlist.yaml` is not §10's `deploy/licences.yaml` (the G19 data register, `02-architecture.md:1219`) | Add a header comment that says so. |
| note | The G7 rule covers the order path | The TS rule does not cover the Python money path (`py/broker_*`, G51) | In the CLAUDE.md index, mark the Python half "not yet enforced". |
| note | "The similarity scan has run once" (Exit, `phase-00:664-665`) | The scan runs only after merge, so the merged PR cannot carry the run | Record it in a `docs/facts/<date>-similarity-scan-first-run.md` CI- fact (the next free id at 11ccc6c is CI-4; take it with `--next` when writing), giving the run URL, the commit, the source count and the hit count. It goes in the next PR (0b2's, or a small follow-up). If the session cannot dispatch the workflow, that is an owner action (§4). |

**Tasks**
1. Read as built. Confirm OA-30.
2. Add the `.claude` entries to `.gitignore`.
3. Consolidate and lift the helpers (repo-files, source-blocks, strict-mock), with their tests and a temporary-repository test of the ignore semantics.
4. Add `tests/py/repo_files.py` and its test.
5. A guard: "no test hands the repository root to a directory walk". The population includes `scripts/**/test/*.test.mjs`. It detects only a hand-off of the root, so existing walks of subdirectories stay green.
6. The ESLint plugin and `local/no-retrying-http`, scoped to `services/executor`, `services/validator` and `packages/core`, with RuleTester and config tests.
7. Secret scanning: `.secret-patterns`, a pure matcher in `scripts/ci/lib/`, the hook, a guard over repo-files (binary files detected by content, not by path), the fixture move, and planted fakes for each family. The rename case needs a commit made with `-c user.name/-c user.email`.
8. Licence allowlist and checker as a step inside the `audit` job, reading Python metadata through `.venv/bin/python` or `uv run --frozen --no-sync`. Include a planted dependency with GPL-3.0 metadata that the checker must refuse (the prompt's test, `phase-00:641`).
9. PR template, plus the `change-class` workflow and lib, with the planted-diff tests above (G42 paths and a lockfile-only diff).
10. runs-on allowlist guard (only `ubuntu-24.04`).
11. Similarity scan: `deploy/similarity-sources.yaml` (repository, licence, commit; a required `min_token_run`) covering the source set above, a comparator with a planted fixture, and a weekly workflow with `issues: write` and no secrets.
12. Root CLAUDE.md with the G1-G52 index (at most 300 lines). Its guard parses §11 in TS (`check-ids.mjs` is `.mjs`) and scopes "exactly once" to the index. Plus six nested CLAUDE.md files.
13. The two skills (written here, not vendored).
14. The guard-naming guard.
15. Implementation note, facts, PR (Significant; rollback = revert). The first similarity run is recorded afterwards (see the note above).

**New dependencies.** None needed. husky 9.1.7 and jscpd 5.4.3 are optional; I recommend leaving both out.

**CI.**
- New workflow and job `change-class`: a new required check (OA-30).
- A licence step in `audit`, with no new name.
- `similarity-scan.yml`, scheduled and dispatched, not required.
- The `required-checks` guard is restructured to check per workflow.

**Risks.**
- Patterns so broad that people learn to bypass the hook with `--no-verify`.
- A path rule that misses a money path or a lockfile.
- A stale PR body.
- A required check that is skipped, which turns the aggregate red.
- Dependabot PRs, now Significant through the lockfiles, staying red until someone edits the body.

**Hardest to prove.**
- That the hook is installed in a real clone.
- That the similarity scan "has run once" (a recorded run, not a test).
- That no self-hosted runner exists (a settings fact).
- That a check actually blocks merges (that depends on the ruleset).
- That licences of platform-only packages are covered.

### 5.2 Step 0b2: money, quantity, contract identity, clock and display vectors

**Goal.** Exact decimal, `Money<C>`, Price, Quantity, ContractId, `notional`, OCC parse and format, an injected Clock, `local/no-wall-clock`, `local/no-float-money`, and at least 30 display vectors in TS and Python (`phase-00:786-908`).

| Sev | Prompt assumes | As built | Reading |
|---|---|---|---|
| stop | The 0a2 lint plugin and licence allowlist exist | Neither is on main | Merge 0a2 first, then repeat this check. |
| adapt | `packages/core/decimal`, `packages/core/clock` | The package keeps its modules flat under `src/`, and `packages/core/schemas/decimal.ts` (a Zod `decimalString` builder) already exists | Use `packages/core/src/{decimal,money,price,quantity,tick-table,contract-id,occ-symbol,clock,display}.ts` and `py/core/src/granivan_core/*.py`. Name the single-seam exemption exactly. |
| adapt | A ruff banned-api entry bans `float()` | ruff 0.17.6 TID251 does not flag calls to the builtin `float` (tested) | Use TID251 for the wall clock and for `decimal.getcontext/setcontext/localcontext`. Ban float with a pytest AST guard over `py/core/src` and `py/broker_*/src` that allows `isinstance(…, float)` (`canonical_json.py:108`). The tests' `float("nan")` (`test_canonical_json.py:53-54`) are out of scope. |
| adapt | Nothing outside the clock reads wall time | Three sites do: `scripts/ci/ci-wall-time.ts:15`, `tests/guards/deferrals.test.ts:5`, `quarantine.test.ts:5`. `ci-wall-time.yml` runs without `npm install`. | Migrate all three. `ci-wall-time.ts` imports `packages/core/src/clock.ts` by relative path, and `clock.ts` stays free of npm imports. Also expose a **monotonic** reader for 0f's shutdown budgets and 5b's freshness checks (`phase-05-ibkr.md:698-699`). |
| adapt | `no-float-money` recognises Money, Price, Quantity and decimal strings | ESLint runs without type information, and `assertDecimalString` returns a plain string | Typed linting for `packages/**`, `services/**` and `apps/worker/**`, plus a `DecimalString` brand. Record that only branded values are proved. |
| adapt | The lint scope "under packages/ and services/" (`phase-00:851-854`) covers the price code | §10 puts "exit rules" in `apps/worker` (`02-architecture.md:1195`), and those rules handle prices. The quarantine money path does not cover `apps/worker` either (`tests/guards/lib/quarantine.ts:4`). | Extend `local/no-float-money` to `apps/worker/src`. `apps/desk` renders preformatted strings through the display formatter, so leave it out and say so. Flag the quarantine scope for 1R. |
| adapt | Quantity is an integer | §4.1 makes quantities strings (`02-architecture.md:258-260`); the schema guard refuses numbers for `qty`/`quantity` (`schema-mappability.ts:26,118-122`) | A class wrapping bigint or int, serialised as a scale-0 decimal string checked by `assertDecimalString`. `decimalString('quantity')` is a schema builder, not a serialiser. |
| adapt | Money serialises through toJSON | `canonicalJson` refuses BigInt and class instances and never calls toJSON (`canonical-json.ts:118,143`) | An explicit `toCanonical()` that returns a plain object, plus a test that a raw instance is refused. |
| adapt | The type tests prove the rules | `@ts-expect-error` needs a description of at least 10 characters (typescript-eslint strict). A phantom-generic Money compiles across currencies, and branded-bigint × brand compiles (tsc probe). | Money carries `readonly currency: C` plus a runtime `CURRENCY_MISMATCH`. Price and Quantity are object types. Add descriptions and positive controls. |
| adapt | Hardening "no tick size is hard-coded outside a dated tick table" (`phase-00:899`) | G36 rejects a source grep as evidence (`02-architecture.md:1370`) | Behavioural proof: a test injects a dated test table with a different XSP tick and asserts that the fixture's rounding and the formatter's output both change. Mutation: hard-code `0.01` in the rounding path and that test fails. |
| adapt | Hardening "a ContractId cannot be built from an OCC symbol alone" (`phase-00:844`, `900`) | A type-level property | A type test in the typecheck population: `@ts-expect-error` on building a `ContractId` from an `OccSymbol` with no multiplier, style, settlement or settlement time. Also a runtime test that the parser returns `OccSymbol`, and that `ContractId` parsing without a multiplier is refused. Mutation: add a default multiplier, and the `@ts-expect-error` goes unused and fails tsc. |
| note | "One test table", while SPX needs a tick table | MK-2 gives SPX 0.05 / 0.10 (`03-options-market-rules.md:6`) | Ship a second dated SPX table, or a dated id that Step 2d fills. Record which. |
| note | An OCC fact file | No symbology fact exists. `build-facts --next MK` gives MK-27. | Write MK-27 before the parser. If the OSI spec cannot be reached, ask rather than cite from memory. |
| note | Library defaults round the same way | decimal.js uses precision 20, HALF_UP; Python's default is precision 28; Python prints `-0.00` and `1E-8`, which the grammar refuses | A decimal.js clone at precision 34, HALF_EVEN; an explicit Python Context; fixed notation; normalise -0; cross-language rounding vectors. |
| note | tsd or expect-type | tsd 0.33 bundles TS 5.9 | Plain `@ts-expect-error -- reason`. expect-type 1.4.0 is optional. |
| note | Mutation proof | The harness arrives only in 0H | Run the mutations by hand and list the failing tests in the PR. |
| note | Display vectors are a 3-tuple (§9.5) | The prompt adds a context field | Use a 4-tuple of strings only, and update `evals/README.md`. |
| note | — | Formatters in core mean every display tweak resets the soak (G42) | Choose where they live and record the trade-off. |

**Tasks.**
1. Read as built (0a2's layout, the scope of the eslint-rules tests).
2. MK-27 fact; regenerate `01-facts.md`.
3. Choose the Instant and calendar-date representations and add the `DecimalString` brand. These come first because everything below depends on them.
4. Decimal wrapper in both languages, plus `evals/money/vectors.json`.
5. Money and FX.
6. Price and Quantity.
7. Tick tables, plus the injected-table test that proves no hard-coded tick.
8. ContractId with the XSP and SPX fixtures and `notional` (XSP 1 @ 1.25 = USD 125.00), plus the type test for "not from an OCC symbol alone".
9. OCC parser and formatter in both languages, returning `OccSymbol`, never a ContractId.
10. Clock (system, Fixed, Stepping, monotonic).
11. `local/no-wall-clock` plus TID251, and the migration of the three sites.
12. `local/no-float-money` (packages, services, apps/worker) plus the Python AST guard.
13. Display formatter and `evals/display/vectors.json`.
14. Exports, CLAUDE.md files (create `py/core/CLAUDE.md`), note and PR. Record the first similarity-scan run here if it was not recorded earlier (§5.1).

**New dependencies.** decimal.js 10.6.0 (MIT; latest release read today). `@typescript-eslint/utils` 8.75.0 (MIT; today only a transitive dependency, now pinned directly). expect-type 1.4.0 is optional (Apache-2.0).

**CI.** No new check. `lint` gains typed linting for `packages/**`, `services/**` and `apps/worker/**`, so record the duration change (§2.1). ruff `select` gains TID251.

**Risks.**
- Rounding that differs between the languages (Python operators use the thread-local context).
- decimal.js returning NaN or Infinity where Python raises.
- A multiplier taken from a default.
- Typed linting slowing `lint`.
- One very wide PR on soak-frozen code.

**Hardest to prove.**
- The mutation item (run by hand only).
- Tabular figures.
- Rounding agreement beyond the listed vectors.
- Implicit rounding beyond 34 digits, in both languages.

### 5.3 Step 0c: database, account seam and test harness

**Goal.** `granivan_paper` and `granivan_live` in one cluster; `<base>_<binding>` roles; forward-only migrations applied by granivan's own runner (OD-94, 2026-12-10), with no migrate on start; the `account`, `database_binding` and `owner_command` tables; the append-only helper; the grant manifest; schema guards; real-Postgres harnesses in Jest and pytest with a reaper (`phase-00:912-1073`).

| Sev | Prompt assumes | As built / issue | Reading |
|---|---|---|---|
| stop | 0b2 (Money) and the 0a2 helpers exist | Neither | Wait. |
| adapt | Postgres can be added to `test-py` | `test-py` runs with `npm-install: 'false'` (`ci.yml:84`), so it has no Prisma CLI | The Python fixture applies `prisma/migrations/*/migration.sql` itself in order (it needs no client), or the job sets `npm-install: 'true'`. |
| note (adapt if tightened) | "Allow its host and port in the outbound-socket guard" (`phase-00:931-934`) | Both guards already have the seam: `GRANIVAN_TEST_DB_HOST` admits named hosts, and loopback is always allowed. They match on **host only**, on any port (`tests/setup/network-guard.ts:6,21-29`; `tests/py/netguard.py:5,17,29-32`). | Use a service `ports:` mapping on loopback and change nothing, recording that the "and port" half cannot be met as built. Or tighten both guards to host:port, with a planted-connection test in each language. |
| adapt | Jest global setup; scripts under `scripts/db` | No `globalSetup`. tsconfig includes only `scripts/ci`. `quarantine-runners.test.ts:19-23` spawns a child Jest that would run setup again. | Wire `globalSetup`, give the child an env flag (or use projects), and add `scripts/db` and `prisma.config.ts` to tsconfig with a type-module `package.json`. |
| adapt | A single `granivan_migrator` | §3.1 requires `migrator_paper` and `migrator_live` (§3.4 above) | Use the migrator of each binding, and say so in the PR. The same reading applies in 0d and 0f. |
| adapt (Q12) | Nine base names plus the migrator (item 3, `:948-953`) against "every §3.4 role" (`:1054`) | §3.4 has 15 rows | Per Q12: create every trading-database role of §3.4, and record the adapt. |
| adapt (Q19) | Bootstrap creates LOGIN roles | No credential source anywhere in the roadmap | Per Q19: SCRAM-SHA-256, generated per-role secret files named `db-<base>-<binding>`, CI values generated per run, nothing committed. |
| adapt | Bootstrap creates "the two databases" | §4.14 puts `device_registry` in a third database, `granivan_authority` (`02-architecture.md:533`), and Phase 4 puts `mandate` there too (`phase-04:436`). §3.4's `library` role writes a library database (OD-71). | The bootstrap and role scripts iterate over a declared list of databases, which holds only the two trading databases in 0c. Note that 4h/4c add `granivan_authority` and Phase 12 the library database, each with its own roles. The authority-grant guard must read the migrations of every database on the list. |
| adapt | Migrations grant to `<base>_<binding>` | One migration set runs against both databases, so per-binding names would need dynamic SQL, which the grant guard cannot read | Grant to NOLOGIN group roles named by the bare base (`desk`, `worker`, …). The LOGIN roles `<base>_<binding>` are members of them. CONNECT is granted only to the matching binding's LOGIN roles. |
| adapt | `database_binding` written by the migration | The same SQL runs on both databases; clones are named differently; TEMPLATE copies neither the database ACL, nor its COMMENT, nor its GUCs | The migration reads a marker that bootstrap sets (for example `ALTER ROLE migrator_<b> SET granivan.binding`) and refuses when it is absent. Build one template per binding. |
| adapt | Clones keep the database ACL | A clone grants PUBLIC CONNECT and TEMP | One shared ACL function, re-applied to every clone with `OWNER migrator_<b>`. The run marker is a COMMENT set per clone (or carried in the name). |
| fix | REVOKE CREATE on `public` is enough | PUBLIC still holds TEMPORARY, so `pg_temp` objects can be created (the 0H attack) | Also `REVOKE TEMPORARY ON DATABASE … FROM PUBLIC`, with a test. |
| adapt | A client "with required options" | §10 has no database package; D1 forbids singletons | A new `packages/db` with a client factory (Q10). |
| adapt | Client generation in CI (left open by the prompt) | Setup runs `npm ci --no-audit` and nothing else for npm (`.github/actions/setup/action.yml`). `lint` (typed, from 0b2), `typecheck`, `test-ts`, `schema-drift` and 0c2's `migration-safety` all compile code that imports the client. Not checked: whether Prisma 7's `@prisma/client` generates on postinstall. | Add a `prisma generate` step to the setup action, right after `npm ci`, whenever `npm-install` is true. Gitignore the generated client. 0c2 adds the freshness check (inflect: `scripts/check-prisma-client-fresh.mjs`). `test-py` and `roadmap` do not need it. |
| note | Port inflect's immutable trigger | It covers UPDATE and DELETE only | Add a statement-level `BEFORE TRUNCATE`. Tests use fresh account ids and never TRUNCATE. |
| adapt | Reuse the 0b money-name rule | Its word set includes `rate` and `iv` (`schema-mappability.ts:26`) | A separate word set for the database. |
| adapt | The parser arrives in 0c2 | 0c's own guards (items 4 and 7) already read the schema | Port `prisma-schema-models.ts` in 0c. |
| adapt (Q3) | The `trading_trigger` guard | Conflicts with §3.4's worker holds | Per Q3. |
| adapt | A LIVE account insert is refused | No application role has INSERT on `account` | Assert 42501 for every application role. Prove `ACCOUNT_BINDING_MISMATCH` through the tamper helper. The production writer comes at 5f (§3.3). |
| adapt | Hardening "account_id is random, never derived from or a hash of the broker number" (`:1058`) | No test is named | The repository's insert takes no id argument (type-level), and the id comes from one generator (a database default such as `gen_random_uuid()`). Integration test: two accounts with the same broker number get different ids, and neither equals the SHA-256 of the number. |
| adapt | Hardening "the migrator credential is mounted in no service" (`:1061`) | No process or config exists until 0e, and no compose file until 7b | Leave the tick unticked in 0c with a dated deferral marker (`tests/guards/lib/deferrals.ts`) naming 0e. 0e adds a guard that no `deploy/config/<process>.yaml` or process schema declares a `db-migrator-*` secret. 7b/7c extend it to the compose files. |
| adapt | Superuser only under `tests/tamper/` | pytest cannot collect `tests/tamper/` | One tamper directory per test root (Q5). Keep the superuser and migrator URLs out of the Jest worker environment. |
| adapt | Prisma installs cleanly | Under npm 11.21.3, install scripts **do** run by default, and `allowScripts` is advisory (npm's `npm-approve-scripts.md`, read in this session). Prisma's engine download is not hash-checked, which breaks the setup action's rule that "every download is checked". | Record and hash the engine, or supply it from a hashed download. Consider `strict-allow-scripts` with `allowScripts` (§6). |
| adapt | Service image pinned by digest | The workflow guard does not check `services.*.image`, and Dependabot's docker entries cover only `py/*` | Keep the digest in a Dockerfile Dependabot watches, and guard `ci.yml` against it. |
| note | Other notes | — | `owner_command.received_at` defaults to `clock_timestamp()`. The insert avoids RETURNING. `owner_command.account_id` must allow binding-wide commands such as HALT (`phase-01:1631`): nullable with a CHECK, or the value `system`. Add an `assertion` column per §4.16 (`02-architecture.md:563-568`). `account_id` is text, to match 0d's `chain_id`. Set `CHECKPOINT_DISABLE=1`. Define "schema version" for G42. Check Prisma's generated `.ts` against `erasableSyntaxOnly`. The reaper call in CI proves nothing; its planted-stale test does. |

**Tasks.**
1. Read as built and the stop gate.
2. Pin dependencies (prisma, @prisma/client and @prisma/adapter-pg 7.10.1; pg and @types/pg 8.23.1; asyncpg 0.32.0). Run the licence checker (Q7) and hash the engine.
3. Postgres 18.7 image pinned by digest in one file. Services in `test-ts` and `test-py` with health checks, on loopback ports. A guard on service images.
4. `prisma.config.ts`, `prisma/schema/{base,account,owner-command}.prisma`, the `packages/db` factory with required pool and timeout options, and the `prisma generate` step in the setup action.
5. `scripts/db/bootstrap-roles.ts`: idempotent, `--binding paper|live|both`, iterating the declared database list, creating the §3.4 roles per Q12, and generating SCRAM passwords into per-role secret files per Q19.
6. `scripts/db/migrate.ts`, which refuses live without the flag before connecting.
7. Migrations: hygiene (including the TEMP revoke), the append-only helper (including TRUNCATE), `database_binding` from the marker, `account` with column grants, `owner_command`.
8. Grant manifest, plus a database test of effective privileges for every role in both bindings.
9. Repositories (no RETURNING; explicit select) and the no-direct-prisma guard.
10. Schema parser and guards: `account_id`, money columns, authority grants. A planted failure for each.
11. Jest harness: templates, clones, the ACL function, the COMMENT marker, `connectAs`, `withSuperuserForTamperTest`, and a guard against privileged connections in tests.
12. Reaper (database clock).
13. Python fixture (`granivan_core/testing/postgres.py`, registered from `conftest.py`), with typed driver wrappers.
14. The prompt's test list, plus the two account_id tests above.
15. Note (including the deferral for the migrator-mount item), CLAUDE.md files and PR. 0c writes no decision file: `docs/decisions/OD-54.md`, `OD-88.md` and `OD-91.md` exist as settled since 2026-12-09.

**New dependencies.** Listed in task 2. `postgres` 3.4.7 (Unlicense) also arrives transitively with the Prisma CLI.

**CI.** A Postgres service in `test-ts` and `test-py`, a `prisma generate` step in setup, and a reaper step. No new check names. Record the job durations against the 10-minute limit (§2.1).

**Risks.**
- A grant broader than §3.4, hidden by indirect grants. The effective-privilege test is the control.
- A superuser harness hiding a missing grant.
- A clone ACL that silently grants PUBLIC.
- The migrator disabling triggers.
- npm's `latest` tag for Prisma being a release candidate.
- Telemetry egress from the Prisma CLI.
- A password ending up in a connection URL or a log.
- CI wall time against the 10-minute job timeouts and G50.

**Hardest to prove.**
- "account_id is never derived" beyond the tested cases.
- "The migrator credential is mounted nowhere" before 0e and 7b.
- That no SECURITY DEFINER function leaks the account number through dynamic SQL.
- "No role can create an object in any schema" (pg_temp).
- OD-54(a) with only a connection string changed.

### 5.4 Step 0c2: migration safety and schema hygiene guards

**Goal.** A required `migration-safety` job with four checks per binding (failed migration, applied drift, fresh drift, merged migration edited), plus guards on enum order, `account_id` indexes, FK indexes and unbounded `findMany` (`phase-00:1074-1144`).

| Sev | Issue | Reading |
|---|---|---|
| stop | 0c is not merged | Wait, then re-read 0c's names. |
| adapt | Checkout fetches `GITHUB_SHA` only (`ci.yml:42`) | Fetch the main merge base, or `github.event.before` on push. Fail when the base is missing; never pass vacuously. |
| adapt | The failed-migration and applied-drift checks never fire on a fresh CI database (inflect's header calls them dev tools) | Build each binding from the merge base's migrations, apply the branch's, then check. |
| note | The name `schema-drift` is taken (`ci.yml:119-129`) | The ported guard is named `migration-safety`. |
| adapt | The drift and enum checks will see 0f's `pgboss` schema | Scope both to the Prisma-managed schemas now, so 0f does not trip them. |
| adapt | Client freshness | Follow 0c's choice: regenerate into a temporary directory and compare, or assert that generation is deterministic. inflect's checks are `.mjs` (`scripts/check-*.mjs`); write them as `.ts` under `scripts/db/`. |

**Tasks.**
1. Read as built.
2. `scripts/db/check-{failed-migration,applied-migration-drift,fresh-db-schema-drift,migrations-unedited,prisma-client-fresh}.ts`. Each prints and asserts the database name and its `database_binding` row, and refuses a mismatch.
3. The `migration-safety` job (Postgres service, base fetch, both bindings, live under the flag). Add it to the `ci.yml` header, `REQUIRED_CHECKS` and the aggregate's `needs`. Add a guard that it runs for both bindings.
4. Enum guard: append only; no reorder, rename or drop.
5. Extend the parser with indexes and relations. Guards for `account_id` indexes, FK indexes and bounded `findMany`. Exemption lists start empty, every entry needs a reason, and a stale entry fails.
6. Planted failures (8).
7. Runbook `docs/runbooks/failed-migration-recovery.md`, note, PR.

**New dependencies.** None. **CI.** New required check `migration-safety` (OA-30). Record its duration (§2.1).

**Risks.** A check that reads the wrong database, or only one binding; a missing base ref.

**Hardest to prove.** "An edited merged migration fails for both bindings", across squash merges and force pushes.

### 5.5 Step 0d: ledger core

**Goal.** An append-only, hash-chained `ledger_record` per binding, written only through the SECURITY DEFINER function `ledger_append`, which is owned by the migrator (`phase-00:1174`). Also: a crash-safe spool and sealer, `ledger_status` with `readLedgerWritable`, `vendor_blob` (with an IBKR-only table), the licence-class enum, a paged verifier with its CLI, and a single-writer guard (`phase-00:1145-1356`).

| Sev | Prompt assumes | As built / issue | Reading |
|---|---|---|---|
| stop | 0b2's Clock and 0c's roles, harness and helper exist | Neither | Wait. |
| **stop (Q1)** | One `ledger_status` row per chain, written by each process's sealer | Sealers mask each other; conflicts with §3.4; a failed attempt does not map to UNWRITABLE; no clock source for `oldest_unsealed_at`; the readyz chain is unknown | Per Q1 (OD-86), before the migration is written. |
| adapt | TS `seal(tx,…)` goes through the spool; Python `seal(conn,…)` calls `ledger_append` | The same name means two different operations | `seal(record)` goes through the spool. `sealInTransaction(tx, record)` / `seal_in_transaction` calls `ledger_append` in the caller's transaction **and writes no spool line**. Otherwise a rolled-back transaction leaves a line that the sealer later seals, and 0f's rollback test fails. |
| adapt | The sealer can "stop after its current append" (0f item 7) | The 0d spec has no such API | Add `stop(): Promise<void>`, which finishes the current append, plus required options for the binding and the process name. |
| adapt (Q5) | A single-writer guard with no allowlist | The ledger migration, the tamper tests and the roadmap prose all name the tables in write-like sentences | Classify by construct, scope to code files (ts, py, sql, prisma), build planted fixtures in memory, put tamper tests in `packages/ledger/tests/tamper/`, and match Prisma delegate names too. |
| adapt | `written_at` in the hash has microseconds | A JS `Date` holds milliseconds | Format `written_at` once in SQL and carry it as text. `seq` is a bigint or a string. Pin the byte spec, because 0d2's fixture freezes it. |
| adapt | Payloads are validated as JSON | Canonical JSON accepts `\u0000` (`evals/canonical/vectors.json:171-173`), which `::jsonb` rejects | Use `IS JSON` or `::json`, never `::jsonb`. Assert that the database encoding is UTF8. |
| note | The licence enum may need wrapping | The pinned datamodel-codegen emits `RootModel[Literal[…]]` cleanly (verified). It does not inherit GeneratedModel's strict config. | Register it as a root enum and read its members with `get_args`. |
| adapt | Python gets the record types | The pipeline emits only `SCHEMAS` entries (`packages/core/schemas/index.ts:11-13`) | Put the payload schemas under `packages/core/schemas/`, plus one synthetic type. |
| adapt | Read grants are unspecified | — | Q14. |
| adapt | Test that a "fresh role with no grants" is refused | Creating a role needs the superuser | Put that test under a tamper directory. |
| adapt | `vendor_blob` put/get works for every class | Only the IBKR table has grants | Prove the interface on the IBKR table. For the other table, test only its CHECKs (it refuses `IBKR`). Refuse UPDATE without blocking a later `licence_purge` DELETE. |
| adapt | `packages/ledger` is ready | No `"type": "module"`; no dependencies | Add `"type": "module"`, `"@granivan/core": "0.0.0"`, zod 4.6.7 and 0c's client, all exact. Code goes under `src/`. |
| note | Copy the TradingAgents spool | No `THIRD_PARTY_LICENSES`; GitHub access not checked | Copy it if readable; otherwise implement it from the description and say so. |
| note | Other notes | — | `backtest` gets its role in 0c (Q12) but no ledger kind here. The tail-truncation gap is fixed at 0H. Advisory locks contend while a caller holds a long `sealInTransaction`. `spool_id` is random, never derived from content. |

**Tasks.**
0. Read as built. Get the Q1 ruling.
1. Licence-class enum through the pipeline.
2. Record-type schemas and registry (`LEDGER_TYPE_UNKNOWN`).
3. Pin the hash bytes (domain tag, length prefixes, field order). TS `hash.ts`.
4. Migration: `ledger_record`; a pure SQL hash function (IMMUTABLE); `ledger_append` (READ COMMITTED only; a two-key advisory lock; `clock_timestamp()` after the lock; `SET search_path = pg_catalog, pg_temp`); `ledger_status` per Q1 with its own writer function; both `vendor_blob` tables; grants; Prisma models.
5. TS database layer (`sealInTransaction`; SQLSTATE 55P03 maps to `LEDGER_LOCK_TIMEOUT`).
6. Spool writer, lock and line format (injected file system; fsync, then directory fsync, then acknowledge).
7. Sealer with `stop()` and an injected event sink (the logger arrives in 0f). `readLedgerWritable`. Rotation must not read the wall clock.
8. `vendor_blob` API.
9. Paged verifier with the `granivan-ledger verify` CLI (exit codes 0, 2, 1). Exported builders of tamper fixtures for 0d2.
10. Single-writer guard.
11. Real-Postgres and crash tests (concurrency, torn tail, replay exactly once, staleness on the database clock, the 42501 matrix).
12. Note, CLAUDE.md, `docs/decisions/OD-86.md` (settled), PR.

**New dependencies.** zod 4.6.7 (already pinned in core). pg 8.23.1 only if 0c's adapter does not cover raw calls.

**CI.** No new check, if the tests stay in `test-ts`. Record the duration of `test-ts` (§2.1).

**Risks.**
- The hash covering a different form from the one the row stores.
- seq collisions under REPEATABLE READ.
- Sealers masking each other (Q1).
- Acknowledging before fsync.
- Advisory-lock collisions with 0f's queue.
- A guard that invites an allowlist.
- Spool-lock start-time semantics differing between macOS and Linux `/proc`.
- No `LEDGER_PAYLOAD_SECRET` check until 0f. Acceptable, because no production chain exists yet.

**Hardest to prove.**
- PID reuse (injected process info only).
- fsync durability.
- ENOSPC (injected here; the real tmpfs drill is in 0H).
- Bounded memory in the verifier (count rows held, not RSS).
- Staleness timing (real elapsed time).
- Concurrency tests, which are probabilistic.
- IBKR blobs refused "by any route".

### 5.6 Step 0d2: Python ledger client and the cross-language chain

**Goal.** A Python twin of seal, spool, sealer, verifier, `read_ledger_writable` and `vendor_blob`. A 20-record golden fixture hashed identically by SQL, TS and Python. At least 1,000 records sealed into one chain from both languages, interleaved. A recorded licence fact for the driver (`phase-00:1357-1450`).

| Sev | Issue | Reading |
|---|---|---|
| stop | 0d not merged | Wait. |
| adapt | `py/core/granivan_core/ledger` | `py/core/src/granivan_core/ledger/` with a `__main__.py` (the src layout 0b recorded). |
| adapt | The same API name as TS | `seal` versus `seal_in_transaction`, as settled in 0d. |
| adapt | The driver is chosen here | Reuse 0c's driver. It must be a runtime dependency of `granivan-core`, pinned with `==` to match `uv.lock`. asyncpg forces an async API. |
| adapt | Where the cross-language test lives | Only `test-ts` has both toolchains. Spawn Python with `uv run --frozen --no-sync` through an entry point that installs `tests/py/netguard` first, because G49 does not reach child processes. |
| note | "Decimal with the fixed context" | `canonical_json.py:109-110` refuses Decimal as well as float. Payload amounts are decimal strings. Add a test that a Decimal is refused. |
| adapt | Fact file | Use an existing prefix (CI-n), one fact per file, and regenerate `01-facts.md`. |
| adapt | Runs in parallel with 0e and 0f | All three touch `py/core/pyproject.toml` / `uv.lock` or `package-lock.json` | §2.1's lockfile rule: the PR that merges second regenerates the lock. |

**Tasks.**
1. Read as built.
2. Driver licence fact (`docs/facts/<date>-python-postgres-driver-licence.md`).
3. Python ledger package: hash, seal, spool, sealer, `read_ledger_writable`, `vendor_blob`, verifier, `__main__`. If 0f has merged, also the scanner call.
4. `evals/ledger/chain-v1.jsonl`, derived independently. Include a first record, a `\u0000` with non-ASCII text, and `payload_refs`. Read it from SQL, TS and Python.
5. Jest cross-language tests: 1,000+ interleaved records; tamper agreement on the first bad seq and its code; `LEDGER_SPOOL_NOT_OWNED` across languages; Python kill-and-replay through an injected crash point.
6. Note, PR.

**New dependencies.** Possibly asyncpg-stubs (BSD-3) for pyright strict. **CI.** None new. The 1,000-record cross-language test runs in `test-ts`; record its duration (§2.1).

**Risks.** The two verifiers disagreeing; spawned Python escaping the network guard; CI time.

**Hardest to prove.** Agreement on inputs the fixtures do not cover (0H mutation work); kill timing.

### 5.7 Step 0e: process skeletons and the paper/live split in configuration

**Goal.** Mains for desk, worker, validator, validator-review and executor; the source constant `LIVE_BINDING_ENABLED = false`; strict Zod configuration under `deploy/config`; `/run/secrets` rules with binding tokens; the database and `database_binding` checks; livez and readyz; SIGTERM handling; the closed error-code union; the actor context; a pydantic-settings twin (`phase-00:1454-1588`).

| Sev | Prompt assumes | As built / issue | Reading |
|---|---|---|---|
| stop | 0c, 0d and the 0b2 Clock have merged | None has | Wait. |
| adapt (Q18) | "Step 7d replaces it with the promoted-manifest check" (`:1494`) | 7d's prompt does not name the constant, and 8f3's list does not include it (§3, Q18) | Build the constant exactly as specified. In the note, cite OD-90 and the amended 7d (or 8f3) prompt that retires it. If the H2 roadmap PR has not merged, record the gap as a blocker for 7d rather than editing 7d here. |
| adapt | `packages/core/errors` | `packages/core/src/errors.ts`. Core cannot import `packages/ledger`, which would make a cycle. | Hold the literals in core and type the ledger's constants against the union. Emit a `z.enum` through the pipeline so that Python is generated. Add §6.3.1 rows for every start-up code. |
| adapt | The listed codes are complete | No code for "the database does not answer", a check timing out, or a bad file mode | Add `DATABASE_UNREACHABLE`, `READY_CHECK_TIMEOUT` and `SECRET_FILE_MODE`. The check timeout, host and port are required keys. |
| adapt (Q19) | "A paper process given a live database URL refuses" (`:1555`) | A URL can carry a password; no credential source exists | The configuration takes host, port, database name, role and a secret-file path for the password, never a password in a URL. The binding check reads the database name. Add a guard that no process schema declares a `db-migrator-*` secret: this closes 0c's deferred hardening item. |
| adapt | Name and row checks in tests | Harness clones carry test names, so the name check fires first | Bootstrap real-named databases in CI for the process tests. Prove the row check by tampering a paper clone's row under a tamper directory, not with a clone of the live template (wrong grants). |
| adapt | `readyz` includes the ledger check | Depends on Q1 | Read the calling process's own row on the `system` chain, per Q1. Start the 0d sealer as built. |
| adapt | Roles can read `database_binding` and `ledger_status` | No SELECT grant is specified | A forward migration granting SELECT only, checked against how 0d's single-writer guard treats GRANT. |
| adapt | The binding comes from the process name | No mechanism exists | A required command-line argument. |
| adapt | Profiles: dev, paper and live | — | Name the profile inside the file; no dev profile for live processes. Desk has both connection sections and never opens live while the brake is false. |
| adapt | `/run/secrets` at 0400 | Fixed paths; spawned processes cannot be given a temporary root | Q15. Key files (signing and public keys) are "readiness-checked", so they may be absent until 1d. Every other secret is "start-required". Suffix rule: a name **ends** in its binding, and a foreign token anywhere is refused. List the secrets directory at start and refuse foreign or undeclared files. |
| adapt | The mains run | Packages lack `"type": "module"` (Node prints MODULE_TYPELESS_PACKAGE_JSON, which breaks stderr assertions); workspace dependencies must be exact `"0.0.0"` | Fix both. Keep `import.meta` out of modules that tests load. |
| adapt | Port inflect's guard | It matches source text with regex, which G36 rejects (`02-architecture.md:1370`) | A behavioural guard over a process registry. |
| adapt | Tests in `tests/process/` | Quarantine treats only `services/executor`, `services/validator`, `packages/ledger` and `py/broker_*` as the money path (`tests/guards/lib/quarantine.ts:4`) | Put the validator and executor start tests under `services/*`. |
| adapt | Connect with 0c's client | 0c's client needs pool and timeout options; nothing names a binding key | Add every 0c client option and a `binding` key as required config. Derive the role from the registry. Never read `DATABASE_URL` from the environment. |
| note | Port rows name Redis | `03-port-inflect.md:144` lists a "Redis policy check" for 0e, but no Redis exists: metrics and queues are in Postgres (§18.4, `02-architecture.md:1730-1733`) | Drop the Redis half; fix the text in the H2 roadmap PR. |
| note | Other notes | — | The spool root is binding-neutral (0d adds the binding), so refuse only a foreign token in it. livez needs no timestamp. Port-plan items narrowed (sentinel; compose moves to 7b). `phase-01:358-359` says "worker" and "env modules" (flag for 1R). Python live services have no brake yet (flag for 1b/5a). Planted secrets must not match `.secret-patterns`. The `registrar` credential is deferred. The actor context may already be partly built by 0d (port row part-a:157). |

**Tasks.**
1. Read as built.
2. Error union and the generated enum, plus §6.3.1 rows.
3. The `LIVE_BINDING_ENABLED` leaf module and its AST guard.
4. Process registry (zone, binding, role base, PAPER/LIVE mapping) and the whole-token matcher, with vectors.
5. Actor context.
6. Config and secret loader with `evals/config/vectors.json` (update `evals/README.md`); the database password comes from a secret file.
7. Per-process schemas and `deploy/config/*.yaml` (all profiles), plus the guard that no process declares a migrator secret.
8. Probe, refusal and shutdown runtime on `node:http`.
9. Five mains in the fixed order.
10. `no-bare-error` lint and a behavioural guard on signing-key paths.
11. Process tests (child processes preload the network guard; free ports; CI preparation of `/run/secrets` with generated role passwords, and the `granivan_paper` bootstrap).
12. Python settings: pydantic-settings 2.16.4, no env or dotenv source, `extra='forbid'`, PyYAML `safe_load`.
13. Documentation, PR. Tick 0c's migrator-mount item here, citing the guard, and remove its deferral marker.

**New dependencies.** pydantic-settings 2.16.4 (MIT) with python-dotenv 1.2.4 (BSD-3, source disabled). PyYAML 6.0.4 (MIT) if Python reads YAML.

**CI.** No new check name. `test-ts` gains steps that prepare `/run/secrets` with sudo and bootstrap and migrate `granivan_paper`. That is a `ci.yml` change, which is Significant. Record the duration (§2.1).

**Risks.**
- A test seam becoming a second configuration path.
- Refusal output leaking values (Zod issue input, driver text, a URL).
- YAML 1.1 versus 1.2 differences between TS and Python.
- Flaky spawned-process tests on paths that cannot be quarantined.
- Grants widened to make readyz work.

**Hardest to prove.**
- "Any live value" is unbounded; only classes of value are covered.
- No secret in any output (planted values only).
- Real 0400 mounts and the uid under Docker Desktop (7b/1i).
- PID 1 SIGTERM behaviour in a container.
- The desk never opening live in a real deployment.

### 5.8 Step 0f: job queue, observability interface and shutdown

**Goal.** A Postgres queue (pg-boss or graphile-worker, chosen on measured facts) confined to `apps/worker`, with G48 enforced twice: by the import graph and by role privileges. Also: `runJob` with New York period keys; registry, schedules and orphan removal; a proof-of-work heartbeat (`WORKER_STALE`); a JSON logger in TS and Python with redaction; `local/no-raw-prompt-logging`; a metrics and trace interface; ordered, budgeted shutdown in every process; and the egress scanner in TS and Python, wired into the seal (`phase-00:1589-1756`).

| Sev | Prompt assumes | Issue | Reading |
|---|---|---|---|
| stop | 0e and everything before it | Not merged | Wait. |
| adapt (Q2) | `.secret-patterns` families are safe on ledger payloads | The raw-hex rule collides with hashes and signatures | Inherit 0a2's ruling (OD-87). Non-fire vectors cover content ids, record hashes, public keys, signatures, client order ids, and OCC symbols generated from MK-27. |
| adapt | Scanner at `packages/core/egress-scan` | No exports map | `packages/core/src/egress-scan.ts` and `py/core/src/granivan_core/egress_scan.py`; vectors in `evals/egress-scan/vectors.json`. |
| adapt | A ban on console and print exists | None does (`eslint.config.mjs`; ruff `select` has no T20); six CLI scripts use console | `no-console` for `apps/*/src`, `services/*/src` and `packages/*/src`; T20 for `py/*/src`; scripts excluded. |
| adapt | The pattern file loads in both languages | Regex dialect | Use 0a2's dual-compile format. |
| adapt | Queue SQL as a Prisma migration | The `pgboss` schema is not modelled, so it trips 0c2's drift and enum checks; migrations are forward-only | A separate `pgboss` schema, with 0c2's checks scoped to Prisma schemas, plus an equality test against the library's construction plan with date partitions normalised. Rollback is a forward drop migration (`getUninstallPlans`). The schema is created by the migrator of the binding (`phase-00:1617`). |
| adapt | Bucket by trading date | The session calendar arrives in Step 1g0 (G3) | Use the New York calendar date through the injected Clock, with a named seam that 1g0 rebinds. |
| adapt | A heartbeat limit of at least 3× cadence | Market-hours schedules and on-demand classes have no fixed cadence | Q16. On-demand classes opt out explicitly. |
| note | "Executor registry" | "Executor" already names `services/executor` | Call it `job-handler-registry`. |
| adapt | Module homes | No observability package; core is soak-frozen | Logger, metrics and shutdown in `packages/core/src`. Queue, jobs and heartbeat in `apps/worker/src`. |
| adapt | The sealer stops "after its current append"; `sealInTransaction` shares the transaction | Missing or ambiguous in the 0d spec | Use what 0d built (§5.5). Stop if it spools. |
| adapt | Free use of time | 0b2 bans wall-clock reads; Python's `LogRecord.created` reads the wall clock | The logger takes the Clock and writes its own `ts`. The heartbeat uses database `now()`. Durations use the monotonic reader. |
| adapt | A trace carrier designed by 0f | pg-boss has a native `trace_context` column, and its telemetry imports `@opentelemetry/api` (a peer dependency not in the lockfile) | Use that column through a custom propagator, or disable telemetry. Pin `@opentelemetry/api` 1.10.0 directly (the pin guard ignores peers). |
| adapt | Account shapes in a new fact | 0a2 already defines IBKR shapes; neither 1b nor 5b asks to verify them | Reuse 0a2's IBKR shape and add Alpaca. Add a verification item to the 1b and 5b prompts (§6). |
| adapt | Required keys | 0e's profiles refuse a key declared in one profile only | Add every key to all three profiles of every affected config file. |
| adapt | The log schema is "one file" | The 0b pipeline imposes Swift mappability | A plain JSON field list outside the Swift pipeline, or design it to pass. |
| adapt | NFKC agrees between the languages | Node 26 uses Unicode 17.0; Python 3.12.13 uses 15.0 | Vectors use only code points stable since Unicode 15, and a test records both versions. |
| note | Port rows name Redis | `03-port-inflect.md:160` ("Redis client with a no-eviction start-up check") and part-a:202 (BullMQ/Redis); part-a:215 puts a trace id on the ledger | No Redis exists (§18.4, `02-architecture.md:1730-1733`). Drop both rows' Redis halves; fix the text in the H2 roadmap PR. |
| note | Other notes | — | Add a `PAGE` level (`phase-01:284`). Correct `phase-11:246`, which says Phase 0's 0f does not list the egress half; 0f item 8 does. |

**Tasks.**
1. Read as built.
2. Measure both libraries on the pinned Postgres. Write CI-n facts. Pin the choice in `apps/worker` only. Set a Dependabot ignore for it.
3. Queue schema and grants migrations, plus the equality test.
4. Queue client: `migrate:false`, `reindex:false`, `persistQueueStats:false`, never partitioned, a Clock adapter, explicit retry per class from config, and our own idempotency-key table. Measure ESM loading under Jest.
5. Logger and metrics interfaces first, because `runJob` uses them.
6. `runJob`, the registry, schedules, registration with orphan removal, fan-out, and a sample job.
7. Wiring, orphan, period, rollback and role-cannot-create tests.
8. G48 import-graph guard over the production sources of the executor and the validator, plus a privilege test over roles derived from `pg_roles`.
9. Heartbeat, `WORKER_STALE`, and the 3× guard.
10. Egress scanner in both languages, its vectors, and the account-shape facts with the dated deferral marker.
11. Logger in both languages, redaction, a scan of every line, and the lint rules (`no-console`, T20, `local/no-raw-prompt-logging`).
12. Metrics and trace (closed label keys; the carrier stripped from handler payloads).
13. Stage runner and shutdown wiring in five processes, plus a budget guard.
14. `LEDGER_PAYLOAD_SECRET` in TS, and in Python if 0d2 has merged.
15. Note and PR. Retention for the idempotency and heartbeat tables, or record it as a non-goal.

**New dependencies (registry readings today).** pg-boss 12.41.0, MIT (released 2026-12-04; depends on cron-parser, pg, rrule-temporal and serialize-error, plus the OTel peer). graphile-worker 0.18.1, MIT, measured for comparison; it always migrates at start. `@opentelemetry/api` 1.10.0, Apache-2.0.

**CI.** No new check expected. Shard inside the existing job names if G50 is threatened, and record the durations (§2.1).

**Risks.**
- pg-boss schema churn (one maintainer; schema version 40 → 48 within months), so every bump needs a migration.
- Runtime DDL by the library.
- Date-dependent install SQL.
- ESM-only packages under Jest.
- Idempotency beyond the library's windows.
- Scanner false positives.
- Dialect and Unicode drift.
- PR size against G50.
- Lockfile conflicts with a parallel 0d2 (§2.1).

**Hardest to prove.**
- No acknowledged spool line lost on a real SIGTERM (needs the 7b compose files).
- The grace period versus Docker's `stop_grace_period`.
- The queue package being hoisted into images.
- Unprivileged LISTEN.
- Unverified account shapes.
- Label values smuggled under allowed keys.
- The Python seal check, if 0d2 merges later.

### 5.9 Step 0H-review: hardening review of Phase 0

**Goal.** Mutation testing in both languages, a seeded TS-versus-Python attack of at least 10,000 values, ledger tamper suites, role and configuration attacks, and six failure drills in a workflow filtered by paths. Every finding is fixed or named as a blocker; money-path findings are never deferred (`phase-00:1760-1875`).

| Sev | Issue | Reading |
|---|---|---|
| stop | Seven prerequisite steps unmerged | Wait. |
| stop → Q1 | The SIGSTOP drill assumes the sealer is a separate process | Resolved by Q1 at 0d, if the sealer can run alone or be paused. |
| stop → adapt (Q5) | Drill and tamper code versus the single-writer guard | Follow where 0d put its own tamper tests. |
| adapt | A "live sealer" runs while `LIVE_NOT_ENABLED` holds | Build the sealer from `packages/ledger` in the harness against a `granivan_live` migrated with the flag. Never touch the brake. |
| fix | Tail truncation is invisible to the verifiers | Both verifiers compare against `ledger_status.last_sealed_seq`, written monotonically, under a new code. The superuser residual sits under OD-19. |
| fix | `pg_temp` shadowing | REVOKE TEMPORARY (if 0c did not already). |
| adapt | A spool directory of the other binding | Add a start-up refusal and its code. |
| adapt | BLOB_ABSENT drill | Seed and delete as the superuser; disable the append-only trigger if 0d attached it to `vendor_blob`. Read back as the validator or the executor. |
| adapt | The mutation harness only runs Jest | Add a **tsc runner** for 0b2's compile-time mutants. Run pytest with `PYTHONDONTWRITEBYTECODE=1` and clear `__pycache__`. "Ran nothing" comes from pytest exit code 5 plus `GRANIVAN_RAN_FILES`. Location: `scripts/ci/mutation-proof.ts`, run by plain Node. |
| adapt (G50) | The prompt does not say where the attack and the mutation runs execute | Running them inside `test-ts` threatens the 10-minute timeout and the 15-minute p90 | Keep a seeded 1,000-value cross-language regression in `test-ts`. Run the full 10,000-value attack and the mutation runs in the non-required drills workflow, on dispatch and on its paths filter, and paste each run link into the note. |
| adapt | Drills against "the harness" | readyz needs real 0e processes: a bootstrapped `granivan_paper`, `/run/secrets` written with sudo (including the Q19 role passwords), and drill configs. The desk is excluded from the one-value attack. The database-row check uses a dedicated database. |
| adapt | Cross-language refusal codes | Compare `CANONICAL_TEXT_INVALID`, `CANONICAL_VALUE_REFUSED`, `DECIMAL_STRING_INVALID` and `CONTENT_ID_DOMAIN_*`. Generate JSON **text** from a grammar (fast-check plus a hypothesis corpus), bridged by subprocess. |
| adapt | Findings go "in the note" | Also `docs/hardening/phase-0.md` (§10; 1R and 7H read it), with a historical banner or a class rule by path in `docs/_status/doc-classes.md`. |
| note | SIGKILL "between fsync and commit" | Classify each kill by window, and require at least one kill in the middle of a write for the torn-tail expectation. Re-run the drills after the last code fix by touching a drill path. |

**Tasks.**
1. Preflight.
2. Port the harness and the readers.
3. Committed mutation specs over behavioural suites only; re-run them after the T5 and T7 fixes.
4. Cross-language attack (1,000 in `test-ts`, 10,000 in the drills workflow).
5. Tamper suite plus the tail check.
6. Role attack matrix.
7. Configuration attack plus the spool refusal.
8. Six drill scripts (tsconfig include, type-module `package.json`, the network guard installed, window instrumentation).
9. `.github/workflows/phase-0-drills.yml`: pull_request on its paths plus dispatch, in-house checkout, pinned Postgres, sudo tmpfs, explicit `timeout-minutes`; it also runs the attack and the mutation jobs; **not required**.
10. Fixes, blockers, note, `docs/hardening/phase-0.md`, PR.

**New dependencies.** None. fast-check 4.11.0 and hypothesis 6.170.35 are already pinned.

**CI.** One new non-required workflow; required jobs gain only the 1,000-value regression. Record durations (§2.1).

**Risks.**
- A mutant "killed" only by a guard.
- A hand-written mutant list that misses blind spots.
- Flaky money-path tests that cannot be quarantined (G51).
- Generator coverage.
- Running out of session.

**Hardest to prove.**
- "No surviving mutant" (from one-off runs).
- Kill windows.
- APFS behaviour versus tmpfs.
- "Any route" to account numbers.
- Superuser truncation before 6a and 13d3.

### 5.10 Step 0H-evidence: operational evidence of Phase 0

**Goal.** Seal 100,000 synthetic records and time both verifiers over 5 runs, with the TS median under 60 s. Read one full week of PR CI p90, at most 15 minutes. Record both as CI- facts (`phase-00:1877-1940`).

| Sev | Issue | Reading |
|---|---|---|
| stop | 0H-review not merged | Wait. |
| adapt | The weekly report exists only in `$GITHUB_STEP_SUMMARY`; the window is 7-8 days and includes cancelled runs, because the query uses `status=completed` (`ci-wall-time.ts:15-24`) | Tee the table and the `--json` output to the log; `actions/upload-artifact` would break 0a's no-third-party rule. Report p90 for completed runs and for successful runs, ci.yml only, and state which sample is the G50 figure. |
| adapt | Payloads must survive the scanner and the registry | Seeded, low-entropy payloads (median about 2 KB, 1% at 32 KB) under the registered synthetic type. |
| adapt | "Scratch database" | Bootstrap and migrate `granivan_paper` in the workflow's own service, on the `system` chain. |
| adapt | "Repeat on the new commit" when `packages/ledger` changes | Add a push-to-main trigger with paths on the ledger code, besides the prompt's pull_request filter. Record the head and merge SHAs and the ledger tree hashes. |
| note | 7H-review re-runs it on the Mac | `seed-synthetic.ts` takes the database and the seed as arguments. |

**Tasks.**
1. Preflight.
2. `scripts/ledger/seed-synthetic.ts` (plus tsconfig include and package.json).
3. A smoke test of 100 records in `test-ts`.
4. `.github/workflows/ledger-verify-time.yml` (schedule, dispatch, paths, push on ledger code). Print `nproc`, arch, the image version and `server_version`. Fail when the TS median is 60 s or more. **Not required.**
5. The G50 week (shard within the same job names if over budget).
6. CI-n facts via `build-facts --next CI`, `01-facts.md`, the note, and an "Operational evidence" section in `docs/hardening/phase-0.md`.

**New dependencies.** None. **CI.** One non-required workflow and one tee change.

**Risks.** An x86 runner figure misleading for the arm64 Mac; a slow Python verifier; a quiet week being a weak sample.

**Hardest to prove.** Re-run discipline after ledger changes; Mac performance (7H-review).

---

## 6. Follow-ups from merged steps, and roadmap amendments

| Item | Evidence | Proposed home |
|---|---|---|
| **Stop Dependabot re-opening the PRs you closed.** In the docker entry, add `ignore` for `python` `versions: [">=3.13"]`, with a comment: the reason is `requires-python ==3.12.*`, and it is lifted only by owner decision. Optionally group the five directories. Add `ignore typescript versions [">=6.1.0"]`: npm `latest` is 7.0.2 today and typescript-eslint 8.75.0 peers `<6.1.0` (CI-2). Consider holding the `@types/node` major at 26. | `.github/dependabot.yml` (no ignores; `versioning-strategy: increase`); `py/core/pyproject.toml`; `npm view typescript dist-tags` (read today) | H1 housekeeping PR, now |
| A guard: each Dockerfile's `python:<minor>` equals `requires-python` and `.python-version`. Today a 3.15 base passes CI, because no image is built and the digest guard checks only the digest and the platform. | `tests/guards/lib/docker-pins.ts` | H1 housekeeping PR, or 0a2 |
| A guard: every directory with a Dockerfile is in Dependabot's docker list (`py/broker_fake` arrives in Phase 1) | `.github/dependabot.yml` | H1 housekeeping PR, or 0a2 |
| **Correction to the 0a note:** "npm 11 does not run @swc/core's postinstall" (`2026-12-09-step-0a.md:79-80`) is wrong. npm 11.21.3's own docs say `allowScripts` is advisory and "install scripts still run by default" (`npm-approve-scripts.md`). `allow-scripts=[""]` applies to npx and global installs; `.npmrc` sets none. The consequence: Prisma's engine download in 0c runs unhashed. | npm config and docs read in this session; `.npmrc` | 0a2 (hardening: `allowScripts` plus `strict-allow-scripts=true` in `.npmrc`) or 0c. Notes are historical, so correct it in a later note. |
| Write `docs/decisions/OD-64.md`, "default applied by Step 0a". §10 requires a file for every OD "whose default a step applied" (`02-architecture.md:1226-1227`). 0a applied OD-64 (`deploy/dev-model-budget.yaml:1`) but wrote no file, unlike OD-32. | `docs/decisions/` holds only `OD-32.md` and `README.md` | H1 housekeeping PR |
| Phase banner says no step has started | `phase-00-foundation.md:3` | H1 housekeeping PR, or 1R |
| **New register rows OD-86 to OD-91** (Q1, Q2, Q3, Q11, Q18, Q19), with the options and defaults from §3. They must land before any file cites them (`check-ids.mjs:2-8`). | `00-decisions.md` ends at OD-85 | H2 roadmap PR |
| **Live-brake retirement (Q18):** amend 7d's prompt (or 8f3's list) to name `LIVE_BINDING_ENABLED`, citing OD-65 and OD-90 | `phase-00:1492-1495`; `phase-07-operations.md:850-938`; `phase-08-desk-web.md:1389-1417`; `00-decisions.md:214` | H2 roadmap PR |
| **Database credentials (Q19):** a §3.3 row (one SCRAM password file per LOGIN role per binding, mounted only into that role's process, the migrator's into none) and a line in 7c's `deploy/secrets.yaml` list | `02-architecture.md:154-174`; `phase-07-operations.md:752-757` | H2 roadmap PR |
| Record OA-30's state (which names are required, PR required, force push and deletion blocked) | No file records it | A line in 0a2's note, or a CI- fact |
| Define the PR-CI sample: exclude cancelled runs (or state that they are included), ci.yml only, Dependabot in or out. CI-3 is one run. | `scripts/ci/ci-wall-time.ts:15-24`; `docs/facts/2026-12-09-ci-wall-time-first-reading.md` | Before the 0H-evidence week |
| Node and uv are hash-pinned and invisible to Dependabot, so security releases need a person to notice | `.nvmrc`, `.github/toolchain/` | 0H-review checklist |
| The CI Python patch version floats (`.python-version` = `3.12`), while the images pin 3.12.16 | `.python-version`, `py/quant/Dockerfile` | 0H-review checklist |
| The dev budget loader parses `"50.00"` as a string; adopt Money once it exists | `deploy/dev-model-budget.yaml` | 0b2 (one line) |
| Packages lack `"type": "module"`, which causes a Node warning and an ESM re-parse | `packages/ledger/package.json`, `services/*/package.json` | 0d / 0e |
| **Prompt amendments to make before their steps run** (the roadmap is living; your call): the 0d spec says `sealInTransaction` writes no spool line and adds a sealer `stop()`; the 0d and 0f prompts use the per-binding migrator name; the 1b and 5b prompts gain "verify the account-shape fact and remove its marker"; the 0d `ledger_status` text follows Q1. | §5.5, §5.8 | H2 roadmap PR, or each step's own PR |
| Stale text elsewhere: `03-port-inflect.md:144` (a Redis check for 0e) and `:160` (a Redis client for 0f); port-plan part-a:202 (BullMQ/Redis) and :215 (trace id on the ledger); `phase-11:246` (says 0f does not list the egress half; 0f item 8 does); `phase-01:358` ("worker", "env modules") | as cited | H2 roadmap PR (port plan, phase-11), 1R (phase-01) |

---

## 7. Measurements to record

Fact rules: one fact per dated file, with an id whose prefix an existing group founded (`scripts/roadmap/build-facts.mjs:108-111`). Get the id with `node scripts/roadmap/build-facts.mjs --next <PREFIX>` (at 11ccc6c: CI-4 and MK-27) and regenerate `docs/roadmap/01-facts.md` in the same PR (the `roadmap` job checks it).

| Fact | Step | Prefix | How |
|---|---|---|---|
| Similarity scan first run: run URL, commit, number of sources, number of hits | after 0a2 merges (recorded in 0b2's PR or a follow-up) | CI | The dispatched `similarity-scan` run |
| OCC option-symbol format; which sources send compact roots | 0b2 | MK (MK-27) | OCC OSI spec plus Alpaca and IBKR docs, read and cited |
| Vendor credential shapes, where documented | 0a2 | AL / IB / existing | Vendor docs; otherwise name-anchored patterns and no fact |
| Postgres major version and image digest; arm64 and amd64 | 0c | CI | Registry; `SHOW server_version` |
| Prisma version choice (7.10.1; the `latest` tag is a release candidate) | 0c | CI | Registry, with the reason |
| Python Postgres driver licence (asyncpg Apache-2.0; psycopg LGPL-3.0-only) | chosen in 0c, recorded in 0d2 | CI | PyPI metadata against the allowlist |
| Queue libraries: licence, release, supported Postgres versions, transactional enqueue on a Prisma transaction, installed objects and the install off-switch, retry defaults | 0f | CI (or a new group file) | Registry plus experiments on the pinned Postgres |
| Broker account-number shapes (IBKR reused from 0a2; Alpaca) with the dated deferral marker | 0f | IB / AL | Docs; verified in 1b and 5b |
| Ledger verify time for 100k records (TS median of 5, under 60 s; Python recorded), with runner details | 0H-evidence | CI | `ledger-verify-time` workflow run link |
| PR CI p90 over one full week (at most 15 min), sample defined | 0H-evidence | CI | Weekly report teed to the log, or a local re-run over the window |
| Docker Desktop `/run/secrets` mode and uid | flagged by 0e; taken in 1i/7b | MH | Measured on the Mac |

---

## 8. Looking ahead to Phase 1

- **Start now:** OA-20 (Alpaca paper with options level 3; days) and OA-10 (Mac, UPS, heartbeat with SMS and phone escalation; days of delivery).
- **Tailscale tailnet name.** No OA covers it. It becomes the WebAuthn rp_id for Step 1h (UI-28, MH-21), so choose it before any passkey exists.
- **What 1R asks** (`phase-01:375-397`). Prepare answers during Phase 0:
  - the 1g ladder rungs;
  - the 1h desk session design;
  - four placements: `py/broker_fake`, `apps/console`, worker-to-quant over HTTP, and `py/quant/skeleton/spy_skeleton.json`;
  - **Q3**, the `trading_trigger` holds (OD-88);
  - the status of OA-10, OA-4, OA-14 A0 and OA-20;
  - whether the quarantine money path should include `apps/worker` (§5.2).
- **Files 1R reads:** `docs/hardening/phase-0.md` (`phase-01:340`) and `docs/decisions/OD-54.md` (`phase-01:48`). Both must come out of Phase 0.
- **Decisions whose defaults Phase 1 runs on, all "may ship":** OD-06 (1e), OD-07 and OD-31 (1g), OD-08 (1d), OD-36 (1h), OD-63 (1g, recorded in the note only; `phase-01:45`), OD-12, OD-14, OD-57 and OD-58.
- **Two that may not ship on their defaults:** OD-13 (market-data plan) and OD-53 (risk mark). Phase 1 uses them only as plumbing or a stand-in. OD-13 must be decided before Step 2a.
- **Phase 2 lead items to start during Phase 1:** OA-6, OA-14 and OA-21 (2a/2c); OA-1 and OA-2 (5a0 runs during Phase 2).
- **Before Step 5f:** Q11 (OD-89), how the live account number is stored and hashed.
- **Before 7d or 8f3 runs:** Q18 (OD-90), retiring `LIVE_BINDING_ENABLED` under OD-65.
- **Libraries named for Phase 1** (versions as read by the loose-ends report; not re-checked here): pandas_market_calendars 5.7.1 (MIT), and @asteasolutions/zod-to-openapi 9.1.0, which peers zod ^4 and so is compatible with zod 4.6.7.
- **Port sources:** all 155 inflect "Ported from" paths for Phases 0 and 1 resolve. The two apparent misses are a function name in `identity-disable-account.ts` and the relative path `src/lib/agentic/drivers/types.ts`.

---

## Critic items not applied, or applied only in part

1. **Gap 10, "§13.5 requires a decision file for a default-applied OD".** That is not what §13.5 says: it covers settled ODs only (`02-architecture.md:1513`). The requirement comes from §10 (`:1226-1227`). Applied with that citation. The OD-64 file, the owner-confirmation rows and OD-63 are all in.
2. **Gap 2, "a fixture that the secret scanner accepts".** Not applied as stated. The role passwords are generated per run and never committed, so no fixture is needed. The planted-leak test uses a value generated at test time. The rest of the gap (Q19, the §3.3 row, the 7c note, passwords read from files, never from URLs) is applied.
3. **Gap 5, "asserts that no column or function hashes the broker number".** Not applied as a source scan, because G36 rejects text matching as evidence (`02-architecture.md:1370`). Replaced with behavioural proof: no id parameter, one generator, and equal broker numbers giving different ids that are not their SHA-256. The deferral of the migrator-mount item to 0e is applied.
4. **Gap 3, "soak-frozen when the dependency graph they resolve reaches packages/core, packages/ledger or the money-path services".** Simplified to "Significant by path". A path check cannot cheaply tell which dependency graph a lockfile diff reaches, and §13.4 already makes any change touching a soak-frozen component Significant. The listed files and the planted lockfile-only test are applied.
5. **Gap 9, "add default-applied decision files for Q1, Q2, Q3, Q11 in the housekeeping PR".** Applied only in part. The register rows go in the H2 roadmap PR. The decision files are written by the step that applies each default, or when you rule (§10:1226-1227). Q1's default may not ship, so it gets no default-applied file. The §3.4:199 mis-citation is corrected, and Q12 is recorded as an adapt.
6. **Gap 13, the third database.** Applied and widened. The bootstrap iterates a declared list, and the note also names the library database (OD-71). `mandate` also lands in `granivan_authority` (`phase-04:436`), so the authority-grant guard reads every listed database's migrations.
7. **Gap 7, the similarity source set.** Applied and widened. It adds gammagrid (`04-port-github.md:144`) and the GPL-3.0 IBC bundled in the gnzsnz image (`:95`), which the critic's list missed, and flags the historical appendix's extra repositories for an explicit in-or-out decision.
8. **Gap 12, the jobs that need the generated client.** `audit` was left out of the list. It runs `npm audit` and `pip-audit` only (`ci.yml:112-117`) and compiles nothing. Generating whenever `npm-install` is true covers it at no cost anyway.
9. **Gap 18, citations.** Applied: 0c `:952`/`:983`, 0d `:1174`, 0f `:1617`, hardening `:1054`, §10 `:1226-1227`, and the steps table at `:154-168`.
