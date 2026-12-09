# Draft `evals/money/vectors.json` (v2): how it was built and how each value was derived

Draft for Step 0b2, prepared 2026-12-09 (v2, after the checkers' review). Nothing in
`/home/user/granivan` or `/home/user/granivan-0a2` was changed. The file to propose is
`/tmp/claude-0/s/375971675767/scratchpad/prep/vectors/money.json`:
sha256 `3ae9100912d7d4f0cf811a20275bfc542825e97a4756a708bd62e7b46207815d`, 194,560 bytes,
**651 vectors, 236 of them refusals**. It is written as raw UTF-8 (`ensure_ascii=False`;
the file holds no `\u` escape), LF line endings, one final newline.

The v1 draft (400 vectors, sha256 `3f070b87…b0c2f5`) is kept at
`prep/history/v1/`. Section 6 lists what changed.

## 1. What is in it

| Section | Vectors | What it pins |
| --- | --- | --- |
| `decimal.parse` | 74 | Accepted inputs and their minimal form; every parse refusal in order; the 72-unit guard counted in UTF-16 units (R-D3); three `input_json` non-strings |
| `decimal.to_fixed` | 16 | Padding; `DECIMAL_SCALE_EXCEEDED` instead of rounding; `toFixed(34)` of `1`; `DECIMAL_SCALE_INVALID` |
| `decimal.exact` | 24 | `plus`, `minus`, `times`, `negated`: unsigned zero, the 34-digit edge, precision before range |
| `decimal.round` | 88 | The first draft's 8 × 7 rounding table (spec v1 §5.1; v2 §5.1 summarises it), HALF_EVEN ties at scales 2, 4 and 33, the identity rounds (R-D4), `DECIMAL_SCALE_INVALID` |
| `decimal.arith_round` | 23 | An exact operation (`exact` field) followed by one named rounding at scale 2 or 4 |
| `decimal.divide` | 94 | All seven modes over ±1/8, 3/8, 1.01/8, 1/−7 and −7/2; scales 0, 2, 4, 32, 34; division by zero; the domain after the divide (R-D2); eight double-rounding traps |
| `money.parse` | 25 | Strict shape, exact scale 2, ±(2^63 − 1) minor units, unknown currency |
| `money.ops` | 21 | `CURRENCY_MISMATCH` for plus, minus, compare and equals; compare −1/0/1; minus across zero; range; unsigned negated zero |
| `money.scaled_by` | 11 | `roundInt(minor × c, 10^k, mode)` once; negative ties; the 53-digit product that a Dec would refuse |
| `fx.parse` | 15 | Every `FX_RATE_INVALID` field and reason in the spec's order; the minimal-form rate |
| `fx.convert` | 9 | `convert` and `convertBack`, one rounding each; currency mismatches |
| `price.parse` | 10 | The stated scale kept (R-P1); the output carries `scale`; shape refusals; `PRICE_SCALE_INVALID` |
| `price.ops` | 3 | plus, minus and compare within one currency |
| `quantity.parse` | 22 | Scale-0 decimal strings; `QUANTITY_FRACTIONAL` vs `QUANTITY_INVALID`; ±(2^63 − 1) |
| `quantity.ops` | 9 | Unit mismatch, range, minus |
| `tick.tick_for` | 14 | Tier lookup by \|price\|; values at the 3.00 boundary in three spellings |
| `tick.on_tick` | 12 | On / off tick |
| `tick.assert_on_tick` | 3 | `PRICE_OFF_TICK` |
| `tick.round_to_tick` | 43 | Signed count-of-increments rounding (R-T1), including CEILING and FLOOR on negative prices; boundary crossings; the H5 pair |
| `tick.resolve` | 3 | `TICK_TABLE_UNKNOWN`: exact reference, no nearest date, no fallback |
| `tick.load` | 9 | `TICK_TABLE_INVALID`, one defect per table; `TICK_TABLE_CONFLICT` (one reference, two contents); an identical repeat accepted (`expected: true`) |
| `contract_id.fixtures` | 3 | The `xsp`, `spxMonthly`, `testMult10` canonical forms that `notional` names |
| `contract_id.parse` | 34 | `CONTRACT_ID_INVALID` per field, with `refused_field` and `refused_reason`, in the fixed refusal order (H3/H4); `root` |
| `notional` | 25 | XSP 1 @ 1.25 = USD 125.00 and the rest; `NOTIONAL_INEXACT` before `MONEY_OUT_OF_RANGE`; mismatches |
| `occ.parse` | 28 | `parseOccSymbolFrom(source, s)` over real symbols: 22 `cboe` and 2 `occ` (padded, the two FLEX symbols built from OCC's series rows) and 4 `alpaca` (compact); no `ibkr_fix` vector: it shares the padded path with `occ` and `cboe`, and MK-28's one IBKR example (`MSFT  200117C00140000`, FIX manual tag 6035) is not an index option; every `OCC_SYMBOL_INVALID` reason |
| `occ.format` | 6 | Padded and compact forms; refusals |
| `instant.parse` | 16 | `STRICT`, `REFUSE` and `TRUNCATE`; the leap second; range; offsets; a non-existent date is `RANGE` (R-I1) |
| `calendar_date.parse` | 11 | Format, range, day of month; `plus_days` across month, year and the range edges |

## 2. File conventions

They follow `evals/canonical/vectors.json` and spec §5.1 (read 2026-12-09; confidence
high). The file's own `about` member states them too.

- `format` is `granivan.money-vectors/1`. `tick_tables` names `evals/money/tick-tables.json`
  (spec §5.2); the tables used are exactly the three in §5.2.
- Every leaf is a string, a boolean, `null`, an object or an array. **No JSON numbers.**
  `scale` and `plus_days` are decimal strings.
- Every vector has a unique `name` and exactly one of `expected` or `refused` (a code
  string); `contract_id.fixtures` carry `canonical`.
- A refusal may also carry `refused_field` (the field the code is about) and
  `refused_reason` (the error's `.reason`). 42 vectors carry a field and 73 a reason.
- `input_json` is JSON **text** to decode before the call, for inputs that are not strings
  (three `decimal.parse` vectors). `money.parse` and `price.parse` take JSON texts in
  `input`, as in the canonical vectors, so "an amount given as a number" needs no JSON
  number in the file.
- Output spellings:
  - after a parse or exact arithmetic: the minimal form;
  - after a rounding or a divide: `toFixed(scale)`, every zero unsigned;
  - Money: `{"amount", "currency", "minor"}`, `minor` a decimal string;
  - Price: `{"currency", "price", "scale"}` from `price.parse` and `price.ops`;
    `round_to_tick` gives `{"currency", "price"}` at the table's scale;
  - `tick_for`: the increment at the table's scale (`"0.10"`);
  - `compare`: `"-1"`, `"0"` or `"1"`; `equals` and `on_tick`: a boolean;
  - `arith_round` also carries `exact`, the unrounded result, which is checked.
- `double_rounded` (eight `decimal.divide` vectors) is what a precision-34 HALF_EVEN divide
  followed by a rounding to the scale returns (mutation M10). Three end in another mode
  (HALF_UP, HALF_DOWN, UP). It always differs from `expected`, and tests read only
  `expected`.
- `reading` names an interpretation in §5 below; `note` is commentary.

## 3. How the values were derived, and how they were checked

Four programs, all run with `python3 -I` (Python 3.13.18), none importing or copying
granivan code, none using float.

1. **Reference** `prep/ref/money_ref.py`. Values are an integer coefficient and a scale.
   The decimal module is used only through explicit `Context` objects; the thread-local
   default is replaced by a poisoned context at import. Every rounding is computed twice
   (integer `divmod` on magnitudes, and a precision-1000 `quantize`) and must agree. Exact
   results are cross-checked under a context that traps `Inexact` and `Rounded`.
2. **Builder** `prep/ref/build_money_vectors.py OUT`. It holds the hand-chosen inputs and
   computes every `expected` / `refused` through the reference. Where the spec quotes a
   result, it asserts the spec's value too: **114 spec values checked, 0
   disagreements**. A rebuild on 2026-12-09 into `prep/v3work/money-rebuild.json` was
   byte-identical to `vectors/money.json`.
3. **Verifier** `prep/ref/verify_money_vectors.py`: re-derives **324** numeric expectations
   with `fractions.Fraction` only (no decimal module, no reference) and checks the shape
   rules. Output: `ok: 651 vectors, 324 numeric expectations re-derived with Fraction`.
4. **Independent checker** `prep/check-vectors/v3_check_money.py` (v3, 2026-12-09). It
   stands on the checkers' own `xref.py` and the spec's text, and reads nothing under
   `prep/ref/`. It re-derives **all 651** expectations, including every refusal code,
   `refused_field` and `refused_reason`, and every section the verifier does not cover
   (parse refusals, fx, contract ids, OCC, instants, dates). Result: **0 mismatches, 0
   malformed**. It was itself mutation-tested: 120 randomly chosen vectors had their
   expectation changed one at a time (120 caught), and every one of the 115
   `refused_field` / `refused_reason` values was changed one at a time (115 caught)
   (`prep/v3work/mut_check.py`).

Reproduce:

```sh
cd /tmp/claude-0/s/375971675767/scratchpad/prep
python3 -I ref/build_money_vectors.py v3work/money-rebuild.json   # "spec claims checked: 114 disagreements = 0"
cmp v3work/money-rebuild.json vectors/money.json
python3 -I ref/verify_money_vectors.py vectors/money.json          # "ok: 651 vectors, 324 numeric expectations …"
python3 -I check-vectors/v3_check_money.py vectors/money.json      # "checked 651 expectations; 0 mismatch, 0 malformed"
python3 -I check-vectors/mutate_divide.py vectors/money.json       # every divide mutant killed
sha256sum vectors/money.json
```

Section by section (spec section numbers refer to `prep/0b2-spec.md` v2):

- **`decimal.parse`** (§4.2): length > 72 UTF-16 units → `DECIMAL_OUT_OF_RANGE`; grammar →
  `DECIMAL_STRING_INVALID`; more than 34 significant digits →
  `DECIMAL_PRECISION_EXCEEDED`; more than 34 minimal fraction digits or \|v\| ≥ 10^34 →
  `DECIMAL_OUT_OF_RANGE`. Order vectors put two defects in one input on purpose.
- **`decimal.exact`**: the exact result, then precision, then range.
- **`decimal.round` / `arith_round`**: one rounding; the identity when the value already
  has at most `scale` fraction digits (R-D4). A scale outside 0..34 is
  `DECIMAL_SCALE_INVALID`, checked first.
- **`decimal.divide`**: one rounding of `a × 10^s ÷ b`, held as two integers; then the
  domain check on the rounded result (R-D2). The double-rounding traps are built so that
  the 34-digit rounding lands exactly on a tie: for a tie t = k/m, b = 10^33 + r with
  3b ≡ 1 (mod m) and a = (3b − 1)/m, so a/b = t − 1/(m·b).
- **`money`**: integer minor units; the scale read from the written string; \|minor\| ≤
  2^63 − 1. `scaledBy` is `roundInt(minor × c, 10^k, mode)`, never a Dec product.
- **`fx`**: refusal order as spec §4.3 states it (missing, extra, then each field's
  validity, then `from` ≠ `to` reported on `to`); the rate must be positive and written in
  minimal form. `convert` is one rounding of minor × rate; `convertBack` of minor ÷ rate.
- **`price`, `quantity`**: spec §4.4 and §4.5.
- **`tick`**: the §5.2 tables. Tier by \|price\| in `[from, below)`; n = p / increment,
  **signed**, rounded by the mode as `Dec.roundTo` rounds a signed value (R-T1); the
  result at the table's scale.
- **`contract_id`**: the fixed order of §4.7: not an object, then each missing key, then
  each extra key, then each field's validity in key order; `strike` must be scale 3,
  positive and in the multiplier's currency.
- **`notional`**: minor = price × multiplier.minor × count, which must be an integer
  (`NOTIONAL_INEXACT`, checked first), then the Money range.
- **`occ`**: §4.8 and `MK-28-draft.md`: the source decides the form; the parser is
  module-private and reached through `parseOccSymbolFrom`. Every accepted vector also
  round-trips through the formatter in its source's form.
- **`instant`, `calendar_date`**: §4.1.

## 4. Facts and spec values relied on

| Fact or spec value | Source | Read | Confidence |
| --- | --- | --- | --- |
| Dec domain, parse order, the 72-unit guard in UTF-16 units | `prep/0b2-spec.md` v2 §4.2 | 2026-12-09 | high (as specified) |
| Significant digits = decimal.js `sd()` (first to last non-zero digit) | spec §4.2 and F2 (decimal.js 10.6.0 source, read, not executed) | 2026-12-09 | medium |
| Python `quantize` refuses past 34 digits (the reason for R-D4) | `python3 -I -c …` at prec 34: three cases raise `InvalidOperation` (spec F3) | 2026-12-09 | high |
| 0b grammar, negative zero refused | `/home/user/granivan-0a2/packages/core/src/decimal-string.ts` and `evals/canonical/vectors.json` | 2026-12-09 | high |
| Money, FX, Price, Quantity rules | spec §4.3–§4.5 | 2026-12-09 | high |
| Tick tables test-xsp, test-spx, test-tick-0005 | spec §5.2; MK-1, MK-2, MK-7 in `/home/user/granivan-0a2/docs/facts/03-options-market-rules.md` | 2026-12-09 | high (test tables, not market claims) |
| Contract id shape, order and fixtures | spec §4.7 | 2026-12-09 | high (test values, not market claims) |
| OCC padded and compact forms, and which source uses which | spec §4.8, `prep/MK-28-draft.md`, `prep/occ-notes.md` | 2026-12-09 | medium (MK-28 is a draft fact; see its sources) |
| JS `.length` counts UTF-16 units, Python `len` code points | `node -e` (Node 26.14.0) → 74 for 37 × U+1F600; `python3 -I -c` → 37 | 2026-12-09 | high |
| PostgreSQL `bigint` range | spec F6, as cited there | 2026-12-09 | high as cited |

## 5. Readings (interpretations the spec now states, tagged on the vectors)

Each was an open point in v1 and is now written into spec v2. Each is tagged (`reading`)
on the vectors it affects, so it can be overruled by changing only those vectors.

| Reading | Rule | Vectors |
| --- | --- | --- |
| R-D1 | The domain is judged on the minimal form: trailing fraction zeros past 34 written digits are accepted and dropped | 4 |
| R-D2 | A divide's rounded result is checked against the domain, precision first; it is never rounded again to fit | 3 |
| R-D3 | The 72 guard counts UTF-16 units in both languages (Python: `sum(2 if ord(c) > 0xFFFF else 1 …)`) | 2 |
| R-D4 | `roundTo` is the identity when `fractionDigits() <= scale`, in both languages | 7 |
| R-M1 | A Money amount that fails the 0b grammar is `DECIMAL_STRING_INVALID`; `MONEY_INVALID` is for shape | 3 |
| R-M2 | The money bound is symmetric: −2^63 is refused | 1 |
| R-M3 | TS `equals` across currencies throws `CURRENCY_MISMATCH` | 1 |
| R-P1 | A price keeps its stated scale: `"1.250"` is scale 3 | 4 |
| R-Q1 | A quantity that fails the grammar is `DECIMAL_STRING_INVALID` | 4 |
| R-T1 | `roundToTick` rounds the signed count: CEILING of −2.99 at 0.05 is −2.95, UP is −3.00 | 16 |

Two more readings are written in the spec and checked by vectors without a tag: **R-F1**
(an FX refusal names its field and reason, as a ContractId refusal does; every
`fx.parse` refusal carries both) and **R-I1** (an instant on a non-existent date is
`INSTANT_INVALID` with reason `RANGE`).

## 6. What changed from v1

- 251 vectors added: the six v1 "not drafted" sections (`fx`, `contract_id.parse`, `occ`,
  `instant`, `calendar_date`, `price.ops`), `DECIMAL_SCALE_INVALID`, the R-D3 and R-D4
  vectors, `TICK_TABLE_CONFLICT`, negative-price CEILING/FLOOR, and enough divide vectors
  that every mode is exercised with both signs of quotient.
- R-T1 changed meaning: v1 rounded \|p\| and restored the sign; v2 rounds the signed count
  (spec §4.6), so CEILING and FLOOR are now pinned on negative prices.
- Price output carries `scale`; `price.parse` keeps the stated scale (R-P1).
- `refused_field` and `refused_reason` added for `CONTRACT_ID_INVALID`, `FX_RATE_INVALID`,
  `OCC_SYMBOL_INVALID`, `INSTANT_INVALID` and `CALENDAR_DATE_INVALID`.
- `double_rounded` traps: six → eight, three of them ending in a mode other than HALF_EVEN.
- Raw UTF-8 instead of `\u` escapes, so the astral-character vectors read as written.

## 7. Mutations these vectors catch (spec §7)

`prep/check-vectors/mutate_divide.py` (the checkers' tool) applies ten divide mutants and
counts the failing vectors (2026-12-09): CEILING as UP 5, FLOOR as DOWN 7, UP as CEILING
5, DOWN as FLOOR 6, HALF_UP as HALF_EVEN 4, HALF_DOWN as HALF_EVEN 2, HALF_EVEN as HALF_UP
7, HALF_UP ties toward +∞ 3, signed floor division 39, result sign from the dividend only
21. **None survives.** Per mode, the divide vectors cover [non-negative, negative]
quotients: HALF_EVEN [20, 12], FLOOR [4, 7], HALF_UP [5, 5], HALF_DOWN [5, 5], UP [5, 5],
DOWN [4, 6], CEILING [4, 5].

| Mutation | Vectors that fail |
| --- | --- |
| M2/M3: HALF_EVEN → HALF_UP | every HALF_EVEN tie in `round`, `arith_round`, `divide`; `round_to_tick … 3.05 HALF_EVEN` |
| M4: `notional` uses 100 | `notional testMult10 …` |
| M5: `notional` drops the multiplier | `notional xsp contract 1 at USD 1.25` |
| M7: `roundToTick` uses a constant 0.01 | `test-tick-0005` and every `test-spx` case |
| M10: precision-34 divide, then round | the eight vectors carrying `double_rounded` |
| Rounding \|p\| and restoring the sign in `roundToTick` | the R-T1 CEILING/FLOOR vectors on negative prices |
| Python `quantize` for `roundTo` | the three R-D4 identity vectors (Python raises) |
| `len()` for the length guard in Python | `parse 37 astral characters` (R-D3) |
| Negative zero not normalised | `round -0.005 to 2 HALF_EVEN`, the `-0.00005` `arith_round`, `divide -0.001 by 3`, `money negated zero`, `round_to_tick … -0.005` |
| Library default context (decimal.js precision 20, Python 28) | the 34-digit `exact`, `round` and `divide` vectors |

## 8. Still open

- **Hand-written vs built.** Spec §5.1 calls this file hand-written. Inputs are
  hand-chosen; outputs were computed and checked by the programs above. The suggestion
  stands: commit only the JSON and record the derivation in the implementation note.
- decimal.js behaviour (F2) was read in source and not executed; the TS implementation is
  what will first run these vectors through decimal.js.
