# Prep pack for Steps 0b2 and 0c (v2, revised after review), 2026-12-09

Read-only preparation. Nothing in `/home/user/granivan` or `/home/user/granivan-0a2` was
created, changed or deleted, and no git command that changes state was run. Every
artefact is under `/tmp/claude-0/s/375971675767/scratchpad/prep/`, and every path below
is relative to it. **The pack is input to the two steps. It never replaces their own
read-as-built checks**: those run on `main` after 0a2 merges, and where they disagree
with this pack, the code as built wins and the pack is corrected.

## 1. The artefacts

| Path | What it is | sha256 (2026-12-09) |
| --- | --- | --- |
| `0b2-spec.md` | Build spec for Step 0b2 (v2): facts F1–F13, the precondition, layout, the modules (`instant`, `decimal`, `money`/FX, `price`, `quantity`, `tick-table`, `contract-id`, `occ-symbol`, `clock`, `display`), the lint rules and Python guards, the vector files, the error codes, the hardening and mutation map, the order of work and DoD (§8), the rollback and risk note (§9), read-as-built differences (§10), the display readings (§11), downstream notes (§12), the owner question (§13) | `182bebc4fa1409c85d97e0acbcc0285b5f7947de86a71e0c3a7bedcad3c197a4` |
| `0c-registry-facts.md` | Registry facts for Step 0c (v2): the Postgres 18.7 image by digest and its entrypoint's auth behaviour; Prisma 7.10.1 and its npm tree, audit, install scripts, engine download, three telemetry channels and a runtime probe; asyncpg on PyPI; findings beyond the asked facts (§4); what 0c should pin (§5); every package in the tree with its licence | `09d6b7d9e22dd204d3c9a6c3f91ef1c916e2d95e52b47aff7d767a3964dfc125` |
| `MK-27-draft.md` | Draft fact: the OSI symbol format. Confidence **medium**, Binds 0b2 | `89b7c5c28226f3f415c8eb95849ac92719af3896f45d5e1dbeedda8e7949242d` |
| `MK-28-draft.md` | Draft fact: what each broker sends (IBKR FIX padded; TWS padding undocumented; Alpaca compact). Confidence medium, Binds 0b2, 1b, 5b | `82011f40d53de01ecfc87c0b65a1b00c194a820b1e6cf53b850d0d6d290b39cc` |
| `occ-notes.md` | Research notes behind MK-27/MK-28: sources read, what each says, SPX/SPXW/XSP/SPXO, parser suggestions, validation | `1d49342576c931ae63368c2a08fa2152dcee667678c373394ffefa02d5e8b211` |
| `vectors/money.json` | Draft `evals/money/vectors.json`: 651 vectors, 236 refusals, raw UTF-8 | `3ae9100912d7d4f0cf811a20275bfc542825e97a4756a708bd62e7b46207815d` |
| `vectors/money-README.md` | How the money vectors were built and checked; conventions; readings; mutation coverage (rewritten for v2) | `309bdc2ae19942e6dbe5f8e20da035f2f22019e010aea815a3d4ff4dde5afadc` |
| `vectors/display.json` | Draft `evals/display/vectors.json`: D01–D108 accepted, X01–X37 refused | `ea3dd430019087fdb6a03f06d4b657e6b4863e75948d0a7df95e054fd8e4bc41` |
| `vectors/display-README.md` | How the display vectors were built; readings A1–A30 with their authority | `ef8a551d8c260cfd10e6309969c71181ef9cbcaa651d106408d53d05818c80d1` |
| `ref/` | The reference that **generates** the vectors: `money_ref.py`, `build_money_vectors.py OUT`, `verify_money_vectors.py`, `display_ref.py`, `build_display_vectors.py`, `mutate_display.py` | — |
| `check-vectors/` | The checkers' **independent** tools (`xref.py`, `check_money.py`, `check_display.py`, `single_defect.py`, `mutate_divide.py`, `spec_tables.py`), plus three I added in v3 against the v2 files: `v3_check_money.py`, `v3_check_display.py`, `v3_single_defect.py`. None imports `ref/` | — |
| `probes/` | Small programs behind specific facts: `pydec.py`, `dblround.py` (Python decimal); `tsprobe/`, `ts-fix/` (TypeScript 6.0.3 typing and type stripping); `typedlint/`, `typedrt/` (typed ESLint and planted files); `ruffprobe*/`, `ruffmerge/` (ruff config) | — |
| `probe-0c-src/` | 0c probe sources: `probe.py` (pyright strict over asyncpg 0.32.0: 12 errors without `asyncpg-stubs`, 0 with), `plain/` and `stubs/` (the two pyright configs), `prisma/` (the config and schema of the one Prisma runtime probe) | — |
| `check-spec/`, `check-facts/`, `factcheck/`, `scripts/` | The checkers' working files (probes and scripts they used to raise findings) | — |
| `dl/` | Every downloaded file (untrusted data; read as text or with `python3 -I`; never executed except the npm tree's own CLI in a probe, recorded in `0c-registry-facts.md`) | — |
| `history/` | `v1/` (the first pack), `v2pre/`, `findings.json` (the 54 findings), `patches/` (every edit as an exact-replacement pairs file, applied with `rep.py`), `task.txt` | — |
| `v3work/` | Rebuild outputs and the checker mutation test (`mut_check.py`) | — |

## 2. The 54 findings: disposition

Each was verified against the artefact and, where it made a technical claim, against the
code or a probe. "Fixed" means the artefact now says what the finding asked, or
something the finding's evidence supports; "partly rejected" names the part not taken
and why. Numbering is `history/findings.json` order, from 1.

| # | Sev | Disposition |
| --- | --- | --- |
| 1 | high | **Fixed.** §4.11: config tests add `projectService.allowDefaultProject` with exact planted paths; `**` and bare `*` are FATAL; at most 8 distinct files per process through the default project (probes `typedlint/probe.cjs`, `probe2.cjs`, `probe3.cjs`); 0a2's `no-retrying-http.config.test.ts` is updated in the same PR (it plants six in-scope TS paths, re-counted in the 0a2 tree today); typed RuleTester probed (`typedrt/`, 0 failures). |
| 2 | high | **Fixed, suggested fix partly rejected.** The disagreement is real (Python `quantize` at prec 34 raises for a 34-digit integer to 2 places, `1` to 34, `123456789.5` to 30; re-run today). But refusing would refuse valid in-domain inputs. Instead `roundTo` is the identity when `fractionDigits() <= scale`, in both languages, and the rounding path is shown to stay within 34 digits (R-D4, 7 vectors). |
| 3 | medium | Fixed: `tickFor`/`isOnTick`/`assertOnTick`/`roundToTick` generic in `C`, `formatQuantity<U>`; probe `ts-fix/use.ts`. |
| 4 | medium | Fixed: no parameter properties anywhere; fields declared and assigned (`erasableSyntaxOnly`; `ts-fix/strip.ts` runs, `strip2.ts` refused by Node and by tsc TS1294). |
| 5 | medium | Fixed: a `#brand` private field on every value class, with a type test. |
| 6 | medium | Fixed: `Price.text()` returns a `PriceText` sub-brand that `Money.parseAmount` refuses at the type level (`NotPriceText<A>`; probe: removing one `@ts-expect-error` gives TS2345). Residual recorded: `String(price.text())` launders it. |
| 7 | medium | Fixed: `no-float-money` is typed; the defining modules are named by exact path in its options and in a config test; `notional` is integer arithmetic (`NOTIONAL_INEXACT`, then `MONEY_OUT_OF_RANGE`). |
| 8 | medium | Fixed: §2/R1 describe what 0a2 contains (`eslint-rules/` with `no-retrying-http`, `deploy/licence-allowlist.yaml`); decimal.js 10.6.0 is MIT. |
| 9 | medium | Fixed: `no-wall-clock` on all seven extensions; a fourth existing site was found (`scripts/ci/similarity-scan.ts:181,185`), so four migrations (grep of the 0a2 tree today: exactly four). |
| 10 | low | Fixed: M6 is caught by the H3 runtime vector only; the type test guards `of`. |
| 11 | low | Fixed: an FX rate is written in minimal form; `FX_RATE_INVALID` carries `.field` and `.reason` (R-F1); 15 + 9 vectors. |
| 12 | low | Fixed: the generator gets `S311`, not `TID251`; `test_decimals_context.py` gets the TID251 ignore; merging probed (`probes/ruffmerge`). |
| 13 | low | **Partly rejected.** The two deviations (Python `_EXACT`, the precision-128 clone) are now recorded with reasons (§4.2, §9 risk 5). The suggested test "every public result is still rounded to 34 significant digits HALF_EVEN" is not added: no result is rounded to 34 digits in this design (exact, or one rounding to the caller's scale, then the domain check). That test would assert the double rounding that mutation M10 exists to catch. |
| 14 | low | Fixed: `parseOccSymbol` is module-private; only `parseOccSymbolFrom(source, text)` is exported, through `OCC_SYMBOL_SOURCE_FORMS`. |
| 15 | low | Fixed: F11 cites the Alpaca file and line (`dl/alpaca/…symbol_or_id.md:101`, hash recorded). |
| 16 | low | Fixed: F3 separates `int` divmod (floors) from `Decimal` divmod (truncates); `-7/2` DOWN and FLOOR vectors. |
| 17 | low | Fixed: a template literal and `String()` pass the `"string"` hint (Node 26 probe today: unary `+`, `Number`, `*`, `<` → number; `+''` and `==` → default; template and `String()` → string). |
| 18 | low | Fixed: `root` is kept; the reason is now that it is the OSI field and `toOccSymbol()` needs it; settlement time is acknowledged as also separating SPX and SPXW. |
| 19 | low | Fixed: the pattern is `^[A-Z][A-Z_]{0,63}$` in the type, the H10 test and the display vectors (X37). |
| 20 | low | Fixed: H5 is proved in both languages through the shared vector files, plus a test in each. |
| 21 | low | **Partly rejected.** The four DoD items are in §8; `DECIMAL_SCALE_INVALID` is defined (a scale outside 0..34; 7 vectors); `now`/`stale_after_s` must come together (X11). The suggestion that `dividedBy` round to 34 significant digits HALF_EVEN is not taken: that is double rounding. The rounded quotient is domain-checked and refused (R-D2, 3 vectors), now stated in §4.2 itself. |
| 22 | low | Fixed: the "or its pure function" alternative is gone; the spec says why it proves nothing. |
| 23 | high | Fixed: three telemetry channels; `CHECKPOINT_DISABLE` stops two; every `prisma generate` carries `--no-hints`, with a guard (code read in `cli.js`: proxyhog, the r2.dev timeframe URL and `--no-hints` present; no `PRISMA_DISABLE_TELEMETRY`/`DO_NOT_TRACK`). |
| 24 | medium | Fixed: the trailing-digit rule is scoped to Cboe's non-FLEX series; FLEX roots may end in a digit. |
| 25 | medium | Fixed: MK-27 is `medium`; broker claims moved to MK-28; the decision goes to the owner as Q1 (§5 below). |
| 26 | low | Fixed: `18.7-alpine3.25` is index `28d7b78a…`, not `4239b4ee…` (read from the Hub tags API after the registry HEAD answered 429). |
| 27 | low | Fixed: config `created` and the index annotation are both given and labelled (config blobs re-hashed). |
| 28 | low | Fixed: Node 26 preinstall prints a warning and does not exit (preinstall map read: `{20:19,22:12,24:0}`). |
| 29 | low | **Partly rejected.** Mirror precedence (the deprecated `PRISMA_BINARIES_MIRROR` wins), `BINARY_DOWNLOAD_VERSION` and the throw on a missing engine path are recorded, and the setup action asserts all four variables unset. The claim that `PRISMA_MIGRATION_ENGINE_BINARY` wins over `PRISMA_SCHEMA_ENGINE_BINARY` is wrong: `getEnvVarToUse` returns the new name, with a warning (`@prisma/fetch-engine@7.10.1` `dist/chunk-XNR2KDTK.js` 89–140, re-read today). |
| 30 | low | Fixed: the React/peer bullet reworded per the lockfile. |
| 31 | low | Fixed: index forms and the `prisma.config/` and `.config/prisma/` directories added to the config guard. |
| 32 | low | Fixed: the Prisma-8 attribution is an inference, at medium. |
| 33 | low | Fixed: cp312 is the only manylinux_2_28-only wheel (cp39–cp315 checked). |
| 34 | low | Fixed: W-suffixed roots of CBTX, MBTX and MGTN. |
| 35 | low | Fixed: "non-round thousandths, e.g. 1SPX 16000.010; largest 4SPX 29378.920". |
| 36 | low | Fixed: pre-2015 Saturday expiries recorded (Cboe IC10-48 quoted); the parser accepts any valid date and infers no weekday; a Saturday vector exists. |
| 37 | low | Fixed: the IBKR `cboe.php` URL is in MK-27's Source. |
| 38 | low | Fixed by the split: MK-27 now states no 1b/5b instruction (Binds 0b2); MK-28 carries them (Binds 0b2, 1b, 5b). |
| 39 | low | Fixed: 5b compares the OSI date, `lastTradeDateOrContractMonth` and `lastTradeDate`. |
| 40 | low | Fixed: the SEC row records the 403 and the page title only. |
| 41 | low | Fixed: the FAQ page is dynamic; the hash identifies the saved copy. |
| 42 | high | Fixed: 34 `contract_id.parse` vectors, every field missing/extra/invalid in order, with `refused_field`/`refused_reason`. |
| 43 | medium | Fixed: 94 divide vectors; every mode with both quotient signs; `double_rounded` under HALF_UP, HALF_DOWN and UP too. `mutate_divide.py`: all ten mutants killed (fail counts 5, 7, 5, 6, 4, 2, 7, 3, 39, 21). |
| 44 | medium | Fixed: R-T1 is the signed count (spec §4.6); 43 `round_to_tick` vectors including CEILING/FLOOR/HALF_UP/HALF_DOWN on negatives; `scaled_by` 11 with negative ties. |
| 45 | medium | Fixed: every listed code is now triggered (TICK_TABLE_CONFLICT 1, DECIMAL_SCALE_INVALID 7, PRICE_SCALE_INVALID 1, FX_RATE_INVALID 12, CONTRACT_ID_INVALID 30, PRICE_INVALID 3). |
| 46 | medium | Fixed: `fx`, `contract_id.parse`, `occ`, `instant`, `calendar_date` drafted. |
| 47 | medium | Fixed: all fifteen listed strings are `DECIMAL_STRING_INVALID` vectors; `input_json` covers a number, `null` and `true`. |
| 48 | medium | Fixed: UTF-16 units in both languages (R-D3); 36 and 37 astral-character vectors. |
| 49 | low | Fixed: raw UTF-8 (`ensure_ascii=False`), no `\u` escape. |
| 50 | medium | **Open, not changed.** A1, A4 and A9 are recorded readings of architecture §9.5 (spec §11, display-README). They need sign-off in 0b2's review; if refused, the named vectors change. See §4 below. |
| 51 | low | Fixed in display v2 (e.g. D103 `USD 1,234.50` and D104 `+2` on a table; the 64-character reason; `stale_after_s` refusals). |
| 52 | low | Fixed: compare 0 and 1, minus across zero, negative-price notional at both limits and inexact, quantity overflow. |
| 53 | low | Fixed: R-P1 — a price keeps its stated scale; spellings are distinct canonical values. |
| 54 | low | Fixed: §5.1 uses the built section names and says so; X31's `as_of` has a value; the money README lists `scale`. |

## 3. What was verified, and how (all on 2026-12-09)

**Vectors.**
- `money.json` rebuilt from `ref/` into `v3work/money-rebuild.json`: byte-identical. 114
  values the spec quotes asserted by the builder: 0 disagreements.
- `ref/verify_money_vectors.py` (Fraction only): "ok: 651 vectors, 324 numeric
  expectations re-derived".
- `check-vectors/v3_check_money.py` (new; the checkers' `xref.py` plus the spec's text,
  nothing from `ref/`): all 651 expectations, every code, field and reason: **0
  mismatches, 0 malformed**. The checker was itself mutation-tested: 120 sampled
  expectations changed one at a time, 120 caught; all 115 `refused_field`/`refused_reason`
  values changed one at a time, 115 caught.
- `mutate_divide.py`: no divide mutant survives.
- `display.json` rebuilt: byte-identical; spec D01–D50: 0 disagreements;
  `mutate_display.py`: 0 of 22 survive; `v3_check_display.py`: 108/108 accepted and 37/37
  refusals agree; `v3_single_defect.py`: every X01–X37 renders after its one fix.

**Spec claims probed.** TypeScript 6.0.3 (`ts-fix`: `tsc --noEmit -p tsconfig.core.json`
exits 0; the negative control exits 2; type stripping as above). Typed ESLint with planted
files (FATAL without the override, works with it in a fresh process, FATAL when the
override comes after a non-override run in one process, `**`/`*` refused, a ninth file
refused). Node 26 coercion hints. Python decimal (quantize limits, divmod). ruff per-file
ignores. The 0a2 tree for wall-clock sites (four) and planted TS paths (six in scope).

**Registry facts.** Postgres index and per-arch manifests by registry API with hashes
recomputed; config blobs re-hashed; `18.7-alpine3.25` from the Hub API. Prisma 7.10.1
code read in `dl/npm-tree-override-run` (telemetry channels, mirror and engine
precedence, `BINARY_DOWNLOAD_VERSION`, the preinstall map, config candidates). Cboe FIX
tables 2 and 4 and the Alpaca lines (101, 105) re-read.

## 4. What is still uncertain

- **decimal.js was read, not executed** (F2, medium). Its first execution against these
  vectors is 0b2's TS runner.
- **Prisma telemetry and engine-variable handling were read in code, not run.** The one
  runtime probe ran with `CHECKPOINT_DISABLE=1` and covered one model.
- **OCC's own symbology text was not read** (403 everywhere). MK-27 rests on four agreeing
  non-OCC primaries.
- **TWS `localSymbol` padding and its dates, and Alpaca's index-option symbols**, are
  undocumented; measured at 5b and 1b.
- **Display readings A1, A4, A9** depart from a literal §9.5 and await review sign-off.
- **CI service networking:** whether a GitHub Actions service connection through `ports:`
  hits the image's `trust` or SCRAM line is unchecked; setting `POSTGRES_INITDB_ARGS`
  removes the question.
- **The migrator URL in the schema engine's argv** (0c finding 3) is a code reading;
  whether the engine honours `PGPASSFILE` was not checked.
- Every 0a2-dependent statement is about the **unmerged** 0a2 worktree and must be re-read
  on `main`.

## 5. Open question for the owner

Only one; every other choice is technical and recorded where it is made.

**Q1. MK-27's source** (spec §13, occ-notes §1). OCC's specification could not be
reached, and the plan says to ask rather than cite from memory. Options: **(a)** accept the
four agreeing non-OCC primaries, MK-27 to `high` with the Statement saying OCC's text was
not read; **(b)** the owner supplies OCC's text to cite; **(c)** keep MK-27 at `medium`
until someone reads it. Recommended: (a). The parser does not depend on the answer, only
MK-27's Confidence line does.

## 6. How Step 0b2 should use the pack (after its read-as-built check passes)

1. Merge 0a2 first (plan §5.2 stop gate). On `main`, redo the read-as-built table of spec
   §10 (R1–R12) and §2: plugin layout, licence allowlist, the four wall-clock sites, the
   planted paths in `no-retrying-http.config.test.ts`, tsconfig flags. Correct the spec
   where `main` differs; do not trust the counts here.
2. Commit MK-27 and MK-28 to `docs/facts/` first, with Q1's answer setting MK-27's
   Confidence; the OCC parser commit cites them.
3. Copy `vectors/money.json` to `evals/money/vectors.json` and `vectors/display.json` to
   `evals/display/vectors.json` unchanged; write `evals/money/tick-tables.json` from spec
   §5.2. The TS and Python runners read the files; neither embeds an expected value.
   Commit the JSON only, and record the derivation (`money-README.md`,
   `display-README.md`) in the implementation note. If a value must change, re-derive it
   with `ref/` and re-run `v3_check_*` and the mutation tools; never hand-edit an
   expectation.
4. Build in spec §8's order, each commit green: `instant`, `decimal` (identity
   `roundTo`, the integer divide with the domain check after it), money/FX, price,
   quantity, tick tables, contract id, OCC, clock and the four migrations, display; then
   the lint rules with the typed block, the `allowDefaultProject` override in every config
   test that plants TS under it, and the update to 0a2's config test in the same PR;
   ruff `S311` and the TID251 ignores.
5. Run the §7 mutation map against the implementation (M2–M10 and the divide and
   round-to-tick mutants), in both languages.
6. Put §9 (rollback and risks) in the PR body, get the A1/A4/A9 readings signed off in
   review, and tick the §8 DoD items (G-index, `packages/core/CLAUDE.md`, the
   `eslint-rules/README.md` entries, the clearfills lesson).

## 7. How Step 0c should use the pack (after its read-as-built check passes)

1. 0b2 merged and the plan §5.3 read-as-built rows re-checked on `main`. Re-read the
   registry before pinning: tags move (`18.7` was re-pushed 2026-11-26), so confirm the
   digest still names the index the pack read.
2. Pin per `0c-registry-facts.md` §5: `postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328`
   in one Dockerfile Dependabot watches, with a guard on `ci.yml` `services.*.image`;
   `prisma`, `@prisma/client`, `@prisma/adapter-pg` 7.10.1, `pg` and `@types/pg` 8.23.1,
   `asyncpg==0.32.0` with `asyncpg-stubs==0.32.0`; the npm override `effect` 3.22.6 (or
   the `audit` job goes red); the four version-pinned licence exceptions; a Dependabot
   ignore for Prisma 8 pre-releases.
3. Engine: fetch `schema-engine` for commit `d1b3f377…` by the pinned sha256s, export
   `PRISMA_SCHEMA_ENGINE_BINARY`, assert `PRISMA_BINARIES_MIRROR`, `PRISMA_ENGINES_MIRROR`,
   `PRISMA_MIGRATION_ENGINE_BINARY` and `BINARY_DOWNLOAD_VERSION` unset. Every Prisma run
   with `CHECKPOINT_DISABLE=1` and `PRISMA_HIDE_UPDATE_MESSAGE=1`; every
   `prisma generate` with `--no-hints`, with a guard. Config guard: only
   `prisma.config.ts`.
4. OD-54 and OD-91 in the bootstrap: two databases `granivan_paper` and `granivan_live`;
   `POSTGRES_INITDB_ARGS=--auth-local=scram-sha-256 --auth-host=scram-sha-256` and the
   superuser via `POSTGRES_PASSWORD_FILE`, so no line is `trust`; SCRAM passwords
   generated into `db-<base>-<binding>` files. Decide in 0c, with the argv finding
   (`0c-registry-facts.md` §4 item 3) in hand, how `scripts/db/migrate.ts` hands the
   migrator's password to Prisma without a URL on disk or in a long-lived argv (for
   example applying `migration.sql` over `pg`, as the Python fixture does); it is a
   technical choice inside OD-91, not a new owner question.
