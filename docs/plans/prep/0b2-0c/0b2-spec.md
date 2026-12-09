# Step 0b2 design spec: money, quantity, contract identity, clock and display vectors

Prep for the implementer of Step 0b2. Written 2026-12-09, revised the same day (v2) after
three independent checks; `prep/README.md` lists what changed and why. Nothing in
`/home/user/granivan` or `/home/user/granivan-0a2` was changed. Everything here is a
proposal for the step's pull request. The step's own read-as-built check still runs first
(§2), and wins wherever it disagrees with this file.

Inputs:

- The prompt: `docs/roadmap/phases/phase-00-foundation.md:786-911`.
- The plan: `docs/plans/phase-0-plan.md` §5.2 (lines 207-260), §3.4.
- Architecture: `02-architecture.md` §4.1, §9.5, §10, §11 (G1, G2, G3, G35, G36, G42), §13.5, §13.6, §17.
- Facts MK-1, MK-2, MK-3 and MK-7 (`docs/facts/03-options-market-rules.md:5-11`).
- Step 0b's code in `packages/core/src` and `py/core/src/granivan_core`.
- The sibling prep notes on the OCC symbol (`prep/occ-notes.md`, `prep/MK-27-draft.md`,
  `prep/MK-28-draft.md`).

## 0. How to read this

Prompt items are P1 to P8, in the prompt's order:

- P1: decimal
- P2: Money and FX
- P3: Price and Quantity
- P4: ContractId and notional
- P5: OCC symbol
- P6: Clock
- P7: float lint
- P8: display vectors

Hardening items are H1 to H11, in the prompt's order:

| Id | Hardening item (shortened) |
| --- | --- |
| H1 | `Money<USD>` + `Money<EUR>` does not compile; a type test proves it |
| H2 | A notional without the multiplier does not compile; XSP 1 @ 1.25 = USD 125.00 |
| H3 | A missing multiplier on a ContractId is refused at parse; no default |
| H4 | A missing settlement time is refused at parse; XSP (PM) and SPX monthly (AM) differ |
| H5 | No tick size hard-coded outside a dated tick table; XSP reads its 0.01 from the table |
| H6 | No ContractId from an OCC symbol alone; the OCC fact file lands before the parser |
| H7 | TS and Python round the same value the same way in every vector |
| H8 | `Date.now()` and `datetime.now()` outside the clock module fail lint |
| H9 | `parseFloat` on a money string fails lint |
| H10 | A missing value renders "—" with a reason, never "0.00" |
| H11 | A mutation of the rounding mode or the multiplier fails at least one test |

F-numbers are the facts in §1. Every module section says which P and H items it serves.

## 1. Facts this spec relies on

All were read on 2026-12-09.

| Id | Fact | Source | Confidence |
| --- | --- | --- | --- |
| F1 | decimal.js latest is **10.6.0**, published 2025-07-06. Licence MIT, no dependencies. Ships `decimal.d.ts` and an ESM build `decimal.mjs`. Integrity `sha512-YpgQiITW3JXGntzdUmyUR1V812Hn8T1YVXhCu+wO3OpS4eU9l4YdD3qjyiKdV6mvV29zapkMeD390UVEf2lkUg==`. | npm registry metadata (`https://registry.npmjs.org/decimal.js`) and the 10.6.0 tarball under `prep/dl/decimaljs/`. GitHub was not read: the rules forbid other repositories. | high |
| F2 | decimal.js defaults: precision 20, rounding 4 (HALF_UP), toExpNeg −7, toExpPos 21, minE/maxE ±9e15, MAX_DIGITS 1e9. Rounding constants: UP 0, DOWN 1, CEIL 2, FLOOR 3, HALF_UP 4, HALF_DOWN 5, HALF_EVEN 6, HALF_CEIL 7, HALF_FLOOR 8. The constructor does not round to precision. Its string regex `/^(\d+(\.\d*)?\|\.\d+)(e[+-]?\d+)?$/i` accepts an exponent, a leading `+` and `.5`. It accepts a bigint. Division by zero returns ±Infinity or NaN and never throws. Trailing zeros are not kept (`1.50` is `1.5`). `sd()` counts from the first to the last non-zero digit. `toFixed(dp)` with no `rm` rounds with the constructor's mode (implicit rounding). It takes the sign from the unrounded value, so a small negative gives `-0.0`. `toDP(dp, rm)` is `finalise(x, dp + x.e + 1, rm)` and does not depend on `precision`. `divToInt` truncates (`divide(x, y, 0, 1, 1)`) and then rounds to `precision`. `div` rounds to `precision`. | `decimal.mjs` 10.6.0, read with grep/sed (`P.toDecimalPlaces` l.1960, `P.toFixed` l.2021, `P.dividedToIntegerBy` l.474). **Read, not executed**: the one probe that would have run it was refused by the session's permission check. | medium |
| F3 | Python `decimal` behaviour. The default context is prec 28, HALF_EVEN, traps InvalidOperation, DivisionByZero and Overflow. `str(Decimal('0.00000001'))` is `1E-8`, while `format(d, 'f')` gives fixed notation. Quantizing −0.001 to 0.01 gives `-0.00`. The constructor accepts `'1e5'`, `' 1'` and Arabic-Indic digits, and does not round. Operators use the thread-local context. `divmod(Decimal(-7), Decimal(2))` truncates toward zero to `(Decimal('-3'), Decimal('-1'))`, as decimal.js `divToInt`/`mod` do, while `divmod(-7, 2)` on `int` floors to `(-4, 1)`. `Context.quantize` raises InvalidOperation when the result's coefficient would exceed `prec` (`quantize` of a 34-digit integer to 2 places, of `1` to 34 places, of `123456789.5` to 30 places, all at prec 34). An Inexact trap raises on any lost non-zero digit. The HALF_EVEN, HALF_UP, HALF_DOWN, UP, DOWN, CEILING and FLOOR results of the first draft's 8 × 7 rounding table (now 56 `decimal.round` vectors, §5.1) were produced here. | `python3 -I` (3.13.18) and the repository venv (3.12.13). The probe is `prep/probes/pydec.py`; the table came from a second command; the quantize and divmod lines were re-run on 2026-12-09 with `python3 -I -c …`. | high |
| F4 | Python `datetime`: resolution 1 µs, range 0001-01-01 to 9999-12-31 23:59:59.999999. Second 60 raises `ValueError: second must be in 0..59`. **`datetime.fromisoformat` silently truncates** a 7- or 9-digit fraction to 6 digits, on both 3.12.13 and 3.13.18. | `python3 -I -c …` and `.venv/bin/python -I -c …` | high |
| F5 | JavaScript `Date`, Node 26.14.0. `Date.UTC(99,0,1)` is 1999-01-01. `Date.UTC(2026,1,30)` normalises to 2026-03-02. `new Date('…00.1234567Z')` truncates to milliseconds. `Date.now()` is an integer. `Temporal` is a global, and `process.versions.tz` is `2026e`. | `node -e …` | high |
| F6 | PostgreSQL 18. `timestamp with time zone`: resolution 1 microsecond; "All timezone-aware dates and times are stored internally in UTC"; precision p is 0 to 6. `bigint` range: −9223372036854775808 to +9223372036854775807. | https://www.postgresql.org/docs/18/datatype-datetime.html ; https://www.postgresql.org/docs/18/datatype-numeric.html | high |
| F7 | ruff 0.17.6, `TID251`. Flagged: `time.time`, `datetime.datetime.now` (also through `from datetime import datetime as dt`), `utcnow`, `datetime.date.today`, `time.monotonic_ns`, `time.perf_counter`, and `decimal.getcontext`/`localcontext` (at the import). A ban on the **module** `decimal` flags `import decimal`, `from decimal import Decimal`, `from decimal import Decimal as D` and `import decimal as dm`. Not flagged: `float("1.5")` under either a `builtins.float` or a `float` entry, and `getattr(time, "time")()`. | Scratch probes `prep/probes/ruffprobe/` and `prep/probes/ruffprobe2/`, run with `.venv/bin/ruff check --config ruff.toml` | high |
| F8 | TypeScript 6.0.3 with the repository's flags (`erasableSyntaxOnly`, `exactOptionalPropertyTypes`, …). An invariance marker `declare readonly [invariant]: (c: C) => C` compiles. With it, each of these is a compile error: `usd.plus(eur)` (TS2345), widening `Money<'USD'>` to `Money<Currency>` (TS2322), an unnarrowed `AnyMoney.plus(AnyMoney)`, `q * p` on the objects (TS2362/2363), `q.times` (TS2339), notional with a contract that lacks a multiplier (TS2345), and an EUR price against a USD contract. **Unary `+usd` and `Number(usd)` compile.** | `prep/probes/tsprobe/` with `tsc --noEmit` | high |
| F9 | Host tz database: `/usr/share/zoneinfo` holds `# version 2026e`. The repository venv has no `tzdata` package. PyPI `tzdata` latest is 2026.6 (Apache-2.0, uploaded 2026-10-28). | `head -1 /usr/share/zoneinfo/tzdata.zi`; `.venv/bin/python -I -c "import tzdata"` (ModuleNotFoundError); `https://pypi.org/pypi/tzdata/json` | high |
| F10 | MK-1: XSP multiplier USD 100, European, cash, PM; tick 0.01 for all series while SPY stays in the Penny program. MK-2: SPX monthly European, AM (SET), trading ends the prior business day, multiplier USD 100, tick 0.05 below 3.00, else 0.10. MK-3: SPXW is PM-settled. MK-7 (rulebook 2026-11-16): XSP 0.01 at all prices. Complex orders: 0.01 or greater; SPX complex (except box/roll) 0.05 or greater. Penny membership is reviewed quarterly. | `docs/facts/03-options-market-rules.md:5-11` | high (as recorded there) |
| F11 | OCC (OSI) symbol: 21 characters. Root up to 6 of `[A-Z0-9]`, right-padded with spaces; then `YYMMDD`, `C`/`P`, and strike × 1000 in 8 digits. All 1,892,439 rows of Cboe Options' All Series file are 21 characters. OCC's series data pads the product symbol to 6. IBKR's FIX tag 6035 uses the padded form. Alpaca's documented symbols are compact (root unpadded, e.g. `AAPL240119C00100000`) and carry `root_symbol` separately. SPXW and SPXO sit under SPX. On Cboe's non-FLEX series file a root ending in a digit is an adjusted class; a FLEX root has a leading digit (`1SPX` … `4SPX`) and can also end in one (FLEX Micro `1SPX9`, Asian `5RUT9`). The date is the expiration date, not the last trading day; 2010-era standard series expired on the Saturday after the third Friday. Alpaca says its `size` "should **not** be used as a multiplier, specially for non-standard contracts". **OCC's own specification page returned 403** and was not read. | Sibling prep note `prep/occ-notes.md` and draft `prep/MK-27-draft.md`, which list every URL and sha256. Read directly by me: tastytrade developer docs, https://developer.tastytrade.com/docs/concepts/instruments-and-symbology/ ("Root — up to 6 alphanumeric characters, right-padded with spaces … Strike — 8 digits, front-padded with zeros, strike multiplied by 1000"; "padding spaces … are significant"); Alpaca https://docs.alpaca.markets/docs/options-trading (updatedAt 2026-11-24, compact `AAPL240119C00100000`); Cboe IC10-48 (2010-02-09, `prep/dl/cboe-ic10-048/`, sha256 b10fdb04…; Saturday expiry at lines 28-30 of its text). Alpaca's `size` caveat and `multiplier` field: https://docs.alpaca.markets/us/reference/get-option-contract-symbol_or_id.md (saved `prep/dl/alpaca/reference_get-option-contract-symbol_or_id.md:101`, sha256 114a5946…) and https://docs.alpaca.markets/us/reference/get-options-contracts.md (`…:105`, sha256 75cf0e44…). FLEX Micro and Asian roots: Cboe US Options FIX spec v2.8.24, Tables 2 and 4 (`prep/dl/cf-occ/cboe-fix.md:341-366`). | high for the layout as this spec uses it (four agreeing primaries). The drafts themselves say `medium` until the owner answers Q1, by the repository's own rule for inference and absence |
| F12 | `canonicalJson` refuses BigInt and class instances (it checks the prototype) and never calls `toJSON`. `assertDecimalString` returns a plain `string`, with no brand. `DECIMAL_STRING_PATTERN` refuses an exponent, `-0`, `+` and a leading `.`. | `packages/core/src/canonical-json.ts:118,143`; `packages/core/src/decimal-string.ts:24-46` | high |
| F13 | Float formatting differs from decimal rounding. In both Python and Node: `0.1 + 0.2` = `0.30000000000000004`. Rounding 2.675 to 2 places gives `2.67` (decimal HALF_UP gives 2.68). Formatting 1.005 to 2 places gives `1.00` (decimal HALF_UP gives 1.01). | `python3 -I -c …`; `node -e …` | high |
| F14 | A later flat-config block replaces an earlier block's options for `no-restricted-syntax` / `no-restricted-imports` on the files they share. inflect-compliance made a seam rule a custom rule for that reason. | `/home/user/inflect-compliance/CLAUDE.md` ("`local/anthropic-client-single-seam` … config blocks replace that list for their own files") | high |

## 2. Precondition: stop until 0a2 is merged

The prompt says: "check that these exist as this prompt assumes … the local ESLint plugin
of Step 0a2 (eslint-rules/, registered as "local") … If one differs, stop and report."

What the 0a2 working tree held on 2026-12-09 (in progress, **not merged**; untracked files
read in `/home/user/granivan-0a2`):

- `eslint-rules/` with `README.md`, `index.js`, `index.d.ts` and one rule,
  `rules/no-retrying-http.{js,d.ts,test.ts,config.test.ts}`, registered as `local` in
  `eslint.config.mjs`. The rule files are CommonJS `.js`; the layout guard
  (`tests/guards/lib/lint-plugin-layout.ts`) allows only `.d.ts`, `.test.ts` and
  `.config.test.ts` companions beside a rule.
- The real-config test plants **virtual** paths (`ESLint.lintText` with a `filePath`) under
  `services/executor/src/`, `services/validator/src/`, `packages/core/src/` and
  `packages/core/scripts/`, in `.ts`, `.mts`, `.cts`, `.js`, `.mjs` and `.cjs`, in a child
  process. §4.11 says what typed linting does to it.
- `deploy/licence-allowlist.yaml`: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD,
  PSF-2.0 and MPL-2.0 (dependency-only), with per-version exceptions. decimal.js 10.6.0 is
  MIT (F1), so it needs **no exception**.
- canonicalJson, contentId, the decimal-string validator and the golden vectors
  (`evals/canonical/vectors.json`, `canonical-vectors.test.ts`), as assumed.

So: 0b2 starts only after 0a2 merges. Then run the read-as-built check again against the
merged tree, not against this list. 0b2's three rules join the existing `local` plugin in
that layout.

## 3. Layout