5. Use asyncpg with `asyncpg-stubs` (same minor) for the pytest fixture and its typed
   wrappers: without the stubs pyright strict reports 12 errors on a 20-line probe, with
   them 0 (`0c-registry-facts.md` §3).

## 8. Reproduce the checks

```sh
cd /tmp/claude-0/s/375971675767/scratchpad/prep
python3 -I ref/build_money_vectors.py v3work/money-rebuild.json && cmp v3work/money-rebuild.json vectors/money.json
python3 -I ref/verify_money_vectors.py vectors/money.json
python3 -I check-vectors/v3_check_money.py vectors/money.json
python3 -I v3work/mut_check.py vectors/money.json
python3 -I check-vectors/mutate_divide.py vectors/money.json
python3 -I check-vectors/v3_check_display.py vectors/display.json
python3 -I check-vectors/v3_single_defect.py vectors/display.json
sha256sum 0b2-spec.md 0c-registry-facts.md MK-2?-draft.md occ-notes.md vectors/*
```

## 8. Owner answers (2026-12-09)

- **Q1 (MK-27):** (a). Accept the four agreeing non-OCC primaries; MK-27 is `high`, and its Statement says OCC's own text was not read.
- **Display readings A1, A4, A9:** accepted as written. 0b2 builds them and the display vectors stay unchanged; the 0b2 PR cites this answer instead of asking for sign-off.