| Kind | TypeScript (`packages/core/src/`) | Python (`py/core/src/granivan_core/`) |
| --- | --- | --- |
| Instant and calendar date (**added**, see §4.1) | `instant.ts` | `instant.py` |
| Decimal | `decimal.ts` (the only importer of `decimal.js`) | `decimals.py` (the only importer of `decimal`) |
| Decimal-string brand | `decimal-string.ts` (changed) | `decimal_string.py` (changed) |
| Money and FX | `money.ts` | `money.py` |
| Price | `price.ts` | `price.py` |
| Quantity | `quantity.ts` | `quantity.py` |
| Tick tables | `tick-table.ts` | `tick_table.py` |
| ContractId and notional | `contract-id.ts` | `contract_id.py` |
| OCC symbol | `occ-symbol.ts` | `occ_symbol.py` |
| Clock | `clock.ts` (imports only `./instant.ts`) | `clock.py` |
| Display | `display.ts` | `display.py` |
| Zod helpers for the JSON shapes | `packages/core/schemas/money.ts` | generated pydantic models |
| Type tests | `packages/core/src/money.type-test.ts` (compiled by `typecheck`, not matched by Jest's `**/*.test.ts`) | — |

The Python module is named `decimals.py`, not `decimal.py`. The plural keeps it from
shadowing the standard library module for a reader or a tool. The ruff ban in §4.11 also
names the standard module `decimal`, and a file of the same name would make every ban
message ambiguous.

Shared data:

- `evals/money/vectors.json`: hand-written vectors for every module except display.
- `evals/money/tick-tables.json`: the test tick tables, read by both languages and later Swift.
- `evals/money/generated-vectors.json`: seeded, from an oracle (§5.3).
- `evals/display/vectors.json`.
- `evals/README.md` gains all four.

Lint: `eslint-rules/rules/{no-wall-clock,no-float-money,single-import-seam}.js`. Each has a
RuleTester test and a real-config test, in 0a2's pattern. Python: ruff TID251 entries and
`tests/py/test_no_float_money.py` (AST guard).

Dependencies:

- decimal.js `10.6.0`, exact pin (F1).
- `@typescript-eslint/utils` 8.75.0, pinned directly (plan §5.2).
- No Python dependency. 0b2 does no zone conversion (§4.1), so `tzdata` is not needed yet (F9).

## 4. Modules

### 4.1 `instant`: Instant and CalendarDate

**Serves:** P4 (expiry as a calendar date), P1/P2 (the FX as-of instant), P6 (what `now()`
returns), P8 (stale ages). It is plan task 3. Supports H8.

**Why a module of its own:** `clock.ts` must have no npm import, because `ci-wall-time.yml`
runs `node scripts/ci/ci-wall-time.ts` without `npm install`. So Instant cannot live
beside decimal.js. `instant.ts` imports nothing; `clock.ts` imports only it.

**TypeScript.**

```ts
export const INSTANT_INVALID = 'INSTANT_INVALID';
export const CALENDAR_DATE_INVALID = 'CALENDAR_DATE_INVALID';
export class TimeError extends Error { readonly code: TimeErrorCode; readonly reason: string }

export class CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  #brand = true;                                   // nominal: an object literal is never a CalendarDate
  private constructor(year: number, month: number, day: number);  // assigns the three fields
  static parse(text: unknown): CalendarDate;       // ^[0-9]{4}-[0-9]{2}-[0-9]{2}$, 0001..9999, a real day
  static of(year: number, month: number, day: number): CalendarDate;
  plusDays(days: number): CalendarDate;            // integer days
  compare(other: CalendarDate): -1 | 0 | 1;
  equals(other: CalendarDate): boolean;
  toString(): string;                              // YYYY-MM-DD
  toCanonical(): string;
}

export class Instant {
  readonly epochMicros: bigint;
  #brand = true;
  private constructor(epochMicros: bigint);       // this.epochMicros = epochMicros
  static readonly MIN: Instant;                    // 0001-01-01T00:00:00.000000Z
  static readonly MAX: Instant;                    // 9999-12-31T23:59:59.999999Z
  static parse(text: unknown): Instant;            // canonical form only
  static parseRfc3339(text: string, subMicro: 'REFUSE' | 'TRUNCATE'): Instant;
  static fromEpochMicros(us: bigint): Instant;
  static fromEpochMillis(ms: number): Instant;     // safe integer only
  plusMicros(us: bigint): Instant;
  microsSince(earlier: Instant): bigint;           // this − earlier, may be negative
  compare(other: Instant): -1 | 0 | 1;
  equals(other: Instant): boolean;
  utcDate(): CalendarDate;
  toString(): string;                              // YYYY-MM-DDTHH:MM:SS.ffffffZ
  toCanonical(): string;
  toJSON(): string;                                // = toString(); canonicalJson still refuses the instance
}
```

**No parameter properties, anywhere in 0b2.** The repository's `tsconfig.json` sets
`erasableSyntaxOnly`, and `private constructor(readonly x: T)` is not erasable: tsc refuses
it (TS1294) and Node's type stripping refuses it at run time. That matters twice: every
package compiles under that flag, and `scripts/ci/ci-wall-time.ts` runs under plain `node`
with no install (§4.9). Every class declares its fields and assigns them in the
constructor. Probe: `prep/probes/ts-fix/` (`tsc --noEmit -p tsconfig.core.json`, which
compiles `core.ts` and `use.ts`, exits 0; the directory's plain `tsconfig.json` also
includes the strip files, which use `console` under `types: []`, and exits 2; `node strip.ts` prints
`5 true`; `node strip2.ts`, the parameter-property version, is refused), 2026-12-09.

**Every value class carries a `#brand` private field** (CalendarDate, Instant, Dec, Money,
Price, Quantity, FxRate, ContractId). A private constructor does not make a class nominal:
TypeScript compares shapes, so a literal with the same public members type-checks as the
class. A `#private` member does not match any literal. The type test (§7, H2) assigns an
object literal to `ContractId<'USD'>`, `Money<'USD'>` and `Price<'USD'>` under
`@ts-expect-error` (verified in `prep/probes/ts-fix/use.ts`).

**Python.** Frozen slotted dataclasses `CalendarDate(year, month, day)` (with `order=True`)
and `Instant(epoch_micros: int)`. They have the same methods in snake_case. The lenient
parser is `Instant.parse_rfc3339(text, *, sub_micro: Literal["REFUSE", "TRUNCATE"])`.
Errors are `TimeError(ValueError)` with `.code` and `.reason`.

**Semantics.**

- **Precision: microseconds**, held as integer epoch microseconds (bigint in TS, int in
  Python). That is PostgreSQL's resolution (F6) and Python's (F4). The database clock of
  later steps (§17) therefore round-trips without loss. The canonical string always has 6
  fraction digits and a `Z`, so every instant has exactly one spelling. This matters
  because instants go into hashed objects (§4.1 of the architecture).
- **Strict `parse`** accepts only the canonical 27-character form. The lenient
  `parseRfc3339` is for broker and database input:
  - `T`/`t`;
  - `Z`/`z` or a `±HH:MM` offset (`-00:00` reads as UTC);
  - 0 to 9 fraction digits.
  - With `REFUSE`, more than 6 fraction digits is `INSTANT_INVALID` (reason `SUB_MICROSECOND`).
  - With `TRUNCATE`, the extra digits are dropped. That is a floor in time, because
    fraction digits only ever add to a second. Every caller names the choice.
- **Both parsers are hand-written** in both languages, using one proleptic-Gregorian
  days-from-civil algorithm:
  - Python's `fromisoformat` silently truncates sub-microseconds (F4).
  - JavaScript's `Date` truncates to milliseconds, maps year 99 to 1999, and normalises
    Feb 30 to Mar 2 (F5).
  - Python tests use `datetime` only as an oracle.
- **Second 60 is refused** (`INSTANT_INVALID`, reason `LEAP_SECOND`). Neither runtime
  represents it (F4).
- **No zone conversion in 0b2.** A ContractId's expiry is a `CalendarDate` that *means* the
  America/New_York date (P4). No 0b2 code converts an instant to ET:
  - Times are out of 0b2's display vectors (§4.10).
  - The session calendar is Step 1g0's.
  - The first consumer adds the conversion and settles the tz-data question. Node's ICU
    and the host are on 2026e; the venv has no `tzdata` (F9).
  - `utcDate()` is the one calendar projection 0b2 needs, for the guard migration (§4.9).
- **Errors:** `INSTANT_INVALID` (reasons `FORMAT`, `RANGE`, `LEAP_SECOND`,
  `SUB_MICROSECOND`, `OFFSET`) and `CALENDAR_DATE_INVALID` (reasons `FORMAT`, `RANGE`, `DAY`).
  An instant whose date does not exist (`2026-02-29T00:00:00Z`) is `INSTANT_INVALID` with
  reason `RANGE`: the instant has no `DAY` reason, and a vector pins it (reading R-I1).
  Neither refusal carries a field.

**Tests:**

- Vectors (§5.1, `instant` and `calendar_date` sections).
- A hypothesis property against `datetime` as the oracle: epoch µs ↔ string.
- fast-check: round trip through the string.

### 4.2 `decimal`: Dec, rounding modes, DecimalString

**Serves:** P1, P2, P3. Supports H7 and H11.

**The value domain**, the same in both languages. A `Dec` holds a finite decimal with:

- at most **34 significant digits** (`DECIMAL_PRECISION`);
- at most **34 fraction digits** in its minimal form (`DECIMAL_MAX_SCALE`);
- |v| < 10^34.

These bounds, and the per-operation definitions below, make the TS and Python
implementations refuse exactly the same inputs and results, whatever their library
defaults or limits (F2, F3). Where a library has a limit of its own (Python's `quantize`
refuses a coefficient longer than `prec`, F3), the definition below never reaches it.

**TypeScript.**

```ts
// decimal-string.ts (changed): the brand
declare const decimalStringBrand: unique symbol;
export type DecimalString = string & { readonly [decimalStringBrand]: true };
export function isDecimalString(value: unknown): value is DecimalString;   // was: value is string
export function assertDecimalString(value: unknown): DecimalString;        // was: string

// decimal.ts
export const ROUNDING_MODES = ['HALF_EVEN', 'HALF_UP', 'HALF_DOWN', 'UP', 'DOWN', 'CEILING', 'FLOOR'] as const;
export type RoundingMode = (typeof ROUNDING_MODES)[number];
export const DECIMAL_PRECISION = 34;
export const DECIMAL_MAX_SCALE = 34;
export const DECIMAL_MAX_INPUT_LENGTH = 72;
export class DecimalError extends Error { readonly code: DecimalErrorCode }

export class Dec {
  #brand = true;
  private constructor(value: DecimalJs);           // DecimalJs = the private clone (below)
  static readonly ZERO: Dec;
  static readonly ONE: Dec;
  static parse(text: unknown): Dec;
  static fromInteger(n: bigint): Dec;
  static fromUnscaled(unscaled: bigint, scale: number): Dec;   // unscaled × 10^−scale
  plus(o: Dec): Dec;                               // exact or DECIMAL_PRECISION_EXCEEDED / _OUT_OF_RANGE
  minus(o: Dec): Dec;
  times(o: Dec): Dec;
  negated(): Dec;
  abs(): Dec;
  dividedBy(divisor: Dec, scale: number, mode: RoundingMode): Dec;  // one rounding of the exact quotient
  roundTo(scale: number, mode: RoundingMode): Dec; // identity when fractionDigits() <= scale
  compare(o: Dec): -1 | 0 | 1;
  equals(o: Dec): boolean;
  sign(): -1 | 0 | 1;
  isZero(): boolean;
  isInteger(): boolean;
  fractionDigits(): number;                        // of the minimal form
  significantDigits(): number;
  toUnscaled(scale: number): bigint;               // exact, else DECIMAL_SCALE_EXCEEDED
  toFixed(scale: number): DecimalString;           // pads with zeros; never rounds
  toString(): DecimalString;                       // minimal form: no exponent, no trailing zeros, "0" never "-0"
  toJSON(): DecimalString;                         // = toString()
  [Symbol.toPrimitive](hint: string): string;      // "string" → toString(); "number"/"default" → VALUE_COERCION
}
```

A `scale` argument anywhere (`roundTo`, `dividedBy`, `toFixed`, `toUnscaled`,
`fromUnscaled`, `Price.of`, `Price.times`, `Price.rescaled`) must be an integer in
0..34, checked before anything else; otherwise `DECIMAL_SCALE_INVALID` (vectors in
`decimal.round`, `decimal.to_fixed`, `decimal.divide`).

**Python.**

```python
class RoundingMode(StrEnum): HALF_EVEN, HALF_UP, HALF_DOWN, UP, DOWN, CEILING, FLOOR
CONTEXT: Final = decimal.Context(prec=34, rounding=decimal.ROUND_HALF_EVEN,
                                 traps=[decimal.InvalidOperation, decimal.DivisionByZero, decimal.Overflow])
_EXACT: Final = CONTEXT.copy()  # plus the Inexact trap; a deviation from plan §5.2, see below

@final
class Dec:          # wraps one decimal.Decimal; __slots__ = ("_v",)
    @staticmethod
    def parse(text: object) -> Dec: ...
    # from_integer, from_unscaled, plus, minus, times, negated, abs,
    # divided_by(divisor, scale, *, mode), round_to(scale, *, mode),
    # compare, __eq__, __hash__, sign, is_zero, is_integer, fraction_digits,
    # significant_digits, to_unscaled, to_fixed -> DecimalString, to_string -> DecimalString,
    # __str__ = to_string, as_decimal() -> decimal.Decimal (for later py/quant interop)
    # no arithmetic operators; no __float__/__int__/__index__; __bool__ raises TypeError (VALUE_COERCION)
DecimalString = NewType("DecimalString", str)   # in decimal_string.py; assert_decimal_string returns it
```

**Semantics.**

- **Parse**, in order:
  1. A string of at most 72 **UTF-16 code units** (`DECIMAL_OUT_OF_RANGE` above that,
     checked before any library call, as a guard against large inputs). TS reads
     `text.length`; Python counts `sum(2 if ord(c) > 0xFFFF else 1 for c in text)`, because
     `len()` counts code points and 37 astral characters would otherwise be refused at
     step 1 in TS and at step 2 in Python (vectors `parse 36/37 astral characters`, reading
     R-D3).
  2. `DECIMAL_STRING_PATTERN` (`DECIMAL_STRING_INVALID`). This refuses what decimal.js
     and Python would otherwise accept: an exponent, `+`, `.5`, spaces and non-ASCII
     digits (F2, F3).
  3. At most 34 significant digits (`DECIMAL_PRECISION_EXCEEDED`).
  4. The range (`DECIMAL_OUT_OF_RANGE`).

  Parse **never rounds**.
- **Exact arithmetic.** `plus`, `minus` and `times` compute the exact result, then check
  precision first and range second.
  - TS uses a private decimal.js clone, `Decimal.clone({ precision: 128, rounding: 6,
    toExpNeg: -9e15, toExpPos: 9e15 })`. 128 digits exceed any exact result of in-domain
    operands (sums ≤ 69 digits, products ≤ 68), so the clone never rounds. Its rounding
    mode is never relied on.
  - Python uses `_EXACT` (prec 34, Inexact trapped). It raises exactly when the exact
    result has more than 34 significant digits, the same predicate as TS's `sd() > 34`.
    Both then run the same range check. Example: `1.234567890123456789012345678901234 × 9`
    has 35 significant digits and is refused; `× 3` is accepted (F3, verified).
- **Rounding**, `roundTo(scale, mode)`:
  - **If `fractionDigits() <= scale`, the result is the value itself**, in both languages,
    with no library call. This is the case Python's `quantize` cannot do: it pads to
    `scale` digits and refuses a coefficient longer than 34 (F3), so a 34-digit integer to
    2 places, `1` to 34 places and `123456789.5` to 30 places would raise in Python and
    succeed in TS. Vectors pin all three (reading R-D4).
  - Otherwise TS: `x.toDP(scale, RM[mode])`. That is one rounding from the exact value,
    independent of `precision` (F2).
  - Otherwise Python: `quantize(Decimal(1).scaleb(-scale), rounding=…, context=CONTEXT)`.
    On this path the coefficient never exceeds 34 digits. Proof: the input has
    fd > scale fraction digits and at most 34 significant digits. If |v| ≥ 1 it has
    i integer digits with i + fd ≤ 34, so the result has at most i + scale + 1 ≤ 34
    digits, the 1 for a carry. If |v| < 1 the result is at most 10^scale, with at most
    scale + 1 ≤ fd ≤ 34 digits. The range cannot be passed either: with a fraction,
    i ≤ 33, so a carry gives at most 10^33. The reference asserts the bound on every
    rounding it makes (`prep/ref/money_ref.py`, `round_to`).
  - Mode map: TS `RM` is HALF_EVEN 6, HALF_UP 4, HALF_DOWN 5, UP 0, DOWN 1, CEILING 2,
    FLOOR 3 (F2). Python uses `ROUND_*` with the same names.
  - UP and DOWN mean away from and toward zero. HALF_UP and HALF_DOWN break ties away from
    and toward zero.
- **Division**, `dividedBy(divisor, scale, mode)`, uses one integer algorithm, written
  identically in both languages:
  - Scale both operands to integers.
  - Compute the truncated quotient q and the remainder r of a × 10^s ÷ b.
    - TS uses `divToInt` on the 128-digit clone, which is exact here (|q| < 10^102) (F2).
    - Python uses `int` arithmetic with explicit sign handling. Python's `//` floors, so it
      is not used on signed values (F3).
  - Apply the mode from the sign, the comparison of 2|r| with |b|, and the parity of q.

  This is a **single rounding of the exact quotient**. decimal.js `div` and Python's
  context `divide` both round to precision first and then again (double rounding), so
  neither is used.
  - The rounded result is then checked against the domain like every other result:
    more than 34 significant digits is `DECIMAL_PRECISION_EXCEEDED`, and |v| ≥ 10^34 is
    `DECIMAL_OUT_OF_RANGE`, precision first (reading R-D2; vectors `divide 10 by 3 to 34
    HALF_EVEN` and `divide 9999…9 by 0.5 to 0 HALF_EVEN`). It is never rounded again to
    34 digits to make it fit: that would be the double rounding this algorithm exists
    to avoid. A zero divisor throws `DECIMAL_DIVISION_BY_ZERO` before any library
  call; decimal.js would return Infinity (F2).
- **Output** is fixed notation only.
  - `toString()` gives the minimal form.
  - `toFixed(scale)` pads, and throws `DECIMAL_SCALE_EXCEEDED` if the value needs more
    digits. It never rounds, unlike decimal.js `toFixed` (F2).
  - Python builds `to_fixed` and `to_unscaled` from the integer coefficient and exponent
    (`as_tuple()`), never from `quantize` or `scaleb`, which refuse past 34 digits (F3):
    `toFixed(34)` of `1` is a 36-character string with 35 digits, and it is valid.
  - Dec division to an integer, wherever 0b2 needs one, truncates toward zero in both
    languages (`divToInt`; Decimal `divmod`), never Python's flooring `//` on a signed
    `int` (F3; vectors `divide -7 by 2 to 0 DOWN/FLOOR`).
  - Every zero result is normalised to +0 at construction, so `-0`, `-0.00` (F2, F3) and
    `1E-8` (F3) never appear.
- **Every rounding names its mode.** Every TS mode parameter is required (no default), and
  in Python it is keyword-only and required. A type test asserts that `roundTo(2)` does
  not compile.
- **Coercion.** `+dec`, `Number(dec)`, `dec * 2` and `dec < other` compile in TS (F8).
  They call `Symbol.toPrimitive` with the hint `"number"`, and `dec + ''` and `dec == x`
  with `"default"`; all of these throw `VALUE_COERCION` at run time. A template literal
  `` `${dec}` `` and `String(dec)` pass the hint `"string"` and return the minimal form:
  that is a deliberate rendering path, not a coercion. (Hints probed with Node 26.14.0,
  2026-12-09.) The arithmetic and relational forms are also refused by
  `local/no-float-money` (§4.11).

**Deviations from plan §5.2, recorded.** The plan's note row says "a decimal.js clone at
precision 34, HALF_EVEN; an explicit Python Context". This spec keeps one module-level
Python `CONTEXT` exactly as the prompt asks (prec 34, HALF_EVEN, three traps) and adds:

- **`_EXACT`**, a copy with `Inexact` trapped, used for `plus`, `minus` and `times`. Reason:
  the result must be exact or refused, never rounded to 34 digits; the trap is the cheapest
  exact test, and it gives the same predicate as TS's `sd() > 34`.
- **A decimal.js clone at precision 128**, not 34. Reason: decimal.js rounds every
  arithmetic result to `precision`, so at 34 an inexact sum would be rounded before the
  precision check could see it. 128 holds every exact in-domain result (sums ≤ 69 digits,
  products ≤ 68) and the division remainder arithmetic.

No public result is "rounded to 34 significant digits HALF_EVEN": every result is exact
within the domain or refused, and every rounding is a `roundTo` or `dividedBy` with a named
mode and scale. The test for that is a property test (fast-check, hypothesis) that every
result of `plus`, `minus`, `times`, `roundTo` and `dividedBy` satisfies the domain
(`significantDigits() <= 34`, `fractionDigits() <= 34`, |v| < 10^34) or was refused with
the named code, and the M1 context assertion below. A test that "every result is rounded
to 34 digits" would instead assert the double rounding M10 exists to catch.

**The seam.**

- `local/single-import-seam` allows `decimal.js` in `packages/core/src/decimal.ts` only,
  named exactly. It catches import, `export … from`, `import()` and `require`.
- In Python, the TID251 module ban on `decimal` (F7) allows it in `decimals.py` and the
  per-file exceptions listed in §4.11.

**Tests:**

- Vectors (§5.1 `decimal`) and the generated set (§5.3).
- fast-check / hypothesis: parse ∘ toString is the identity on domain values;
  `plus` is commutative and associative where exact.
- `roundTo` agrees with the Fraction oracle (§5.3).
- A config assertion that `CONTEXT` is exactly prec 34, HALF_EVEN, with the three traps.
  This is the only detector for a mutation of the context's rounding, because no
  operation relies on it (§7, M1).

### 4.3 `money`: Money<C> and FX

**Serves:** P2. Supports H1, H2 and H7.

**TypeScript.**

```ts
export const CURRENCIES = ['USD', 'EUR'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const CURRENCY_SCALE: { readonly [K in Currency]: 2 };
export const MONEY_MAX_MINOR = 2n ** 63n - 1n;                 // PostgreSQL bigint (F6)
declare const invariant: unique symbol;

export class Money<C extends Currency> {
  readonly currency: C;
  readonly minor: bigint;
  declare readonly [invariant]: (c: C) => C;                  // makes Money<C> invariant (F8)
  #brand = true;                                               // nominal (§4.1)
  private constructor(currency: C, minor: bigint);
  static ofMinor<C extends Currency>(currency: C, minor: bigint): Money<C>;
  static zero<C extends Currency>(currency: C): Money<C>;
  static parseAmount<C extends Currency, A>(currency: C, amount: NotPriceText<A>): Money<C>;  // "125.00"
  static parse(json: unknown): AnyMoney;                       // {"currency","amount"}, strict keys
  static parseAs<C extends Currency>(currency: C, json: unknown): Money<C>;
  plus(o: Money<C>): Money<C>;
  minus(o: Money<C>): Money<C>;
  negated(): Money<C>;
  abs(): Money<C>;
  timesInteger(n: bigint): Money<C>;
  scaledBy(factor: Dec, mode: RoundingMode): Money<C>;         // round(minor × factor) once, in integers
  compare(o: Money<C>): -1 | 0 | 1;
  equals(o: Money<C>): boolean;
  sign(): -1 | 0 | 1;
  isZero(): boolean;
  amount(): DecimalString;                                     // fixed scale 2
  toCanonical(): { currency: C; amount: DecimalString };
  toJSON(): { currency: C; amount: DecimalString };            // = toCanonical(), for logs only
  [Symbol.toPrimitive](hint: string): string;                  // number/default → VALUE_COERCION
}
export type AnyMoney = { [K in Currency]: Money<K> }[Currency];
export function isCurrency(x: unknown): x is Currency;

export class FxRate<F extends Currency, T extends Currency> {
  readonly from: F;
  readonly to: T;
  readonly rate: Dec;
  readonly source: string;
  readonly asOf: Instant;
  #brand = true;
  private constructor(from: F, to: T, rate: Dec, source: string, asOf: Instant);
  static of<F extends Currency, T extends Currency>(from: F, to: T, rate: Dec, source: string, asOf: Instant): FxRate<F, T>;
  static parse(json: unknown): AnyFxRate;      // {"from","to","rate","source","as_of"}
  toCanonical(): { from: F; to: T; rate: DecimalString; source: string; as_of: string };
}
export function convert<F extends Currency, T extends Currency>(m: Money<F>, fx: FxRate<F, T>, mode: RoundingMode): Money<T>;
export function convertBack<F extends Currency, T extends Currency>(m: Money<T>, fx: FxRate<F, T>, mode: RoundingMode): Money<F>;
```

**Python.**

```python
Currency = Literal["USD", "EUR"]
CURRENCIES: Final = ("USD", "EUR")
CURRENCY_SCALE: Final[Mapping[Currency, int]]
MONEY_MAX_MINOR: Final = 2**63 - 1

@final
@dataclass(frozen=True, slots=True, eq=False)
class Money:
    currency: Currency
    minor: int
    # of_minor, zero, parse_amount, parse, parse_as
    # __add__, __sub__, __neg__, __abs__
    # __mul__/__rmul__ (int only; bool refused)
    # scaled_by(factor: Dec, *, mode)
    # __eq__, __lt__, __le__, __gt__, __ge__, __hash__ ((currency, minor))
    # amount() -> DecimalString, to_canonical() -> dict[str, str]
    # __bool__ raises TypeError (VALUE_COERCION); no __float__/__int__/__index__

class FxRate: ...                 # frozen dataclass; parse, to_canonical
def convert(m: Money, fx: FxRate, *, mode: RoundingMode) -> Money: ...
def convert_back(m: Money, fx: FxRate, *, mode: RoundingMode) -> Money: ...
```

Python's `Money` is not generic. The prompt asks for a runtime `CURRENCY_MISMATCH` in
Python, and a pyright-level check was not probed, so this spec claims none.

**Semantics.**

- **The currency is a runtime field as well as a type parameter.**
  - A phantom generic alone compiles across currencies (plan §5.2, tsc probe). The
    `readonly currency: C` field plus the invariance marker make the cross-currency
    operations compile errors (F8).
  - A runtime check also throws `CURRENCY_MISMATCH`, for values that crossed an `any` or
    JSON boundary.
  - `parse` returns `AnyMoney`, which must be narrowed (`m.currency === 'USD'`) or read
    through `parseAs` before arithmetic (F8: an unnarrowed `AnyMoney.plus` does not compile).
- **Python comparisons.** `+`, `-`, `==`, `<`, `<=`, `>` and `>=` across currencies raise
  `CURRENCY_MISMATCH`, as the prompt asks of "comparing". Against a non-Money, `__eq__`
  returns `NotImplemented`.
  - **Consequence:** a membership test in a mixed-currency list raises. That is the intent,
    and the docstring says so.
  - The hash includes the currency.
- **Minor units:** bigint and int, bounded to |minor| ≤ 2^63 − 1 so they fit a PostgreSQL
  `bigint` (F6). Outside that is `MONEY_OUT_OF_RANGE`.
- **Serialisation** is `{"amount": "125.00", "currency": "USD"}`. The amount has exactly
  the currency's scale: 2 fraction digits for both USD and EUR.
  - `"125"` and `"125.0"` are `MONEY_SCALE_INVALID`.
  - `-0.00` is refused by the 0b grammar (F12).
  - Keys are strict: missing, extra or non-string values are `MONEY_INVALID`.
  - An unknown currency is `CURRENCY_UNKNOWN`. The union is closed.
  - `canonicalJson(money)` is refused (F12). Hashing goes through `toCanonical()`, and a
    test asserts the refusal.
  - `toJSON` exists only so that a log line is not `{}`; canonicalJson never calls it (F12).
- **`parseAmount` refuses a price's text at compile time.** `Price.text()` returns
  `PriceText`, a sub-brand of `DecimalString`, and `NotPriceText<A>` is `never` for it, so
  `Money.parseAmount('USD', price.text())` does not compile: a per-share price is not an
  amount of money, and `notional()` is the only way from one to the other (P4). `unknown`
  wire input and plain strings still compile. **Residual:** `String(price.text())`
  launders the brand and compiles; the run-time check cannot tell the strings apart, so
  this is a type-level guard only. (Probe `prep/probes/ts-fix/use.ts`, `tsc --noEmit -p
  tsconfig.core.json` exits 0 with all three `@ts-expect-error` lines used; removing one
  gives TS2345; negative control `tsconfig.neg.json` / `use-neg.ts`, 2026-12-09.)
- **`scaledBy` is integer arithmetic.** n = minor × c and d = 10^k, where factor = c ×
  10^−k (TS: `factor.toUnscaled(factor.fractionDigits())`; Python: the `as_tuple()`
  coefficient), and the result is `roundInt(n, d, mode)`: one rounding, then the range
  check (`MONEY_OUT_OF_RANGE`). The product is never a Dec: a 19-digit `minor` times a
  34-digit factor has up to 53 digits, which the 34-digit domain refuses
  (`DECIMAL_PRECISION_EXCEEDED`) even when the rounded result is in range (vector `money USD
  92233720368547758.07 scaled by 0.5000000000000000000000000000000001 HALF_EVEN`).
- **FX** is an explicit object: rate, source and as-of instant (P2).
  - `parse` reads `{"as_of","from","rate","source","to"}`. **Every refusal is
    `FX_RATE_INVALID`**, with `.field` naming the member and `.reason` one of `MISSING`,
    `EXTRA` or `INVALID`, checked in this order: a missing key (key order), an extra key
    (sorted), then `as_of` (a canonical instant, §4.1), `from` and `to` (a known
    currency), `rate`, `source`, and last `from ≠ to` (reported on `to`). An unknown
    currency here is therefore `FX_RATE_INVALID`, not `CURRENCY_UNKNOWN`: one code per
    object, as for ContractId (reading R-F1).
  - `rate` is a positive Dec **written in minimal form**: `"1.1"` is accepted and `"1.10"`
    refused, because the canonical writer emits `rate.toString()` and a parse/write round
    trip must be byte-exact (the same rule as every other Dec on the wire).
  - `source` is a string of 1 to 128 UTF-16 code units.
  - `convert` computes round(minor × rate × 10^(scale_to − scale_from), mode), once, in
    integers as `scaledBy` does.
  - `convertBack` divides through `dividedBy` at the from-currency's scale (one rounding).
  - **"Nothing else"** is read as no implicit or global rate. The rounding mode is still a
    required argument, because every rounding names its mode (P1).
  - FX sources are out of scope (prompt).
- **Lesson from inflect** (`spending-authority.ts:83-143`): integer minor units, currency
  beside the amount, BigInt comparisons, and a currency change that is never comparable.
  Here the bound is PostgreSQL's (F6), not `Number.MAX_SAFE_INTEGER`.

**Tests:**

- Type tests (§7, H1).
- fast-check and hypothesis: associativity and commutativity on minor units within range;
  `parse(toCanonical(m)) == m`; round trip through the decimal string with no loss.
- Vectors (§5.1 `money`, `fx`).
- A test that `canonicalJson(Money.ofMinor('USD', 1n))` throws `CANONICAL_VALUE_REFUSED`.

### 4.4 `price`: Price<C>

**Serves:** P3. Supports H2 and H5.

**TypeScript.**

```ts
export class Price<C extends Currency> {
  readonly currency: C;
  readonly value: Dec;
  readonly scale: number;                       // value.fractionDigits() ≤ scale ≤ 34
  declare readonly [invariant]: (c: C) => C;
  #brand = true;
  private constructor(currency: C, value: Dec, scale: number);
  static of<C extends Currency>(currency: C, value: Dec, scale: number): Price<C>;
  static parse(json: unknown): AnyPrice;        // {"currency","price"}; scale = the string's fraction digits
  static parseAs<C extends Currency>(currency: C, json: unknown): Price<C>;
  plus(o: Price<C>): Price<C>;                  // scale = max of the two
  minus(o: Price<C>): Price<C>;
  negated(): Price<C>;
  abs(): Price<C>;
  times(factor: Dec, scale: number, mode: RoundingMode): Price<C>;
  rescaled(scale: number, mode: RoundingMode): Price<C>;
  compare(o: Price<C>): -1 | 0 | 1;
  equals(o: Price<C>): boolean;                 // by value
  sign(): -1 | 0 | 1;
  isZero(): boolean;
  text(): PriceText;                            // value.toFixed(scale); PriceText extends DecimalString
  toCanonical(): { currency: C; price: DecimalString };
  [Symbol.toPrimitive](hint: string): string;
}
```

Python: `Price(currency, value: Dec, scale: int)`, a frozen dataclass. It has `+`, `-`
and unary `-` within one currency, and the same named methods. It has **no** `__mul__`.

**Semantics.**

- **"A decimal at a stated scale with its currency."** The scale is part of the value.
  - On the wire it is stated by the string itself: `"1.25"` has scale 2 and `"600.000"`
    scale 3. `parse` keeps it, and `toCanonical` writes `value.toFixed(scale)`, so a parse
    and write round trip is byte-exact.
  - Two prices with different scales compare equal by value. Their canonical bytes differ.
  - `"1.250"` therefore parses to scale 3, not to `1.25` at scale 2: the stated scale is
    kept even when the last digit is zero, and the vector `price 1.250 keeps scale 3`
    pins it (reading R-P1).
  - Producers therefore choose a fixed scale per field: an option price at its tick
    table's scale (2 for both test tables), a strike at 3 (§4.7).
- **The JSON key is `"price"`, not `"amount"`.** With strict keys, a Money object is
  refused as a Price and the reverse (`PRICE_INVALID`).
- **Signed prices are allowed.** A combination's net price and a price change can be
  negative. Callers that need a non-negative price assert it, as the display does (§4.10).
- **There is no `Price × Quantity` and no method that returns Money.** `notional()` (§4.7)
  is the only way from a price to money (P4, G2).
- **Errors:** `PRICE_INVALID` (shape), `PRICE_SCALE_INVALID` (value needs more digits than
  the stated scale, or scale outside 0..34), `CURRENCY_MISMATCH` and `CURRENCY_UNKNOWN`.

### 4.5 `quantity`: Quantity<U>

**Serves:** P3. Supports H2.

**TypeScript.**

```ts
export const QUANTITY_UNITS = ['CONTRACT', 'SHARE'] as const;
export type QuantityUnit = (typeof QUANTITY_UNITS)[number];
export class Quantity<U extends QuantityUnit> {
  readonly unit: U;
  readonly count: bigint;
  declare readonly [invariant]: (u: U) => U;
  #brand = true;
  private constructor(unit: U, count: bigint);
  static contracts(n: bigint): Quantity<'CONTRACT'>;
  static shares(n: bigint): Quantity<'SHARE'>;
  static parse<U extends QuantityUnit>(unit: U, text: unknown): Quantity<U>;
  plus(o: Quantity<U>): Quantity<U>;
  minus(o: Quantity<U>): Quantity<U>;
  negated(): Quantity<U>;
  abs(): Quantity<U>;
  timesRatio(ratio: bigint): Quantity<U>;     // a combination leg's ratio
  compare(o: Quantity<U>): -1 | 0 | 1;
  equals(o: Quantity<U>): boolean;
  sign(): -1 | 0 | 1;
  isZero(): boolean;
  toCanonical(): DecimalString;               // "2", "-1", "0"
  [Symbol.toPrimitive](hint: string): string;
}
```

Python: `Quantity(unit, count: int)`, with `+`, `-` and unary `-` within one unit
(`QUANTITY_UNIT_MISMATCH` otherwise) and `__mul__` by int only. `bool` is refused.

**Semantics.**

- **A signed integer count** in bigint or int, within ±(2^63 − 1) (`QUANTITY_OUT_OF_RANGE`).
- **Serialised as a scale-0 decimal string.** §4.1 makes quantities strings, and the
  schema guard refuses numbers for `qty`/`quantity` (plan §5.2). The 0b pipeline sample
  already writes `size: decimalString('quantity')`.
  - The unit is **not** serialised. The schema field states it, and `parse` takes the
    unit as an argument.
  - `"2.5"` is `QUANTITY_FRACTIONAL`.
  - `"2.0"` is `QUANTITY_INVALID`: not canonical, though the value is an integer.
  - Fractional shares are refused too. Phase 0 trades no shares, and allowing them would
    need a stated share scale.

### 4.6 `tick-table`: dated tick tables and their references

**Serves:** P4 (the tick table reference, one test table). Supports H5.

**TypeScript.**

```ts
export const ORDER_TYPES = ['SIMPLE', 'COMPLEX'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];
export interface TickTableRef { readonly name: string; readonly effectiveFrom: CalendarDate }
export interface TickTier { readonly from: Dec; readonly below: Dec | null; readonly increment: Dec } // [from, below)
export interface TickTable {
  readonly name: string;
  readonly effectiveFrom: CalendarDate;
  readonly scale: number;
  readonly source: { readonly fact: string; readonly readOn: CalendarDate };
  readonly tiers: { readonly [K in OrderType]: readonly TickTier[] };
}
export class TickTableRegistry {
  static fromJson(doc: unknown): TickTableRegistry;   // the evals/money/tick-tables.json shape
  get(ref: TickTableRef): TickTable;                  // TICK_TABLE_UNKNOWN
  refs(): readonly TickTableRef[];
}
export function parseTickTableRef(json: unknown): TickTableRef;
export function tickTableRefToCanonical(ref: TickTableRef): { name: string; effective_from: string };
export function tickFor<C extends Currency>(table: TickTable, price: Price<C>, orderType: OrderType): Dec;
export function isOnTick<C extends Currency>(table: TickTable, price: Price<C>, orderType: OrderType): boolean;
export function assertOnTick<C extends Currency>(table: TickTable, price: Price<C>, orderType: OrderType): void; // PRICE_OFF_TICK
export function roundToTick<C extends Currency>(table: TickTable, price: Price<C>, orderType: OrderType, mode: RoundingMode): Price<C>;
```

Python: the same names in snake_case.

**Semantics.**

- **A reference names a dated table**: `{"effective_from": "2026-11-16", "name": "test-xsp"}`.
  The name matches `^[a-z0-9][a-z0-9-]{0,63}$`. The registry resolves the pair exactly. It
  never picks "the latest" and never falls back to a constant.
- **Two tables with one reference and different content** are refused at load
  (`TICK_TABLE_CONFLICT`). An identical repeat is accepted (vectors in `tick.load`).
- **Generic signatures.** `Price<Currency>` as a parameter type does not accept a
  `Price<'USD'>`, because the invariance marker makes `Price` invariant in `C` (F8); the
  three lookups are generic in `C` like `roundToTick` (probe `prep/probes/ts-fix/use.ts`).
- **Tiers.**
  - Each order type has contiguous tiers `[from, below)`. The first starts at 0 and the
    last has `below: null`.
  - Every increment is positive, with at most `scale` fraction digits.
  - Every boundary is a multiple of both adjacent increments.

  Anything else is `TICK_TABLE_INVALID`. The boundary rule is what keeps `roundToTick`
  on tick when it crosses into the next tier (SPX 2.99 UP gives 3.00, which is on 0.10).
- **Lookup** is by |price|, so a negative net price of a combination uses the same tier.
- **Rounding to the tick works on the signed count of increments.** The tier is chosen by
  |p|; then n = p / increment, signed, and the mode rounds n to an integer exactly as
  `Dec.roundTo` rounds a signed value: CEILING toward +∞, FLOOR toward −∞, UP and DOWN
  away from and toward zero, and the HALF modes to the nearest. So on `test-spx`, CEILING
  of −2.99 at 0.05 is −2.95, and UP of −2.99 is −3.00 (reading R-T1, vectors in `tick.round_to_tick`).
  - HALF_EVEN means an even *count*, not an even last digit. SPX 0.075 at 0.05 gives
    1.5 ticks, which rounds to 2 ticks = 0.10.
  - The result has the table's scale.
- **Test tables** live in `evals/money/tick-tables.json` (§5.2).
  - `test-xsp` (MK-1, MK-7): 0.01 at all prices, simple and complex.
  - `test-spx` (MK-2, MK-7): simple 0.05 below 3.00, else 0.10; complex 0.05.
  - `test-tick-0005`: scale 3, 0.005 everywhere. This table is the behavioural proof of
    H5 (§7).

  The prompt says "one test table", but the SPX fixture needs its own table (read-as-built
  row R13). Every test table's name starts with `test-`, so no product data can be
  mistaken for one. The real tables are Step 2d's.

### 4.7 `contract-id`: ContractId and notional

**Serves:** P4. Supports H2, H3, H4, H5 and H6.

**TypeScript.**

```ts
export const STYLES = ['EUROPEAN', 'AMERICAN'] as const;
export const SETTLEMENTS = ['CASH', 'PHYSICAL'] as const;
export const SETTLEMENT_TIMES = ['AM', 'PM'] as const;
// RIGHTS = ['CALL', 'PUT'] comes from occ-symbol.ts

export interface ContractIdFields<C extends Currency> {
  readonly underlying: string;             // ^[A-Z0-9][A-Z0-9.]{0,15}$ e.g. "SPX", "XSP"
  readonly root: string;                   // OSI root, ^[A-Z0-9]{1,6}$ e.g. "SPX", "SPXW", "XSP"
  readonly expiry: CalendarDate;           // the America/New_York calendar date of expiration
  readonly strike: Price<C>;               // scale exactly 3, > 0
  readonly right: Right;
  readonly multiplier: Money<C>;           // per point, > 0
  readonly style: Style;
  readonly settlement: Settlement;
  readonly settlementTime: SettlementTime;
  readonly tickTable: TickTableRef;
  readonly brokerIds: Readonly<Record<string, string>>;  // may be empty
}
export class ContractId<C extends Currency> implements ContractIdFields<C> {
  readonly underlying: string;            // … all eleven fields of ContractIdFields, declared
  readonly multiplier: Money<C>;          //     here and assigned in the constructor (§4.1)
  #brand = true;                          // an object literal is never a ContractId (H2)
  private constructor(fields: ContractIdFields<C>);
  static of<C extends Currency>(fields: ContractIdFields<C>): ContractId<C>;  // validates, no defaults
  static parse(json: unknown): AnyContractId;                                  // CONTRACT_ID_INVALID{field}
  static parseAs<C extends Currency>(currency: C, json: unknown): ContractId<C>;
  get currency(): C;                                                           // the multiplier's
  toCanonical(): ContractIdJson;
  toOccSymbol(): OccSymbol;                     // the one direction allowed
}
export function notional<C extends Currency>(
  contract: ContractId<C>, quantity: Quantity<'CONTRACT'>, price: Price<C>): Money<C>;
```

Python: frozen dataclass `ContractId` with `of`, `parse`, `to_canonical` and
`to_occ_symbol`, and `notional(contract, quantity, price) -> Money`.

**Canonical form** (keys sorted by canonicalJson):

```json
{"broker_ids":{},"expiry":"2026-12-18","multiplier":{"amount":"100.00","currency":"USD"},
 "right":"CALL","root":"XSP","settlement":"CASH","settlement_time":"PM",
 "strike":{"currency":"USD","price":"600.000"},"style":"EUROPEAN",
 "tick_table":{"effective_from":"2026-11-16","name":"test-xsp"},"underlying":"XSP"}
```

**Semantics.**

- **Every field is required at parse. There are no defaults** (P4, H3, H4). A missing or
  invalid field throws `CONTRACT_ID_INVALID` with `.field` naming it and `.reason`
  (`MISSING`, `INVALID`, `EXTRA`). **One refusal per object, in a fixed order**, so both
  languages name the same field: a non-object is `INVALID` on `$`; then the first missing
  key in key order; then the first extra key in sorted order; then each field's validity
  in key order (`broker_ids`, `expiry`, `multiplier`, `right`, `root`, `settlement`,
  `settlement_time`, `strike`, `style`, `tick_table`, `underlying`). A nested parse that
  fails (a bad multiplier Money, a bad strike Price) is reported as `INVALID` on the
  outer field, never as the inner code. The 34 `contract_id.parse` vectors pin the order
  (`refused_field` and `refused_reason`).
  - `multiplier`, `style`, `settlement` and `settlement_time` have no fallback anywhere:
    not in `of`, not in `parse`, not in a fixture helper.
  - A strike whose currency differs from the multiplier's is `INVALID` on `strike`.
  - A strike or multiplier ≤ 0 is `INVALID`.
  - A strike scale other than 3 is `INVALID`.
  - Broker names match `^[a-z][a-z0-9_]{0,31}$`; ids are 1 to 64 printable ASCII
    characters with no space.
- **`root` is added beside `underlying`** (read-as-built row R12). The OSI root and the
  underlying differ for weekly and PM classes: SPXW and SPXO sit under SPX, and Alpaca
  returns `root_symbol` separately (F11). The reason is that the root is the OSI field the
  exchanges and brokers key a series by: `toOccSymbol()` cannot be written without it,
  and an adjusted or FLEX class (`AIV1`, `1SPX`) differs from its underlying in nothing
  else the id holds. It is not the only thing that separates an SPXW contract from the
  SPX monthly on the same date and strike: `settlement_time` (PM against AM, MK-2, MK-3)
  already does.
- **Strike at scale 3**, the OSI resolution: strikes "expressed decimally down to 3
  places" (F11). Every ContractId spells its strike one way, so the canonical bytes, and
  any candidate id hashed over them in Phase 1, are deterministic.
- **Fixtures**, in `packages/core/src/fixtures/contracts.ts` and Python `tests/fixtures.py`,
  built from vectors in `evals/money/vectors.json`:

  | Fixture | underlying / root | expiry | strike | right | multiplier | style | settlement | time | tick table |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | `xsp` | XSP / XSP | 2026-12-18 (Fri) | 600.000 | CALL | USD 100.00 | EUROPEAN | CASH | PM | test-xsp@2026-11-16 |
  | `spxMonthly` | SPX / SPX | 2027-01-15 (third Fri) | 6000.000 | PUT | USD 100.00 | EUROPEAN | CASH | AM | test-spx@2026-11-16 |
  | `testMult10` | TST / TST | 2026-12-18 | 50.000 | CALL | USD 10.00 | AMERICAN | PHYSICAL | PM | test-xsp@2026-11-16 |

  - A test asserts that `xsp.settlementTime !== spxMonthly.settlementTime` (H4).
  - `testMult10` exists so that a notional with the multiplier hard-coded to 100 fails
    (§7, M4). XSP and SPX both have 100, which would hide that mutation.
  - The dates and strikes are test values, not market claims.
- **`notional(contract, quantity, price)`** is minor = price.value × multiplier.minor ×
  quantity.count, exactly, **in integers**: with price.value = c × 10^−k, n = c ×
  multiplier.minor × count and the result is n / 10^k. No Dec product is formed, so
  the 34-digit domain plays no part and both languages reach the same code at the same
  bound.
  - If 10^k does not divide n, the call throws `NOTIONAL_INEXACT`. It does not round: a
    price with 5 decimals against a USD 100 multiplier is a caller error. This is
    checked **first** (TS: `n % d !== 0n`, Python: `n % d != 0`; both are sign-safe as an
    exactness test, and the quotient of an exact division is the same in both).
  - **Then** the range: |minor| ≤ 2^63 − 1, else `MONEY_OUT_OF_RANGE`. A result that is
    both inexact and out of range is `NOTIONAL_INEXACT` (vectors at both signs).
  - `notional` lives in `contract-id.ts`, one of the modules that may read `minor` and
    `count` arithmetically (§4.11).
  - Results:
    - XSP 1 @ 1.25 is USD 125.00 (H2).
    - XSP 1 @ 0.90 is USD 90.00. This is Phase 1's maximum-loss example: width 1.00 minus
      credit 0.10, × 100 × 1.
    - XSP −2 @ 1.25 is USD −250.00, and XSP 1 @ −0.35 (a net credit) is USD −35.00.
    - testMult10 1 @ 1.25 is USD 12.50.
  - `Quantity<'SHARE'>` and a price in another currency do not compile (F8). In Python,
    each raises (`QUANTITY_UNIT_MISMATCH`, `CURRENCY_MISMATCH`).
- **Never from a symbol.** `occ-symbol.ts` does not import `contract-id.ts` at all.
  `ContractId.of(occSymbol)` does not compile, because it lacks multiplier, style,
  settlement, settlement time, tick table and broker ids (type test, H6). Only the reverse
  `toOccSymbol()` exists. Alpaca's own docs warn that its `size` "should not be used as a
  multiplier, specially for non-standard contracts" (F11), and adjusted roots (`AIV1`)
  carry non-standard deliverables. The multiplier must come from the broker's contract
  details, never from a symbol or a default.

### 4.8 `occ-symbol`: OCC symbol parser and formatter

**Serves:** P5. Supports H6.

**Order of work:** two fact files are the PR's first commit, with `01-facts.md`
regenerated, and the parser commit follows them:

- `docs/facts/2026-12-09-occ-option-symbol.md`, **MK-27**: the format. Binds `0b2`.
- `docs/facts/2026-12-09-option-symbol-broker-forms.md`, **MK-28**: what IBKR (FIX, TWS)
  and Alpaca send. Binds `0b2, 1b, 5b`, because 1b and 5b verify its open parts.

Notes:

- The drafts are `prep/MK-27-draft.md` and `prep/MK-28-draft.md`, both `medium` until the
  owner answers Q1. Both were validated with the repository's own `parseDated` and
  `buildFromDir`, and `check-ids.mjs` passes with them (`prep/occ-notes.md` §7).
- The ids were confirmed from the facts folder today: the highest MK is MK-26 in
  `docs/facts/03-options-market-rules.md`. Re-read before committing.
- The dated-file format is `# MK-27` plus the `- Statement/Confidence/Source/Measured/Binds:`
  lines, with no `|` (`scripts/roadmap/build-facts.mjs:24,66-84`).
- If the date moves, so does the filename.
- See Q1 for the OCC-source question.

**TypeScript.**

```ts
export const RIGHTS = ['CALL', 'PUT'] as const;
export type Right = (typeof RIGHTS)[number];
export const OCC_SYMBOL_FORMS = ['PADDED', 'COMPACT'] as const;
export type OccSymbolForm = (typeof OCC_SYMBOL_FORMS)[number];
/** Which form each source sends. Every entry cites MK-28; a new entry needs MK-28 to say so first. */
export const OCC_SYMBOL_SOURCE_FORMS = {
  occ: 'PADDED', cboe: 'PADDED', ibkr_fix: 'PADDED', alpaca: 'COMPACT',
} as const satisfies Record<string, OccSymbolForm>;
export type OccSymbolSource = keyof typeof OCC_SYMBOL_SOURCE_FORMS;

export interface OccSymbol {
  readonly root: string;
  readonly expiry: CalendarDate;
  readonly right: Right;
  readonly strike: Dec;
}
function parseOccSymbol(text: unknown, form: OccSymbolForm): OccSymbol;    // module-private
export function parseOccSymbolFrom(source: OccSymbolSource, text: unknown): OccSymbol;
export function formatOccSymbol(symbol: OccSymbol, form: OccSymbolForm): string;
```

Python: `OccSymbol` frozen dataclass, plus `parse_occ_symbol_from` and
`format_occ_symbol`; the form-taking parser is `_parse_occ_symbol`, not exported.

**Only the source-taking parser is exported.** A caller names where the text came from,
and the map decides the form; a caller cannot pick `COMPACT` for a source MK-28 does not
say sends it. The vectors (`occ.parse`) carry a `source`, so the tests reach the
private parser through the public one. The formatter takes a form, because writing
either form is always well defined.

**Semantics** (from F11 and the sibling notes' §5).

- **PADDED:**
  - Exactly 21 characters.
  - The root field is the first 6 characters: `[A-Z0-9]{1,6}` followed only by trailing
    spaces. An interior space and lowercase are refused.
  - Then 6 digits `YYMMDD`, `C` or `P`, and 8 digits.
- **COMPACT:**
  - 16 to 21 characters.
  - The last 15 characters are the fixed tail; the prefix is the root `[A-Z0-9]{1,6}`.
    Parsing from the right is unambiguous.
  - A 21-character compact string has a 6-character root and is byte-identical to the
    padded form. A vector says so.
- **Date:** `20YY`, with a real calendar date required. Cboe's real test series
  `ZVZZT 990101C00005000` reads as 2099-01-01 (vector). **No weekday rule**: standard
  series of 2010 and earlier expired on the Saturday after the third Friday (Cboe IC10-48,
  F11), so a Saturday is a valid OSI date and the parser never infers a weekday (vector
  `occ parse a Saturday expiry`).
- **Strike:** 8 digits ÷ 1000, a Dec with at most 3 fraction digits, from 0 to 99999.999.
  The parser does not judge a strike's sense. `ContractId` requires it to be > 0.
- **Refusals:** `OCC_SYMBOL_INVALID` with `.reason` in `LENGTH`, `ROOT`, `DATE`, `RIGHT`,
  `STRIKE`. That covers the bad length, bad date and bad right the prompt names.
- **The formatter** refuses what the format cannot hold, with the same code: a root longer
  than 6, a strike with more than 3 decimals or ≥ 100000, a year outside 2000–2099.
- **Compact is accepted only where MK-28 says a source uses it.** Today that is
  `alpaca`. IBKR TWS `localSymbol` padding is undocumented and is measured in 5b (F11), so
  it is not in the map.
- **What the symbol does not carry.** It never carries the multiplier, style, settlement
  or settlement time (H6). Its date is the expiration date, not the last trading day: SPX
  AM monthlies stop the business day before (MK-2). IBKR's TWS `Contract` has both
  `lastTradeDateOrContractMonth` and a separate `lastTradeDate` ("the contract's last
  trading day"); 5b compares the OSI date with both on a paper gateway. No code derives
  one date from another.
- **A trailing digit in a root means nothing to the parser.** On Cboe's non-FLEX series
  file a root ending in a digit is an adjusted class, but FLEX roots (`1SPX9`, `5RUT9`)
  end in digits too (F11). Nothing in 0b2 classifies a root by its characters.

**Tests:**

- Round-trip properties, for each source `src` with form `f = OCC_SYMBOL_SOURCE_FORMS[src]`:
  `parseOccSymbolFrom(src, formatOccSymbol(s, f)) == s` over generated valid symbols, and
  `formatOccSymbol(parseOccSymbolFrom(src, t), f) == t` over generated valid strings.
- The real vectors from the sibling notes (`SPX   261218C03800000`, `SPXW  261231P05800000`,
  `XSP   271217P00555000`, `SPXO  261216P07900000`, `F     261218P00010000`,
  `BRKB  261218C00470000`, `AIV1  280121P00002500`, `CMCS1 280121C00015000`,
  `QQQ   261218C00204780`, `SPX   311219P20000000`, `1SPX  311219C16000010`).
- Refusals for each reason.
- A test that `parseOccSymbolFrom` returns an object without `multiplier`, and one that the
  package index exports no `parseOccSymbol`.

### 4.9 `clock`: Clock, system clock, FixedClock, SteppingClock

**Serves:** P6. Supports H8.

**TypeScript** (`clock.ts` imports only `./instant.ts`; no npm import).

```ts
export interface Clock {
  now(): Instant;            // a UTC instant
  monotonicNs(): bigint;     // for durations and budgets only; never stored or compared across processes
}
export const systemClock: Clock;  // Date.now() → Instant.fromEpochMillis; performance.now() → ns
export class FixedClock implements Clock {
  constructor(at: Instant, monotonicNs?: bigint);
}
export class SteppingClock implements Clock {
  constructor(start: Instant, stepMicros: bigint);   // each now()/monotonicNs() returns, then advances
  advance(us: bigint): void;
}
```

**Python.**

- `Clock` is a `Protocol` with `now() -> Instant` and `monotonic_ns() -> int`.
- `SYSTEM_CLOCK` uses `time.time_ns() // 1000` and `time.monotonic_ns()`.
- `FixedClock` and `SteppingClock` are as in TS.

**Semantics.**

- **The system clock** has millisecond resolution in TS (`Date.now()` is an integer, F5)
  and microsecond resolution in Python.
- **The monotonic reader** uses `performance.now()`, which exists in Node and in browsers,
  so `apps/desk` can use the same clock. It is converted to integer nanoseconds. It is
  exposed for 0f's shutdown budgets and 5b's freshness checks (plan §5.2).
- **SteppingClock** keeps one counter t. `now()` is start + t; `monotonicNs()` is t × 1000.
  Each read returns the current value, then t += step. `advance(d)` adds d without a read.
- **Ticket and lease times** read the database clock in later steps. This step only
  provides the type (P6).
- **Relative test clocks.** Following inflect's `observation-clock-is-relative.test.ts`,
  any fixture for an age-bounded value takes `now` from a FixedClock or the vector's own
  `now` (§4.10), never a fixed instant compared with the wall clock. So no vector can go
  stale when the calendar passes it.

**Migration of the three wall-clock sites** (plan §5.2):

| Site | Today | After |
| --- | --- | --- |
| `scripts/ci/ci-wall-time.ts:15` | `new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)` | `systemClock.now().plusMicros(-BigInt(days) * 86_400_000_000n).utcDate().toString()`, importing `../../packages/core/src/clock.ts` and `instant.ts` by relative path |
| `tests/guards/deferrals.test.ts:5` | `new Date().toISOString().slice(0, 10)` | `systemClock.now().utcDate().toString()` |
| `tests/guards/quarantine.test.ts:5` | same | same |
| `scripts/ci/similarity-scan.ts:181,185` | `const started = Date.now()` … `(Date.now() - started) / 1000` (a duration for a log line) | `systemClock.monotonicNs()` at both points; the difference ÷ 10^9 |

The fourth site is not in plan §5.2's list of three; it was found by grepping the 0a2
tree for every pattern `no-wall-clock` reports (`grep -rnE
'Date\.now|new Date\(\)|performance\.now|process\.hrtime|Temporal\.Now'` over
`*.{ts,mts,cts,js,mjs,cjs}`, 2026-12-09). It is a duration, so it moves to the monotonic
reader, not to `now()`. Re-run the grep on the tree as built: any further hit is either
migrated or the rule's config test names it.

**The no-`node_modules` test exercises the real import graph.** It copies the entry
script and every file it reaches by relative import (`scripts/ci/ci-wall-time.ts`,
`packages/core/src/clock.ts`, `instant.ts`, and whatever they import) into a temporary
directory with no `node_modules`, and runs `node <copy>/scripts/ci/ci-wall-time.ts
--help` there with exit code 0. Testing a pure function instead would prove nothing about
what the shipped module imports. A second assertion reads the import specifiers of
`clock.ts` and `instant.ts` (TypeScript's `preProcessFile`, not a regex) and refuses any
that is not relative.

### 4.10 `display`: the formatter and its vectors

**Serves:** P8 and §9.5. Supports H5, H7 and H10.

**Where it lives:** `packages/core/src/display.ts` and `py/core/src/granivan_core/display.py`.

- Phase 8 names "packages/core (the formatter module and the display vectors of 0b2)",
  Phase 9's Swift reads the same file, and §13.6 lists display vectors under `packages/core`.
- **Trade-off, recorded:** `packages/core` is soak-frozen (G42), so every later display
  tweak resets the soak. The alternative, a separate `packages/display`, would leave two
  homes for price scale and tick logic. That is worse for G1. Phase 8 can still add
  surface formatting (colour, layout) outside core.

**TypeScript.**

```ts
export const DISPLAY_KINDS = ['money', 'pnl', 'price', 'price_change', 'quantity'] as const;
export type DisplayKind = (typeof DISPLAY_KINDS)[number];
export type Surface = 'table' | 'text';
export type ReasonCode = string;                  // ^[A-Z][A-Z_]{0,63}$ (no digits, H10)
export type DisplayValue<T> =
  | { readonly state: 'present'; readonly value: T; readonly asOf: Instant | null }
  | { readonly state: 'missing'; readonly reason: ReasonCode };
export interface DisplayContext {
  readonly surface: Surface;
  readonly now: Instant | null;
  readonly staleAfterMicros: bigint | null;
}
export function formatMoney(v: DisplayValue<AnyMoney>, ctx: DisplayContext): string;
export function formatPnl(v: DisplayValue<AnyMoney>, ctx: DisplayContext): string;
export function formatPrice(v: DisplayValue<AnyPrice>, table: TickTable, ctx: DisplayContext): string;
export function formatPriceChange(v: DisplayValue<AnyPrice>, table: TickTable, ctx: DisplayContext): string;
export function formatQuantity<U extends QuantityUnit>(v: DisplayValue<Quantity<U>>, ctx: DisplayContext): string;
/** The vector runner's entry: parses one (value, instrument, kind, context) and formats it. */
export function formatDisplayVector(input: unknown, tables: TickTableRegistry): string; // DISPLAY_INPUT_INVALID
```

Python mirrors this in snake_case. The formatter is pure: it never reads a clock, and
`now` is an input. `formatQuantity` is generic for the same reason as the tick lookups
(§4.6): `Quantity` is invariant in `U`.

**The context is both or neither.** `now` and `stale_after_s` are given together or both
null; one without the other is `DISPLAY_INPUT_INVALID` (vector X11). `stale_after_s` is
a non-negative decimal string with no leading zero (`"0"` is valid and makes any age
above zero stale: D107, D108; X33, X34), and `now` is a canonical 27-character instant
(X35). A reason code is 1 to 64 characters of `[A-Z_]` starting with a letter (D105,
X37). The instrument's currency must be a known one and the price's (X36, D106).

**Rules**, applied literally from §9.5 (plan §3.4). The readings are in §11.

| Element | Rule |
| --- | --- |
| Digits | ASCII 0–9. The integer part is grouped in threes with `,` from 1,000. The decimal point is `.`. |
| Minus / plus | U+2212 MINUS SIGN `−` / U+002B `+` |
| Currency | The ISO code, U+0020, then the number: `USD 125.00`. No `$`. |
| `money` | An amount (balance, notional, premium) at the currency's scale. The sign is shown only when negative. Never parentheses. |
| `pnl` | A gain or loss. Non-zero always signed. On a `table` surface a loss is also in parentheses around the signed number: `USD (−125.00)`. Zero is `USD 0.00`, unsigned. |
| `price` | At the tick table's **scale**, padded or rounded HALF_EVEN (`DISPLAY_PRICE_ROUNDING`, a named constant). No currency code. Negative is refused. Not snapped to the tick: a mid of 1.27 on SPX shows `1.27`. |
| `price_change` | As `price`, signed when non-zero. A change that rounds to zero is `0.00`. Never parentheses: it is not money. |
| `quantity` | A signed integer: `+2`, `−1`, `0`, `+1,000`. |
| Missing | `— ` (U+2014, U+0020) plus the reason code: `— NO_QUOTE`. A missing value with no reason, or a malformed reason, is refused. Never `0`, `0.00` or `(…)`. |
| Stale | Evaluated when the context has both `now` and `stale_after`; then a present value must carry `as_of`, or it is refused. The age is `now − as_of`. If the age > stale_after, the output is `<formatted> · <age> old` (U+00B7 with spaces). The age is floored and has two units: `12s`, `4m 05s`, `3h 12m`, `2d 04h`. An age equal to stale_after is fresh. If `as_of` is more than 1 s after `now`, the output is `— AS_OF_AFTER_NOW` (1 s is §17's skew bound). Up to 1 s ahead reads as age 0. |
| Tabular figures | A font feature of the renderer (CSS `tabular-nums`, SwiftUI `monospacedDigit`). A string vector cannot assert it. The formatter guarantees ASCII digits and fixed decimals, which tabular rendering needs. |
| Out of 0b2 | Greeks: §9.5 says "fixed per-Greek precision" but no precision is stated anywhere, so a vector would invent one (Phase 8). Times in ET: Step 1h ports the formatters "beside the 0b2 display vectors". The colour and stale style are the renderer's. |

**Errors:** `DISPLAY_INPUT_INVALID`, with `.reason`, for every refused input.

### 4.11 Lint rules and Python guards

**Serves:** P1 (seam), P6, P7. Supports H8 and H9.

**`local/no-wall-clock`** (P6, H8). It runs on every file ESLint lints,
`**/*.{ts,tsx,mts,cts,js,mjs,cjs}`, except `packages/core/src/clock.ts`, which is named
exactly in the rule's options. The four existing sites are migrated (§4.9), not
exempted. The prompt forbids wall-clock reads in every module, and 0a2 already lints all
seven extensions for `no-retrying-http`. It needs no type information, so it sits in an
untyped block. Its config test plants a `.mjs` file calling `Date.now()` as well as a
`.ts` one. It reports:

- `Date.now`;
- `new Date()` with no arguments;
- `Date()` called as a function;
- `performance.now` and `performance.timeOrigin`;
- `process.hrtime` and `process.hrtime.bigint`;
- any `Temporal.Now.*`.

It also reports these reached through `globalThis.`, `window.` or `self.`. `new Date(x)`
with an argument is a conversion and is allowed. Residual risk: computed access
(`globalThis['Da' + 'te']`) is not caught, and the RuleTester file says so.

**`local/no-float-money`** (P7, H9) is typed: `parserOptions.projectService`. It runs on
`packages/**/*.{ts,tsx,mts,cts}`, `services/**/*.{ts,tsx,mts,cts}` and
`apps/worker/src/**/*.{ts,tsx,mts,cts}`. `apps/desk` is left out because it renders
preformatted strings (plan §5.2). JavaScript files carry no types to resolve and are
outside the typed block.

**How typed lint meets planted files** (probes `prep/probes/typedlint/probe.cjs` and
`prep/probes/typedrt/probe.cjs`, Node 26.14.0, ESLint 10.16, typescript-eslint 8.75.0,
2026-12-09):

- A file that no tsconfig includes, such as one passed to `ESLint.lintText(text,
  { filePath })`, fails with a FATAL "was not found by the project service" once a typed
  block covers its path. 0a2's `eslint-rules/rules/no-retrying-http.config.test.ts`
  plants exactly such files under `services/**` and `packages/core/**`, so a typed block
  over those globs turns it red.
- The fix: the config tests construct ESLint with `overrideConfig` adding
  `languageOptions.parserOptions.projectService.allowDefaultProject` set to the planted
  paths. Exact paths: `**` and a bare `*` are refused (FATAL, probe `prep/probes/typedlint/probe2.cjs`).
  At most 8 distinct files may be linted through the default project in one process
  (a ninth is FATAL "Too many files (>8)", probe `prep/probes/typedlint/probe3.cjs`); listing more patterns is
  fine. The limit is `maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING`,
  and 0b2 does not need to raise it. With it, a planted `src/planted.ts` lints and the
  typed rule reports; without it, FATAL. The service is cached per process, which is
  one more reason 0a2 runs each config test in its own child process.
- **0a2's `no-retrying-http.config.test.ts` is updated in the same PR** to pass that
  override for every planted TypeScript path a typed block covers, and is re-run under
  the new config. As built (2026-12-09, `grep` of the 0a2 worktree) it plants six such
  paths, one of them `services/validator-review/src/planted-retry.ts`, which is under
  `services/**` and needs the override like the rest (a seventh, `apps/desk/src/planted-retry.ts`,
  is outside the typed block). Six is within the limit of 8 even in one process. Its `.js`, `.mjs` and `.cjs` plants are outside the typed block and need
  nothing.
- The typed RuleTester: `new RuleTester({ languageOptions: { parser, parserOptions: {
  projectService: { allowDefaultProject: ['planted-*.ts'] }, tsconfigRootDir: __dirname
  } } })`, with each case's `filename` matching the pattern. The rule reaches types
  through `ESLintUtils.getParserServices(context)`.
- No fixture tsconfig is added beside the rules: `tests/guards/lib/lint-plugin-layout.ts`
  allows only `.d.ts`, `.test.ts` and `.config.test.ts` companions.

It reports:

1. `parseFloat(…)` and `Number.parseFloat(…)`, unconditionally in scope. They have no use
   next to money. An `eslint-disable-next-line … -- <reason>` is the visible escape.
2. These operations when an operand's type is `Money`, `Price`, `Quantity`, `Dec` or
   `DecimalString` (the declaration is resolved to its file in `packages/core/src`, so a
   different `Money` type does not match):
   - `Number(x)`, unary `+x` and `-x`, and `Math.*(x)`;
   - `BigInt(x)`;
   - arithmetic (`* / % ** - +`);
   - relational and equality operators. `===` on two Money objects is identity, not value.

   It also reports the same on a member of such a value (`m.minor`, `q.count`) outside
   the defining modules. Arithmetic on `minor` elsewhere bypasses the currency check.
   The defining modules are named by exact path in the rule's options, and a config test
   asserts the list: `packages/core/src/decimal.ts`, `money.ts`, `price.ts`,
   `quantity.ts`, `tick-table.ts`, `contract-id.ts` (for `notional`), `display.ts` (the
   formatters), and their own `*.test.ts` files beside them. No glob, so a new module
   that wants the exemption is a reviewed diff.
   - Only branded `DecimalString`s are proved. A plain `string` holding a decimal is not
     (plan §5.2).

**`local/single-import-seam`** (P1). Options: `{ "decimal.js": ["packages/core/src/decimal.ts"] }`.
It reports an import, re-export, `import()`, `require()` or `import type` of the module
from any other file. It is a custom rule rather than `no-restricted-imports`, because a
later flat-config block would silently replace that rule's list (F14).

Each rule has a RuleTester test with planted code (positive and negative) and a
real-config test that lints a planted file through `eslint.config.mjs`. 0a2 runs that
test in a child process. Each new rule gets its entry in `eslint-rules/README.md`, as
0a2's rules have.

**Python (ruff, `pyproject.toml`).**

```toml
[tool.ruff.lint]
select = ["E", "F", "W", "I", "B", "UP", "N", "S", "RUF", "TID251"]

[tool.ruff.lint.flake8-tidy-imports.banned-api]
"decimal".msg = "Use granivan_core.decimals: operators on decimal.Decimal use the thread-local context (prec 28)."
"time.time".msg = "Wall clock: inject a granivan_core.clock.Clock."
# the same message for each of these:
#   time.time_ns, time.monotonic, time.monotonic_ns, time.perf_counter,
#   time.perf_counter_ns, time.clock_gettime, time.clock_gettime_ns,
#   time.localtime, time.gmtime, time.ctime, time.asctime,
#   datetime.datetime.now, datetime.datetime.utcnow, datetime.datetime.today,
#   datetime.date.today

[tool.ruff.lint.per-file-ignores]
"py/core/src/granivan_core/clock.py" = ["TID251"]
"py/core/src/granivan_core/decimals.py" = ["TID251"]
"py/core/tests/test_canonical_json.py" = ["TID251"]   # imports decimal to prove the writer refuses Decimal
"py/core/tests/test_decimals_context.py" = ["TID251"] # imports decimal to assert CONTEXT's prec, rounding, traps
"scripts/evals/gen_money_vectors.py" = ["S311"]       # random.Random(seed): reproducible, not security
```

The generator needs S311, not TID251: its oracle is `fractions`, and `random.Random`
is flagged by S311 under the `S` rules already selected. **Merging was probed**
(`prep/probes/ruffmerge/`, ruff 0.17.6, 2026-12-09): a file matched by both the existing
`"**/tests/**" = ["S101"]` glob and its own `["TID251"]` entry has both ignored (the
entries are unioned), the generator's S311 is ignored, and the same code in another file
under `scripts/evals/` is still reported.

- The plan bans only `getcontext`, `setcontext` and `localcontext`. **Banning the whole
  module** is stronger: plain `a + b` on `decimal.Decimal` silently uses the thread-local
  precision 28 (F3, the plan's first risk), and no lint can see an operator's operand
  type. A later package that needs raw Decimal (py/quant) gets a reviewed per-file entry.
- A per-file ignore disables all of TID251 in that file. So `clock.py` may also import
  `decimal`, and `decimals.py` may also read the clock. A planted-import test catches the
  first.
- Members of `time` and `datetime` other than those probed in F7 work by the same
  mechanism but were not each probed. The step's planted-file test runs ruff on each one.
- `asyncio`'s `loop.time()` is a method on an instance and cannot be banned this way. It
  is monotonic and is used for timeouts, not wall time. This is recorded as a residual.

**`tests/py/test_no_float_money.py`** (P7). TID251 cannot see the builtin `float()` (F7).
This guard walks `py/core/src/**/*.py` and `py/broker_*/src/**/*.py`, using the
git-listed population from `tests/py/repo_files.py`. It refuses:

- a call to the name `float`;
- any `.from_float(...)`;
- a `Decimal(<float literal>)`.

It allows `isinstance(x, float)` and `type(x) is float` (`canonical_json.py:108` needs
them). It has a planted-source test of its own, so it is behavioural. The tests'
`float("nan")` are out of scope (plan §5.2).

**H8 for Python** is proved by a pytest that runs ruff, with the repository config, on a
planted file in a temporary directory inside the repository root. The file calls
`datetime.datetime.now()` and `time.time()`, and the test asserts TID251 for each.

## 5. Vector files

### 5.1 `evals/money/vectors.json` (format `granivan.money-vectors/1`)

Hand-chosen; drafted as `prep/vectors/money.json` (651 vectors, 236 of them refusals;
sha256 `3ae91009…07815d` on 2026-12-09) by `prep/ref/build_money_vectors.py`, and every
numeric expectation re-derived with `fractions.Fraction` by
`prep/ref/verify_money_vectors.py` ("ok: 651 vectors, 324 numeric expectations
re-derived"). Every expectation, refusal codes, fields and reasons included, was also
re-derived by the checkers' independent `prep/check-vectors/v3_check_money.py`, which reads
nothing under `prep/ref/` (651 checked, 0 mismatches). The file's own `about` and `prep/vectors/money-README.md` are the full
description; this section states the contract the two runners
(`packages/core/src/money-vectors.test.ts`, `py/core/tests/test_money_vectors.py`) read.

**Conventions.**

- Every leaf is a string, `null`, a boolean, an object or an array. No JSON numbers: a
  number would be a float in the Swift reader. `scale` and `plus_days` are decimal
  strings.
- A vector carries exactly one of `expected` or `refused` (`contract_id.fixtures` carry
  `canonical`). `refused` is the error's code.
- `refused_field` and `refused_reason`, when present, are the error's `.field` and
  `.reason`, and a runner asserts them: the field-carrying codes (`CONTRACT_ID_INVALID`,
  `FX_RATE_INVALID`) and the reason-carrying ones (`OCC_SYMBOL_INVALID`,
  `INSTANT_INVALID`, `CALENDAR_DATE_INVALID`).
- `input_json` is JSON text, decoded before the call, for inputs that are not strings
  (a number, `null`, an array). A runner never passes it as a string.
- Expected decimals are written with `toFixed(scale)` after a rounding and in minimal form
  after exact arithmetic.
- `reading` names an interpretation recorded in `money-README.md`; `note` is commentary;
  `double_rounded` is what mutation M10 would give, and is never expected.

**Sections** (the built names; plan §5.2 and the first draft of this spec called the
exact-arithmetic section `decimal.arith`):

| Section | Vectors | What it pins |
| --- | --- | --- |
| `decimal.parse` | 74 | the grammar; the domain (34 significant, 34 fraction, |v| < 10^34); the 72-unit length guard in UTF-16 units (36 and 37 astral characters, R-D3); `input_json` non-strings |
| `decimal.to_fixed` | 16 | padding, `DECIMAL_SCALE_EXCEEDED`, `DECIMAL_SCALE_INVALID`, `toFixed(34)` of 1 |
| `decimal.exact` | 24 | `plus`, `minus`, `times` exact or refused (`0.1 + 0.2 = 0.3`, F13) |
| `decimal.round` | 88 | all seven modes over ties, negatives and zero results; the identity rounds (R-D4); `DECIMAL_SCALE_INVALID` |
| `decimal.arith_round` | 23 | an exact operation followed by one named rounding |
| `decimal.divide` | 94 | all seven modes over ±1/8, 3/8, 1.01/8, 1/−7; −7/2 DOWN and FLOOR; eight vectors carrying `double_rounded`, the result of a precision-34 HALF_EVEN divide followed by the final rounding; three of them end in another mode (HALF_UP, HALF_DOWN, UP) (M10, R-D2) |
| `money.parse`, `money.ops`, `money.scaled_by` | 25, 21, 11 | the shape, the scale, the range; compare −1/0/1, minus across zero; negative ties; the 53-digit product |
| `fx.parse`, `fx.convert` | 15, 9 | every `FX_RATE_INVALID` field; minimal-form rate; convert and convertBack |
| `price.parse`, `price.ops` | 10, 3 | the stated scale (R-P1), shape refusals, plus and minus |
| `quantity.parse`, `quantity.ops` | 22, 9 | canonical integers, `QUANTITY_FRACTIONAL`, overflow, minus |
| `tick.tick_for`, `on_tick`, `assert_on_tick`, `round_to_tick`, `resolve`, `load` | 14, 12, 3, 43, 3, 9 | tiers by |p|; signed rounding (R-T1); unknown refs; `TICK_TABLE_INVALID` and `TICK_TABLE_CONFLICT` |
| `contract_id.fixtures`, `contract_id.parse` | 3, 34 | the three fixtures; every field missing, extra or invalid, in the order of §4.7 (H3, H4) |
| `notional` | 25 | H2; both signs; `NOTIONAL_INEXACT` before `MONEY_OUT_OF_RANGE`; the range at both limits |
| `occ.parse`, `occ.format` | 28, 6 | the real symbols of §4.8 by source (`cboe`, `alpaca`, and `occ` for the two FLEX symbols built from OCC's series rows); the 21-character identity; 2099; a Saturday; one refusal per reason |
| `instant.parse` | 16 | `STRICT`, `REFUSE`, `TRUNCATE`; leap second; range; offsets; R-I1 |
| `calendar_date.parse` | 11 | format, range, day; `plus_days` across a year and a leap day |

Representative values that the rest of this spec cites (each is a vector by that value):
`1.255` HALF_EVEN at 2 = `1.26`, `2.675` HALF_UP = `2.68` and `1.005` HALF_UP = `1.01`
(float gives `2.67` and `1.00`, F13); `998501 ÷ 303859` at 32 HALF_EVEN =
`3.28606689286807367891028404621881`, where a precision-34 first rounding gives `…880`;
EUR 100.00 at 1.0842 = USD 108.42, and EUR 0.05 at 1.0842 = USD 0.05 HALF_EVEN and 0.06
UP; `convertBack` USD 1.00 = EUR 0.92; `test-spx` simple `roundToTick(0.075, HALF_EVEN) =
0.10` and `roundToTick(2.99, UP) = 3.00`; `test-xsp` 0.075 DOWN = `0.07` (Phase 1's
profit-take rule); `ZVZZT 990101C00005000` → 2099-01-01.

### 5.2 `evals/money/tick-tables.json` (format `granivan.tick-tables/1`)

```json
{"format": "granivan.tick-tables/1",
 "about": "Test tables for 0b2. Real tables are built in Step 2d.",
 "tables": [
  {"name": "test-xsp", "effective_from": "2026-11-16", "scale": "2",
   "source": {"fact": "MK-1, MK-7", "read_on": "2026-12-09"},
   "tiers": {"simple":  [{"from": "0", "below": null, "increment": "0.01"}],
             "complex": [{"from": "0", "below": null, "increment": "0.01"}]}},
  {"name": "test-spx", "effective_from": "2026-11-16", "scale": "2",
   "source": {"fact": "MK-2, MK-7", "read_on": "2026-12-09"},
   "tiers": {"simple":  [{"from": "0", "below": "3.00", "increment": "0.05"},
                         {"from": "3.00", "below": null, "increment": "0.10"}],
             "complex": [{"from": "0", "below": null, "increment": "0.05"}]}},
  {"name": "test-tick-0005", "effective_from": "2026-12-09", "scale": "3",
   "source": {"fact": "none: an injected table for the no-hard-coded-tick proof", "read_on": "2026-12-09"},
   "tiers": {"simple":  [{"from": "0", "below": null, "increment": "0.005"}],
             "complex": [{"from": "0", "below": null, "increment": "0.005"}]}}]}
```

- `effective_from: 2026-11-16` is the date of the rulebook that MK-7 read. It is a test
  table's label, not a claim about when the rule took effect.
- `scale` is a string, keeping the file free of JSON numbers.

### 5.3 `evals/money/generated-vectors.json` (format `granivan.money-generated/1`)

H7 asks that TS and Python round the same value the same way "in every vector". The
hand-written vectors cover the chosen cases. This file covers volume.

- **Generator:** `scripts/evals/gen_money_vectors.py`, run as `python -I`, seeded
  `random.Random(20261209)`.
- It writes about 600 cases:
  - `roundTo` over all seven modes;
  - `dividedBy`;
  - exact `plus`/`times`, with their precision and range refusals;
  - `roundToTick` on `test-spx`.
  - It deliberately keeps division cases where rounding first to 34 significant digits
    would change the answer. They are easy to find: three were found in under 200,000
    random tries today.
- The oracle uses **`fractions.Fraction`** and a 15-line rounding function. It shares no
  code with decimal.js or Python's `decimal`, so it checks both implementations
  independently.
- A pytest re-runs the generator and compares bytes (drift check). Both languages' tests
  read the file.

### 5.4 `evals/display/vectors.json` (format `granivan.display-vectors/1`)

**Shape.**

```json
{"format": "granivan.display-vectors/1",
 "tick_tables": "evals/money/tick-tables.json",
 "vectors": [
  {"id": "pnl-table-loss",
   "value": {"state": "present", "value": {"amount": "-125.00", "currency": "USD"}, "as_of": null},
   "instrument": null,
   "kind": "pnl",
   "context": {"surface": "table", "now": null, "stale_after_s": null},
   "expected": "USD (−125.00)"}],
 "refused": [ {"id": "…", "value": "…", "instrument": "…", "kind": "…", "context": "…", "code": "DISPLAY_INPUT_INVALID"} ]}
```

- `value.value` holds Money JSON for money and pnl, Price JSON for price and
  price_change, and a scale-0 string for quantity.
- `instrument` is `{"currency": "USD", "tick_table": {"effective_from": "…", "name": "…"}}`
  for the price kinds, and `null` otherwise.
- `stale_after_s` is a decimal string of whole seconds.
- The tuple is the prompt's 4-tuple. Every leaf is a string or `null` (see R15).

**The vectors.** Fixed `now = 2026-12-09T15:00:00.000000Z` in the stale group.

| id | kind | input (value; instrument; surface; as_of, stale_after) | expected |
| --- | --- | --- | --- |
| D01 | money | USD 125.00 | `USD 125.00` |
| D02 | money | USD 0.00 | `USD 0.00` |
| D03 | money | USD -90.00; text | `USD −90.00` |
| D04 | money | USD -90.00; table | `USD −90.00` |
| D05 | money | EUR 1234567.89 | `EUR 1,234,567.89` |
| D06 | money | USD 92233720368547758.07 | `USD 92,233,720,368,547,758.07` |
| D07 | money | USD 999.99 | `USD 999.99` |
| D08 | money | USD 1000.00 | `USD 1,000.00` |
| D09 | pnl | USD 125.00; text | `USD +125.00` |
| D10 | pnl | USD -125.00; text | `USD −125.00` |
| D11 | pnl | USD -125.00; table | `USD (−125.00)` |
| D12 | pnl | USD 125.00; table | `USD +125.00` |
| D13 | pnl | USD 0.00; table | `USD 0.00` |
| D14 | pnl | USD -0.01; table | `USD (−0.01)` |
| D15 | pnl | EUR -1234.50; table | `EUR (−1,234.50)` |
| D16 | price | 1.25; test-xsp | `1.25` |
| D17 | price | 1.2; test-xsp | `1.20` |
| D18 | price | 1.255; test-xsp | `1.26` |
| D19 | price | 1.265; test-xsp | `1.26` |
| D20 | price | 1.2651; test-xsp | `1.27` |
| D21 | price | 0; test-xsp | `0.00` |
| D22 | price | 1234.5; test-xsp | `1,234.50` |
| D23 | price | 2.675; test-xsp | `2.68` (float formatting gives `2.67`, F13) |
| D24 | price | 3.1; test-spx | `3.10` |
| D25 | price | 1.27; test-spx | `1.27` (not snapped to 0.05) |
| D26 | price | 1.25; test-tick-0005 | `1.250` |
| D27 | price | 1.2505; test-tick-0005 | `1.250` |
| D28 | price_change | 0.05; test-xsp | `+0.05` |
| D29 | price_change | -0.1; test-xsp | `−0.10` |
| D30 | price_change | 0; test-xsp | `0.00` |
| D31 | price_change | -0.004; test-xsp | `0.00` |
| D32 | price_change | -0.10; test-xsp; table | `−0.10` |
| D33 | quantity | 2 | `+2` |
| D34 | quantity | -1 | `−1` |
| D35 | quantity | 0 | `0` |
| D36 | quantity | 1000 | `+1,000` |
| D37 | money | missing NO_QUOTE | `— NO_QUOTE` |
| D38 | price | missing MARKET_CLOSED; test-xsp | `— MARKET_CLOSED` |
| D39 | pnl | missing NO_MARK; table | `— NO_MARK` |
| D40 | quantity | missing NOT_RECONCILED | `— NOT_RECONCILED` |
| D41 | price | 1.25; as_of now−3s; stale 5 | `1.25` |
| D42 | price | 1.25; now−5s; 5 | `1.25` (age = stale_after is fresh) |
| D43 | price | 1.25; now−5.999999s; 5 | `1.25 · 5s old` |
| D44 | price | 1.25; now−12s; 5 | `1.25 · 12s old` |
| D45 | price | 1.25; now−245s; 5 | `1.25 · 4m 05s old` |
| D46 | price | 1.25; now−3h12m30s; 5 | `1.25 · 3h 12m old` |
| D47 | price | 1.25; now−2d4h; 5 | `1.25 · 2d 04h old` |
| D48 | pnl | USD -125.00; table; now−60s; 5 | `USD (−125.00) · 1m 00s old` |
| D49 | price | 1.25; now+0.5s; 5 | `1.25` |
| D50 | price | 1.25; now+2s; 5 | `— AS_OF_AFTER_NOW` |

**Refused** (`DISPLAY_INPUT_INVALID`):

- missing with no reason;
- reason `"no quote"`;
- `price` of `-1.25`;
- a price in EUR against a USD instrument;
- an amount given as a JSON number;
- a staleness context with a present value and no `as_of`;
- `money` with an instrument;
- kind `"delta"`;
- an unknown tick-table reference;
- money `"125.0"`;
- `now` without `stale_after_s`.

The vectors as written in the file give `as_of` as full instants. The "now−12s" shorthand
above is for reading only.

**The draft file is larger than this table.** `prep/vectors/display.json` (sha256
`ea3dd430…e4bc41`, 2026-12-09) holds 108 accepted vectors and 37 refusals: D01–D50 above,
each matching the independent reference; D51–D108, among them a positive money and a
positive quantity on a table (D103, D104), a 64-character reason (D105), an EUR price
with an EUR instrument (D106) and `stale_after_s` 0 at ages 0 and 1 s (D107, D108); and
refusals X01–X37, among them `stale_after_s` negative or with a leading zero (X33, X34),
a non-canonical `now` (X35), a GBP instrument (X36) and a reason with a digit (X37). No
mutation of the 22 in `prep/ref/mutate_display.py` survives it.
`prep/vectors/display-README.md` describes every vector and reading; the step copies the
file to `evals/display/vectors.json` after its own read-as-built check.

## 6. Error codes

Each module exports its codes as constants and an error class with `.code`, as 0b does
(`DECIMAL_STRING_INVALID`, `CanonicalJsonError`). Python errors subclass `ValueError` with
`.code`. These are library codes. They do not go into §6.3.1, which holds only Validator
and Executor refusals; 0b's codes are not listed there either. The Validator maps a parse
failure to its own `SCHEMA_INVALID`.

| Module | Codes |
| --- | --- |
| decimal | `DECIMAL_STRING_INVALID` (existing), `DECIMAL_PRECISION_EXCEEDED`, `DECIMAL_OUT_OF_RANGE`, `DECIMAL_DIVISION_BY_ZERO`, `DECIMAL_SCALE_EXCEEDED` (the value needs more fraction digits than the scale), `DECIMAL_SCALE_INVALID` (the scale argument is not an integer in 0..34; checked first) |
| all value classes | `VALUE_COERCION` (TS `toPrimitive`; Python `__bool__`) |
| money | `MONEY_INVALID`, `CURRENCY_UNKNOWN`, `CURRENCY_MISMATCH`, `MONEY_SCALE_INVALID`, `MONEY_OUT_OF_RANGE`, `FX_RATE_INVALID` (`.field`: `$`, `as_of`, `from`, `rate`, `source`, `to`; `.reason`: `MISSING`, `EXTRA`, `INVALID`) |
| price | `PRICE_INVALID`, `PRICE_SCALE_INVALID` |
| quantity | `QUANTITY_INVALID`, `QUANTITY_FRACTIONAL`, `QUANTITY_UNIT_MISMATCH`, `QUANTITY_OUT_OF_RANGE` |
| tick-table | `TICK_TABLE_INVALID`, `TICK_TABLE_UNKNOWN`, `TICK_TABLE_CONFLICT`, `PRICE_OFF_TICK` |
| contract-id | `CONTRACT_ID_INVALID` (`.field`: `$` or one of the eleven keys; `.reason`: `MISSING`, `EXTRA`, `INVALID`), `NOTIONAL_INEXACT` |
| occ-symbol | `OCC_SYMBOL_INVALID` (`.reason`: LENGTH, ROOT, DATE, RIGHT, STRIKE) |
| instant | `INSTANT_INVALID` (`.reason`: FORMAT, RANGE, LEAP_SECOND, SUB_MICROSECOND, OFFSET), `CALENDAR_DATE_INVALID` (`.reason`: FORMAT, RANGE, DAY) |
| display | `DISPLAY_INPUT_INVALID` (`.reason`) |

A code or reason is `^[A-Z][A-Z_]{0,63}$`: no digits, the same pattern as a display
reason code (§4.10), so H10's "no digit after a missing marker" holds for every code the
formatter could be handed. `.field` is a JSON key of the object refused, or `$` for the
object itself, and only the two per-object codes carry it.

## 7. Hardening proof map and mutations

| H | Proof (test or recorded run) |
| --- | --- |
| H1 | `money.type-test.ts`: `@ts-expect-error -- adding USD to EUR must not compile` on `usd.plus(eur)`, plus the same for `minus`, `compare` and widening to `Money<Currency>`. Positive control: `usd.plus(usd2)` compiles. Python: `test_money.py` asserts `CURRENCY_MISMATCH` for `+`, `-`, `==` and `<`. |
| H2 | Type test: `notional` with a contract literal that lacks `multiplier` does not compile, and neither does an object literal with every field, because `ContractId`, `Money` and `Price` carry a `#brand` private field (a private constructor alone does not make a class nominal: TS compares shapes, §4.1). Also: `q * p`, `q.times(p)`, `notional(xsp, Quantity.shares(1n), p)`, an EUR price, and `Money.parseAmount('USD', p.text())` (PriceText, §4.3). Vector: XSP 1 @ 1.25 = USD 125.00. |
| H3 | Vector: the contract without `multiplier` → `CONTRACT_ID_INVALID{multiplier}`, in both languages. Type test: `ContractId.of({...without multiplier})` does not compile. |
| H4 | Vector: without `settlement_time` → refused. Fixture test: `xsp.settlementTime` (PM) ≠ `spxMonthly.settlementTime` (AM). |
| H5 | Behavioural, because G36 refuses a source grep, and **in both languages through the shared files**: `tick.round_to_tick` holds `1.2549` HALF_EVEN as `1.25` on `test-xsp` and `1.255` on `test-tick-0005`, `tick.tick_for` holds `0.005` for the injected table, and the display file holds D16 (`1.25`) and D26 (`1.250`). Both runners read them. A TS test and a pytest each also read the XSP fixture with its ref repointed to `test-tick-0005` and assert the same two changes. Both come from the table and from nothing else. |
| H6 | Type test: `ContractId.of(occSymbol)` does not compile. A runtime test: `parseOccSymbolFrom` returns no `multiplier`. Import graph: `occ-symbol.ts` does not import `contract-id.ts` (the test reads the import declarations with the TS compiler API, not a regex). PR order: the MK-27 and MK-28 commit precedes the parser commit, and the PR body lists both SHAs. |
| H7 | Every `decimal.round`, `divide`, `tick` and display vector, plus the 600 generated cases, run in both languages against one file. |
| H8 | RuleTester: each banned call is refused and `new Date(x)` is allowed. Real config: a planted file outside `clock.ts` fails. Python: the ruff run on a planted file. |
| H9 | RuleTester: `parseFloat(m.amount())` and `Number(price.text())` are refused, and so is `parseFloat` on any string in scope. |
| H10 | D37–D40, D105 and the "missing with no reason" refusal; X37 refuses a reason with a digit, because the pattern is `^[A-Z][A-Z_]{0,63}$`. A test also asserts that no display vector with `state: missing` expects a string containing a digit, which the pattern makes true by construction rather than by luck. |
| H11 | By hand (the harness arrives in 0H). Run each mutation and record the failing test in the PR (below). |

**Mutations to run by hand:**

| # | Mutation | Expected to fail |
| --- | --- | --- |
| M1 | Python `CONTEXT.rounding` → `ROUND_HALF_UP` | the context config test only. No operation relies on the context's mode (§4.2), which is recorded as the honest result |
| M2 | TS `RM.HALF_EVEN` → 4 | `decimal.round` vectors (1.265 → 1.26), D19, generated |
| M3 | Python `RoundingMode.HALF_EVEN` → `ROUND_HALF_UP` | the same vectors in Python |
| M4 | `notional` uses `100n` instead of the multiplier | testMult10 (USD 12.50) |
| M5 | `notional` drops the multiplier (× 1) | XSP USD 125.00 |
| M6 | `ContractId.parse` defaults the multiplier to USD 100 | the H3 runtime vector only, in both languages. A default inside `parse`'s body changes no type, so no `@ts-expect-error` becomes unused; the type test guards `of`, whose `fields` argument requires `multiplier`, and is not sensitive to this mutation |
| M7 | `roundToTick` uses a constant 0.01 | the H5 injected-table test |
| M8 | Display price rounding HALF_EVEN → HALF_UP | D19 (`1.265` → `1.26`) |
| M9 | Display shows `0.00` for missing | D37–D40 |
| M10 | `dividedBy` via a precision-34 `div` then `toDP` in TS, or `CONTEXT.divide` then `quantize` in Python (double rounding) | the eight vectors carrying `double_rounded` (§5.1), and the generated set, which keeps such cases. The mutant's first rounding is HALF_EVEN (the clone's and `CONTEXT`'s mode), whatever the final mode: an UP-then-UP chain can never differ from one UP, so the `UP` trap uses that HALF_EVEN first step (`25 ÷ 21` at 32) |

## 8. Order of work

This follows plan §5.2's tasks, with the commits inside the one PR:

1. Read as built (§2, §10). Stop if 0a2 is not merged.
2. MK-27 and MK-28 fact files and regenerated `01-facts.md`.
3. `instant.ts`/`instant.py`, and the `DecimalString` brand.
4. `decimal`, with `evals/money/vectors.json` (`decimal`) and the generator.
5. `money` and FX.
6. `price` and `quantity`.
7. `tick-table`, the tables file and the H5 test.
8. `contract-id`, the fixtures, `notional` and the type tests.
9. `occ-symbol`.
10. `clock`.
11. `local/no-wall-clock` (all seven extensions), TID251 and the four migrations (§4.9).
12. `local/no-float-money` (typed lint), `local/single-import-seam` and the Python AST
    guard; the `allowDefaultProject` override in 0a2's `no-retrying-http.config.test.ts`,
    re-run under the new config (§4.11).
13. `display` and `evals/display/vectors.json`.
14. Exports, Zod helpers in `packages/core/schemas/money.ts`, `py/core/CLAUDE.md`,
    `evals/README.md`, the implementation note (`docs/implementation-notes/<date>-money-and-contract-identity.md`),
    and the PR with the hardening checklist and the mutation table. The definition of
    done (architecture §13.5) also asks, and the PR checklist lists:
    - the root `CLAUDE.md` G-index entries for the rules this step enforces;
    - a `packages/core/CLAUDE.md` (soak-frozen code: what may change and how);
    - the three new rules' entries in `eslint-rules/README.md`;
    - in the implementation note, the clearfills lesson (amounts as integers or exact
      decimals, never floats; the currency beside the amount) with its source.
    - The Zod helpers: `moneyJson`, `priceJson`, `quantityString`, `contractIdJson`,
      `instantString`, `calendarDateString`. They use strict objects and `decimalString`
      kinds, so the schema guard sees them.

Record the duration change of `lint` from typed linting (plan §2.1).

## 9. Rollback plan and risk note (draft for the PR body)

**Rollback:** revert the merge commit. Nothing outside the repository changes:

- no database;
- no published package;
- the vector files and the fact file are text.

Before the revert, check that no later merged step imports the new modules. If one does,
that step reverts with it.

**Risks and their controls:**

1. **A rounding mode that differs between the languages.** decimal.js defaults to HALF_UP
   at precision 20, and Python operators use the thread-local prec 28 (F2, F3).
   - Controls: one explicit mode per call, no defaults; the domain bounds; the integer
     division algorithm in both languages; the shared vectors; the Fraction-oracle
     generated set; the module-level ban on `decimal` in Python.
2. **A multiplier taken from a default.**
   - Controls: no default in `of` or `parse`; the H3 vector; the type test; the
     testMult10 fixture; mutations M4–M6.
3. **decimal.js returning NaN or Infinity where Python raises.**
   - Control: the zero-divisor check runs before the library; the domain bounds are
     checked on every result.
4. **Typed linting slowing `lint`, or breaking 0a2's config test.**
   - Control: scoped to TypeScript files under `packages`, `services` and
     `apps/worker/src`; the duration is recorded; the planted-file override (§4.11) and a
     re-run of `no-retrying-http.config.test.ts` in the same PR.
5. **A difference from plan §5.2 that a reviewer reads as an accident.**
   - Control: the Python `_EXACT` context and the precision-128 clone are recorded with
     their reasons (§4.2), and so are `roundTo`'s identity path and the integer
     `scaledBy` and `notional`.
6. **One wide PR on soak-frozen code** (G42).
   - Control: commits in the order of §8, each green.

## 10. Read-as-built differences

| # | Sev | Prompt assumes | As built (2026-12-09) | Reading |
| --- | --- | --- | --- | --- |
| R1 | stop | The 0a2 ESLint plugin `eslint-rules/` and the licence allowlist exist | In the unmerged 0a2 worktree (`/home/user/granivan-0a2`, 2026-12-09) both exist: `eslint-rules/` with one rule, `no-retrying-http`, and `deploy/licence-allowlist.yaml`; 0a2 is in progress and not merged (§2) | Merge 0a2, then rerun this check on `main`. decimal.js is MIT, so it needs no licence exception, only the allowlist check to pass. |
| R2 | — | canonicalJson, contentId, the decimal-string validator and golden vectors pass in both languages | Present: `canonical-json.ts`, `content-id.ts`, `decimal-string.ts` and Python twins; `evals/canonical/vectors.json` with `canonical-vectors.test.ts` | Matches. |
| R3 | adapt | `packages/core/decimal`, `packages/core/clock` | Modules are flat under `packages/core/src/`. `packages/core/schemas/decimal.ts` is a Zod builder, not a serialiser. Python is `py/core/src/granivan_core/` | The flat names of §3. `instant.ts` is added, because `clock.ts` must be npm-free. Python `decimals.py` (plural). |
| R4 | adapt | A ruff banned-api entry for `float()` | TID251 does not flag the builtin `float` (F7) | A pytest AST guard over `py/core/src` and `py/broker_*/src`. |
| R5 | adapt | A ruff banned-api entry for `datetime.now`/`time.time` | Works (F7). The plan adds `getcontext`/`setcontext`/`localcontext` | Ban the whole `decimal` module instead (F7 shows it works), because operators use the thread-local context. |
| R6 | adapt | Nothing outside the clock reads wall time | `scripts/ci/ci-wall-time.ts:15`, `tests/guards/deferrals.test.ts:5`, `tests/guards/quarantine.test.ts:5`, and a fourth not in plan §5.2, `scripts/ci/similarity-scan.ts:181,185` (a duration); `ci-wall-time.yml` runs without `npm install` | Migrate all four (§4.9); `clock.ts` and `instant.ts` stay npm-free. |
| R7 | adapt | `no-float-money` recognises Money/Price/Quantity and decimal strings | ESLint has no type information; `assertDecimalString` returns `string` (F12) | Typed lint plus a `DecimalString` brand; only branded strings are proved. |
| R8 | adapt | The lint scope "under packages/ and services/" | Exit rules live in `apps/worker` (§10) | Add `apps/worker/src`; leave `apps/desk` out and say why. |
| R9 | adapt | Quantity is an integer | §4.1 makes quantities strings; the schema guard refuses numbers for `qty`/`quantity` | A bigint/int class, serialised as a scale-0 decimal string. |
| R10 | adapt | Money "serialised as {…}" | canonicalJson refuses class instances and never calls `toJSON` (F12) | An explicit `toCanonical()`, and a test that a raw instance is refused. |
| R11 | adapt | "type tests (tsd or expect-type)" | tsd 0.33 bundles TS 5.9; the repo is on TS 6.0.3; strict lint needs `@ts-expect-error` descriptions of 10+ characters | Plain `@ts-expect-error -- reason` in `*.type-test.ts`, compiled by `typecheck`, with positive controls. |
| R12 | adapt | ContractId has `underlying` | The OSI root differs from the underlying (SPXW and SPXO under SPX; Alpaca `root_symbol`, F11) | Add a required `root` field: it is the OSI field, and `toOccSymbol()` needs it. (Settlement time also separates a PM weekly from an AM monthly; the root is not the only thing that does, §4.7.) |
| R13 | note | "ships the reference type and one test table" | The SPX fixture (P4) needs its own table (MK-2) | Two dated test tables, plus an injected third for H5. All prefixed `test-`. |
| R14 | note | The fact file cites "the OCC option symbology specification" | OCC's pages return 403 (Cloudflare) to curl and WebFetch (F11) | MK-27 cites Cboe's series file and specs, OCC's series data, IBKR's FIX manual and product page; MK-28 cites IBKR's and Alpaca's docs. Both `medium` until Q1 is answered. |
| R15 | note | Display vectors are a 3-tuple (§9.5); the plan says a "4-tuple of strings only" | The prompt adds `context`; values need structure (Money JSON, instants) | A 4-tuple of objects whose leaves are only strings or `null`, with no JSON numbers. The plan's "strings only" is read as "no numbers". |
| R16 | note | §9.5 lists Greeks and ET times | No Greek precision is defined anywhere; ET times are Step 1h's | Neither is in 0b2's vectors (§11). |
| R17 | note | "Python uses decimal.Decimal with one module-level context" | Operators on `decimal.Decimal` ignore a module context and use the thread-local one (F3) | A `Dec` wrapper with no operators; all arithmetic through `CONTEXT`/`_EXACT` inside `decimals.py`; the module ban elsewhere. |
| R18 | note | Library defaults round the same | decimal.js: precision 20, HALF_UP, no-arg `toFixed` rounds implicitly, `div` rounds to precision; Python prints `-0.00` and `1E-8` (F2, F3) | The domain bounds, `toDP` for rounding, the integer division algorithm, fixed notation, and -0 normalised (§4.2). |
| R19 | note | "now() returns a UTC instant" | No Instant type exists | Microsecond epoch integer with a fixed 6-digit canonical string (§4.1), plus a monotonic reader (plan). |
| R20 | note | Expiry is "calendar date, America/New_York" | No zone code exists; tz data is 2026e on host and Node, and absent from the venv (F9) | A `CalendarDate` that means the ET date; no conversion in 0b2. |
| R21 | note | The prompt's strike is "(Price)" with no scale | — | Scale 3, the OSI resolution (§4.7). |
| R22 | note | §4.10: maximum loss "in minor units with currency" | Money serialises as a scale-2 decimal string | Read as "exact to the minor unit", not an integer JSON field. A Phase 1 note, not a change. |
| R23 | note | §6.3.1 reason codes | It holds only Validator and Executor refusals; 0b's library codes are not there | Library codes live in the modules and the implementation note (§6). |
| R24 | note | The host's `python3` | 3.13.18 on the host; the project pins 3.12 (`.venv` 3.12.13) | Run all Python through the repository venv; F3 and F4 hold on both. |
| R25 | note | decimal.js "latest release" | Read from the npm registry; GitHub releases not read (rule) | npm is the install source; record that in the note. |
| R26 | adapt | Plan §5.2: "a decimal.js clone at precision 34, HALF_EVEN; an explicit Python Context" | Precision 34 in decimal.js rounds an inexact sum before the domain check can see it; Python's `quantize` refuses past 34 digits | A precision-128 clone, an `_EXACT` Python context, an identity `roundTo` path and integer-built `toFixed` (§4.2). No public result is rounded to 34 digits. |
| R27 | adapt | Every class is written with `private constructor(readonly …)` (this spec's first draft) | `tsconfig.json` sets `erasableSyntaxOnly`; parameter properties are refused by tsc and by Node's type stripping | Explicit fields and a `#brand` (§4.1). |
| R28 | adapt | Typed lint over `packages/**` and `services/**` | 0a2's config test plants files no tsconfig includes; the project service refuses them (FATAL) | Typed block limited to TS extensions; an `allowDefaultProject` override for planted paths; 0a2's test updated (§4.11). |

## 11. Display ambiguities and the readings chosen

Plan §3.4 says to apply §9.5 literally and record the reading. These are those records.
None is put to the owner, but each is easy to overrule at review because it changes only
vectors.

1. **"Signed values always carry + or −."** Which values are "signed values"? Read as P&L
   (`pnl`), price changes and position quantities. A balance or notional (`money`) is an
   amount and shows a sign only when negative. A price is never signed.
2. **Zero under "always + or −."** `±0.00` and `+0.00` were rejected. Zero is neither a
   gain nor a loss, so it is unsigned (`USD 0.00`, `0`).
3. **"Losses in tables also in parentheses."** "Also" is read as *both*: the minus sign
   stays inside the parentheses (`USD (−125.00)`). The currency code stays outside them,
   so the figures align in a column. Gains in tables carry `+` and no parentheses. Only
   `pnl` is a loss; `price_change` and `money` never take parentheses.
4. **Currency glyph.** The ISO code (`USD`), not `$`. That is unambiguous between dollars,
   and it follows inflect's "no default symbol" lesson (`tenant-money-formatter.test.ts`).
   The separator is a plain space; renderers set `white-space: nowrap`.
5. **Grouping and decimal mark.** `,` groups from 1,000 and `.` is the decimal point. §9.5
   is silent. An owner-local format can come later as a renderer setting.
6. **"Prices use the contract's tick and decimals."** Read as the tick table's **scale**,
   with HALF_EVEN where the value has more digits. A display never snaps a value to the
   tick: a mid of 1.27 on SPX shows `1.27`, because snapping would misstate it. The tick
   matters only through the scale. The injected scale-3 table proves the scale comes from
   the table (H5).
7. **Missing format.** `— <REASON>`: an em dash (U+2014, as in §9.5 and the prompt), a
   space, then the machine reason code. A friendly sentence is the renderer's, looked up
   by code.
8. **"A stale value shows its age and a stale style."** The style is the renderer's and
   untestable as a string. The age text is `· 12s old` with two floored units. Staleness
   needs both `now` and `stale_after` in the context, and the threshold is exclusive
   (equal is fresh). An `as_of` in the future beyond 1 s (§17's skew bound) is rendered as
   missing, `— AS_OF_AFTER_NOW`, rather than as a negative age.
9. **"Figures are tabular."** This is a font feature, not a string property. The vectors
   guarantee what tabular rendering needs: ASCII digits, fixed decimals and the same
   minus glyph everywhere.
10. **Greeks and times** are left to Phase 8 and Step 1h (R16).
11. **Minus glyph in machine output.** U+2212 is a display glyph only. Canonical JSON keeps
    ASCII `-` (the 0b grammar). No parser accepts U+2212.

## 12. Downstream notes, not 0b2 work

- **Phase 1 candidate id:**
  - ContractId's canonical form includes `broker_ids` and `tick_table`, so a contract's
    hash changes when a broker id is added or a dated table is replaced.
  - Phase 1 should hash a ContractId whose broker ids are fixed at candidate time.
  - Step 2d decides whether a table change mid-life re-issues ContractIds or resolves the
    reference by date. 0b2's reference is exact.
- **5b:** measure IBKR TWS `localSymbol` padding and `lastTradeDateOrContractMonth`, then
  extend MK-28 and `OCC_SYMBOL_SOURCE_FORMS` (F11). Compare the OSI date with both
  `lastTradeDateOrContractMonth` and `lastTradeDate`.
- **1b:** check that Alpaca's index-option symbols are compact (no example is documented,
  F11).
- **1g0 / 1h:** zone conversion and tz data. Pin `tzdata` in Python, or check
  `zoneinfo`'s version against Node's ICU 2026e (F9).
- **Quarantine scope:** `tests/guards/lib/quarantine.ts:4` does not cover `apps/worker`.
  The plan flags this for 1R.

## 13. Open questions for the owner

**Q1. MK-27's source.** The prompt asks the fact file to cite OCC's option symbology
specification. The plan says "if the OSI spec cannot be reached, ask rather than cite from
memory."

- OCC's site returned 403 (a Cloudflare challenge) to every request today. The archived
  copy could not be fetched.
- The draft MK-27 rests on four primaries that agree:
  - Cboe's All Series file (every one of 1,892,439 symbols is 21 characters);
  - Cboe's feed and FIX specifications;
  - OCC's own series data (6-character padded product symbols);
  - IBKR's FIX manual.
- What each broker sends is a separate draft, MK-28 (IBKR FIX padded; TWS padding
  undocumented; Alpaca compact, with no index-option example). tastytrade's docs agree
  with the layout as well.
- Nothing is from memory.
- Both drafts stand at `medium`: the repository's preamble rates a fact "inferred from
  primary sources or from the absence of a statement" medium, and the plan says to ask.

Options:

- **(a)** Accept the non-OCC primaries for the format. MK-27 then goes to `high`, with the
  Statement saying OCC's text was not read. MK-28 stays `medium` (its TWS and Alpaca parts
  are absences).
- **(b)** Supply OCC's text yourself (for example the symbology page or infomemo #26853)
  so that it can be cited before the parser merges; MK-27 then goes to `high` on it.
- **(c)** Keep MK-27 at `medium` until someone reads OCC's text. The parser does not
  depend on the rating, only on the layout.

The recommendation is (a): the layout is read from primary data that agree row for row.
The parser commit waits for the answer only in that its fact's Confidence line is set by
it.

No other question needs the owner. Every other choice here is technical and belongs to
the step, and each is recorded where it is made.
