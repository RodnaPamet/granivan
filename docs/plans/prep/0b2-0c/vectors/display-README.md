# Draft: `evals/display/vectors.json` (Step 0b2, P8)

Prepared 2026-12-09 as read-only prep for the Step 0b2 implementer. Nothing in
`/home/user/granivan` or `/home/user/granivan-0a2` was changed. This is a proposal for
the step's pull request. The step's own read-as-built check still runs first.

**v2 (2026-12-09, after the checkers' review).** Six vectors (D103–D108) and five
refusals (X33–X37) were added. `ReasonCode` no longer admits digits
(`^[A-Z][A-Z_]{0,63}$`, spec §4.10 v2), which settles A27, and X37 pins it. X31's
`as_of` is now one second before `now`. Every hash below was recomputed after the
rebuild.

## 1. Files

| File | Role | sha256 |
| --- | --- | --- |
| `/tmp/claude-0/s/375971675767/scratchpad/prep/vectors/display.json` | The draft vector file: 108 accepted vectors, 37 refusals | `ea3dd430019087fdb6a03f06d4b657e6b4863e75948d0a7df95e054fd8e4bc41` |
| `/tmp/claude-0/s/375971675767/scratchpad/prep/ref/display_ref.py` | The independent reference formatter. It quotes each §9.5 row it implements | `2967100fdcb690256975d1606dfbd736bbfbffedbd95179f8c9a1f5de937483a` |
| `/tmp/claude-0/s/375971675767/scratchpad/prep/ref/build_display_vectors.py` | Holds the inputs, runs the reference and the self-tests, compares with the spec's table, and writes the file | `46b05f954be1711aa95f270e23e6b405601f1e7e00df15f25d6d71cdac73d471` |
| `/tmp/claude-0/s/375971675767/scratchpad/prep/ref/mutate_display.py` | Runs 22 mutations of the reference against the file | `5f443f8f6405c2a7aa995d65164b66538dda955b99153e22b60fcb591d4278e7` |
| `/tmp/claude-0/s/375971675767/scratchpad/prep/ref/build-output.txt`, `mutate-output.txt` | The recorded output of the last runs | — |

(`ref/money_ref.py` in the same directory is another prep task's file, not part of this.)

Regenerate and check:

```sh
python3 -I /tmp/claude-0/s/375971675767/scratchpad/prep/ref/build_display_vectors.py --table
python3 -I /tmp/claude-0/s/375971675767/scratchpad/prep/ref/mutate_display.py
```

## 2. How the expected strings were derived

- **Independent of granivan code.** `display_ref.py` was written from the text of
  `02-architecture.md` §9.5 and the readings in the 0b2 design spec
  (`prep/0b2-spec.md` §4.10, §5.4, §11). It imports, copies and reads no module of
  `packages/core` or `py/core`. The only repository file it reads is
  `evals/canonical/vectors.json`, as **data**: its `decimal_string` accepted and refused
  lists are the self-test of the reference's own decimal-string grammar (10 accepted,
  25 refused, all agree).
- **Exact arithmetic.** Python's `decimal` module with an explicit
  `decimal.Context(prec=200, rounding=ROUND_HALF_EVEN, traps=[InvalidOperation,
  DivisionByZero, Overflow])`. The default context is never used, and the rounding mode
  is always passed by name. No float appears anywhere in the reference.
- **A second oracle.** Every display rounding is also done with integers alone
  (`_round_half_even_int`), and the two must agree, or the build stops. They agree on
  80,000 random cases (seed 20261209, ties forced often) and on every vector.
- **The spec's table was compared, not copied.** The builder holds the spec's 50
  expected strings (D01–D50) only to compare them with the reference's output. All
  **50 agree**. The 58 added vectors (D51–D108) and 27 added refusals (X11–X37) have no
  spec value. Their expected strings are the reference's alone.
- **Checks on the output.**
  - Every leaf is a string or `null`. The file reads back with JSON numbers trapped.
  - No vector with `state: missing` expects a digit (H10).
  - Every expected string uses ASCII digits only, with the fixed decimals of its kind
    (§9.5 "tabular figures", see A21).
- **Run with** `python3 -I` (CPython 3.13.18) on 2026-12-09.

## 3. Shape

```json
{"format": "granivan.display-vectors/1",
 "about": "…",
 "tick_tables": "evals/money/tick-tables.json",
 "vectors": [
  {"id": "D11",
   "name": "pnl, loss on a table: sign kept, inside parentheses, code outside",
   "value": {"state": "present", "value": {"amount": "-125.00", "currency": "USD"}, "as_of": null},
   "instrument": null,
   "kind": "pnl",
   "context": {"surface": "table", "now": null, "stale_after_s": null},
   "expected": "USD (−125.00)"}],
 "refused": [
  {"id": "X01", "name": "missing with no reason", "value": {"state": "missing"},
   "instrument": null, "kind": "money",
   "context": {"surface": "text", "now": null, "stale_after_s": null},
   "code": "DISPLAY_INPUT_INVALID"}]}
```

- **The tuple** is `(value, instrument, kind, context) → expected`. That is the prompt's
  4-tuple plus the expected string (A22).
- **`value`** is one of:
  - `{"state": "present", "value": …, "as_of": <instant or null>}`;
  - `{"state": "missing", "reason": <code>}`.

  The inner value depends on the kind:
  - money and pnl: Money JSON `{"amount", "currency"}`;
  - price and price_change: Price JSON `{"currency", "price"}`;
  - quantity: a scale-0 decimal string.
- **`instrument`** is `{"currency", "tick_table": {"effective_from", "name"}}` for the
  price kinds, and `null` for the others.
- **`context`** is `{"surface": "table" | "text", "now", "stale_after_s"}`. `now` and
  `stale_after_s` are both set or both `null`.
- **Ids.**
  - `D01`–`D50` are the spec's §5.4 rows, numbered as there.
  - `D51`–`D108` are additions.
  - `X01`–`X10` are the spec's refusals, in its order, less one (A23).
  - `X11`–`X37` are added refusals.
- **`name`** is a sentence for a reader, following the `name` field of
  `evals/canonical/vectors.json`. The runner ignores it. The spec's sketch has only `id`.
- **Refusals** carry only `"code": "DISPLAY_INPUT_INVALID"`. The reference's internal
  reason for each is in the table in §9. Pinning `.reason` strings in the file was not
  done: the spec gives the error a `.reason` but names no reason values.
- **Encoding** matches `evals/canonical/vectors.json`:
  - 2-space indentation and raw UTF-8 (U+2212, U+2014 and U+00B7 appear as themselves);
  - no `\u` escapes and no CR;
  - one trailing newline.
- **Stale group.** `now = 2026-12-09T15:00:00.000000Z` is a fixed input. Every `as_of` is
  a full canonical instant (27 characters, six fraction digits). The formatter never
  reads a clock, so no vector goes stale as the calendar passes.
- **Tick tables** are the three test tables of spec §5.2:
  - `test-xsp` 2026-11-16, scale 2;
  - `test-spx` 2026-11-16, scale 2;
  - `test-tick-0005` 2026-12-09, scale 3.

  The file points to `evals/money/tick-tables.json`, which 0b2 creates. The reference
  carries the three `(name, effective_from) → scale` entries itself.

## 4. Coverage against the requested list

| Requested | Vectors | Note |
| --- | --- | --- |
| Prices | D16–D27, D60–D73, D106; the stale group is mostly prices (D41–D47, D49, D50, D88–D96, D100, D102, D107, D108); X36 (unknown instrument currency) | Three tick tables. The scale comes from the table (H5: D26, D27, D67, D68, D70, D81). |
| Money with currency | D01–D08, D51, D54–D57, D97, D103 (money); D09–D15, D48, D52, D53, D58, D59, D101 (pnl) | USD and EUR. The ISO code, never a symbol. |
| Quantities | D33–D36, D82–D85, D98, D104 | Signed integers, from 0 up to ±(2^63 − 1). |
| Percentages | **none** | §9.5 has no percentage rule, and the spec has no percentage kind. A vector would invent a format, as a Greek one would (A28). |
| Signs and negative values | D03, D04, D10, D11, D14, D15, D29, D31, D32, D34, D51, D53, D55, D74–D80, D83, D84, D99, D101; X03, X14, X19, X20 | U+2212 for minus, `+` for plus, zero unsigned. The sign is taken after rounding. |
| Thousands separators | D05, D06, D08 (first separator), D07 (just below), D15, D22, D36, D56, D57, D60, D62, D71–D73, D78, D79, D82–D85, D96, D101; X21 (refused as input) | `,` from 1,000, on the integer part only. |
| Tabular figures | every vector, checked in the builder; no field in the file | A font feature. A string can only guarantee ASCII digits and fixed decimals (A21). |
| Zero | D02, D13, D21, D30, D31, D35, D58, D63, D67, D69, D70, D76, D80, D99 | Always unsigned, including a negative value that rounds to zero. |
| Very large values | D06, D51–D53 (±(2^63 − 1) minor units), D71 (10^23), D72 (34 nines), D73 (34 significant digits), D82, D83 (±(2^63 − 1) contracts); X15, X16, X28 (one past each bound) | Fixed notation, never an exponent. |
| Very small values | D14, D54, D55, D59 (one cent); D69, D80 (10^−34); D70 (10^−8) | Fixed notation, never `1E-8`. |
| Rounding at display | D18–D20, D23, D27, D31, D60–D68, D73–D79 | HALF_EVEN by name: ties up, ties down, negative ties, rounding to zero, a carry into a new digit and a new group, and two values where float formatting differs (D23, D64, D65). |
| Missing | D37–D40, D86, D87, D105; X01, X02, X12, X13, X31, X37 | `— <REASON>`. |
| Stale | D41–D50, D87–D100, D102, D107, D108; X05, X10, X11, X27, X29, X33–X35 | See A13–A20. |

## 5. The §9.5 rules, quoted, and what the reference does with each

The source is `docs/roadmap/02-architecture.md` lines 1158–1174 in `/home/user/granivan-0a2`:

- read 2026-12-09;
- file sha256 `509be620c9c1cb97bf1f241a6cdd6779e6ecf2f9887bb8382bf353471c4f7a65`;
- last commit touching the file `c23bde8717a420da5578d921a31f452b3c649eb3`.

The code points were checked with `unicodedata`:

- `—` is U+2014 EM DASH;
- `−` is U+2212 MINUS SIGN.

| # | §9.5, verbatim | In the reference | Vectors |
| --- | --- | --- | --- |
| R1 | "Missing \| renders `—` with a reason. Never 0" | `_missing()`: `— ` plus the reason code; refused without one | D37–D40, D86, D87; X01, X02, X12, X13 |
| R2 | "Stale \| shows its age and a stale style" | `format_vector()` staleness block and `_age_text()`. The style is the renderer's | D41–D50, D87–D100, D102 |
| R3 | "Signed values \| always carry `+` or `−`; losses in tables also in parentheses" | `_fmt_pnl()`, `_fmt_price_change()`, `_fmt_quantity()`, `_signed()`. `_fmt_money()` shows minus only (A1) | D03–D04, D09–D15, D28–D36, D51–D59, D74–D85, D101 |
| R4 | "Prices \| the contract's tick and decimals" | `_fmt_price()`, `_fmt_price_change()`, `round_display()`: the table's scale, HALF_EVEN, no snapping | D16–D32, D60–D81 |
| R5 | "Greeks \| fixed per-Greek precision" | **not implemented**: no precision is stated anywhere (A24) | — |
| R6 | "Figures \| tabular figures everywhere; no animated digits on live values" | `check_figures()`, asserted over every vector: ASCII digits and fixed decimals. The font feature and animation are the renderer's (A21) | all |
| R7 | "Colour \| never colour alone; one colour reserved for HALT; a colour-blind theme" | renderer. It is the reason the sign, the parentheses and the age are text, not colour (A26) | — |
| R8 | "Times \| market times in ET with the zone printed, the owner's local time beside them (§17)" | **not implemented**: Step 1h (A25) | — |
| R9 | "Size \| the desk targets 1280×800 and up; below 1024 px it is read-only; the cockpit, approvals and HALT also render at 390 px" | renderer | — |
| R10 | "Display vectors, one language-neutral JSON file of (value, instrument, kind) → expected string, are run by the TypeScript, Python and Swift tests (Step 0b2). Swift maps money to `Decimal`, never to a string or a float." | `format_vector()` takes one vector. The file has no JSON number for Swift to read as a float (A23) | all |

## 6. Ambiguities in §9.5 and the readings chosen

The plan says (§3.4): "0b2 display glyphs: the implementer applies §9.5 literally and
records the reading." The task asked for these readings to follow the spec where it has
one.

- "spec §11.n" marks a reading taken from the design spec.
- **"mine"** marks a reading the spec does not state. Those are the ones to check at
  review. Each changes only vectors, so each is cheap to overrule.

| Id | §9.5 text | The ambiguity | Reading chosen | Rejected alternative | Pinned by | Source |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | "Signed values" | Which values are signed? §9.5 names no kinds at all. | The five kinds of spec §4.10: `money`, `pnl`, `price`, `price_change`, `quantity`. `pnl`, `price_change` and `quantity` are signed values. `money` (a balance, notional or premium) shows a sign only when negative. `price` is never signed. | Every number signed: `USD +125.00` reads as a gain. Quantity unsigned: a short position's sign is the fact being shown. | D01, D02, D09, D33, D54, D97, D103, D104; mutation "money always signed" (11 fail) | spec §11.1 |
| A2 | "always carry `+` or `−`" | Does zero carry a sign? | No. Zero is neither a gain nor a loss: `USD 0.00`, `0.00`, `0`. | `+0.00`, `±0.00` | D02, D13, D30, D31, D35, D58, D76, D80, D99 | spec §11.2 |
| A3 | "in tables" | What surfaces exist, and what is a table? | Two surfaces, `table` and `text`, named in the context. The renderer says which one it draws. Any other surface is refused. | A surface inferred from the kind | D04, D11–D15 and others; X22 | spec §4.10 |
| A4 | "losses in tables also in parentheses" | Is "also" both the sign and the parentheses? Where does the currency code go? Which kinds have "losses"? | Both: `USD (−125.00)`. The minus stays inside the parentheses, and the code stays outside them so the figures align in a column. Only a negative `pnl` is a loss. Negative money, a price change and a short quantity never take parentheses on any surface. | Accounting style, parentheses instead of the sign: contradicts "also". `(USD −125.00)`. Negative money in parentheses. | D04, D10, D11, D14, D15, D32, D48, D53, D55, D84, D101, D103; mutations "parentheses replace the sign" (5), "on every surface" (2), "money in a table" (2) | spec §11.3 |
| A5 | (silent) | Grouping and decimal mark. | `,` every three digits of the integer part, from 1,000. `.` is the decimal point. This applies to every kind, quantities included. No grouping in the fraction. | Locale formatting (the owner's locale, or `Intl` defaults) | D05–D08, D22, D36, D56, D57, D60, D62, D71–D73, D78, D79, D82–D85, D101 | spec §11.5 |
| A6 | "`+` or `−`" | Which minus glyph? §9.5 writes U+2212. | U+2212 in display output. U+002B for plus. ASCII `-` everywhere in machine input: a value written with U+2212 is refused. | ASCII hyphen-minus in display | every negative vector; X20; mutation "ASCII hyphen-minus" (21) | spec §11.11 |
| A7 | (silent) | How money shows its currency. | The ISO code, one U+0020 space, then the signed number: `USD −90.00`. No `$`. The sign follows the code. | `$125.00`, `−USD 90.00`, `125.00 USD` | D01–D15 and others; mutation "currency symbol" (22) | spec §11.4 |
| A8 | "the contract's … decimals" | How a price with more digits than the scale gets there. | Round HALF_EVEN, named (`DISPLAY_PRICE_ROUNDING`), from the exact value, once. Pad with zeros when it has fewer digits. | HALF_UP (common display habit); truncation; float `toFixed` | D17–D20, D23, D27, D60–D68, D73–D79; mutations HALF_UP (8), HALF_DOWN (11), DOWN (12), UP (14) | spec §4.10 |
| A9 | "the contract's tick and decimals" | Snap to the tick, or use only its decimals? Per tier or per table? | The tick table's **scale**, one per table. The display never snaps: a mid of 1.27 on SPX shows `1.27`. The tick matters only through the scale. | Rounding to the tick misstates a mid. The increment's own decimals per tier (SPX 0.05 and 0.10 both have 2, but a future table might not). | D25, D66 (not snapped), D26, D27, D67, D68, D70, D81 (scale 3 from the table, H5); mutations "snapped" (5), "own scale" (35), "hard-coded 2" (6) | spec §11.6 |
| A10 | (silent) | Does a price show its currency? | No currency code on `price` or `price_change`. | `USD 1.25` | D16–D32 | spec §4.10 |
| A11 | (spec: "Negative is refused") | Refused before or after rounding? | Before: a negative price is refused even if it would round to `0.00`. A price kind has no sign to lose. | Round first and refuse only a non-zero negative | X03, X14; mutation "negative price accepted" (2) | **mine** |
| A12 | "always carry `+` or `−`" for price changes | The sign of the value, or of what is shown? | The sign of the **rounded** value. A change that rounds to zero is `0.00`, unsigned. | `−0.00` | D31, D76, D77, D99; mutation "signed from the unrounded value" (3) | spec §4.10 |
| A13 | "shows its age" | Where the age goes, and in what words. | A suffix: `<formatted> · <age> old` (U+00B7 with a space on each side). | A prefix, brackets, a separate field | D43–D48, D91–D100 | spec §4.10 |
| A14 | "renders `—` with a reason" | A code or a sentence? A currency, a sign, parentheses? What if there is no reason? | `— ` plus the machine reason code (`^[A-Z][A-Z_]{0,63}$`, no digits: A27). Nothing else: no currency, no parentheses, no figure. No reason, an empty one or a malformed one is refused. A friendly sentence is the renderer's, looked up by the code. | `USD —`; `— no quote`; `—` alone | D37–D40, D86, D87, D105 (64 characters); X01, X02, X12, X13 (65 characters), X37; mutation "dash without the reason" (12) | spec §11.7 |
| A15 | "shows its age" | An `as_of` after `now`. | More than 1 s ahead (§17's skew bound) renders `— AS_OF_AFTER_NOW`. Up to and **including** exactly 1 s ahead reads as age 0. The inclusive boundary comes from the spec's "more than 1 s". | A negative age; refusing the input | D49, D50, D89 (exactly 1 s: fresh), D90 (1 s + 1 µs); mutation "no skew allowance" (2) | spec §11.8; boundary **mine** |
| A16 | "shows its age" | Units, rounding and the threshold. | Floored. The two largest units, the second zero-padded: `4m 05s`, `3h 12m`, `2d 04h`. Seconds alone under a minute (`12s`). Days are the largest unit (no weeks). Stale only when age > stale_after: equal is fresh. | Rounded ages; `>=` | D42, D43, D45–D47, D91–D95, D100, D102, D107, D108; mutations "rounded" (4), "equal is stale" (3) | spec §4.10, §11.8. The unit boundaries at exactly 60 s, 3600 s and 86400 s (D91–D95) follow from the spec's examples: **mine** |
| A17 | (silent) | Is a day count of 1,000 or more grouped? | Yes, as every integer part: `1,000d 00h`. | `1000d 00h` | D96 | **mine** |
| A18 | "Stale" | Half a staleness context. | Refused both ways. The spec refuses `now` without `stale_after_s`; the reverse, `stale_after_s` without `now`, is refused by symmetry. | Ignore the half given | X10, X11; mutation "half ignored" (2) | spec §5.4; X11 **mine** |
| A19 | "Missing" with "Stale" | A missing value in a staleness context. | `— <REASON>` with no age, and no `as_of` needed. Only a present value must carry `as_of`. | An age on a missing value | D87 | **mine**, from spec §4.10 "a present value must carry `as_of`" |
| A20 | "Stale" | `as_of` with no staleness context. | Ignored for the output, but still validated as a canonical instant. | Refuse it; or show an age anyway | D88; X27 | **mine**, from spec §4.10 "Evaluated when the context has both" |
| A21 | "tabular figures everywhere" | A font feature; a string cannot show it. | The vectors guarantee what tabular rendering needs: ASCII digits only and fixed decimals per kind (2 for money and pnl, the table's scale for the price kinds, none for quantity), with the same minus glyph everywhere. The builder asserts this over every vector. No field in the file. Suggest each language's runner asserts it too. | U+2007 FIGURE SPACE padding to fixed widths (a layout choice, not §9.5's) | all | spec §11.9 |
| A22 | "(value, instrument, kind) → expected string" | §9.5 has a 3-tuple. The prompt has "(value, instrument, kind, context) -> expected string". This task's text says "(value, kind, context, expected)", with no instrument. | The prompt's: four inputs and the expected string. The instrument is needed for the price kinds, because the tick table gives the scale (H5). It is `null` for the other kinds. | Dropping the instrument: the scale would then have to be in the value or the kind | all | spec §5.4, R15 |
| A23 | "language-neutral JSON file"; plan: "a 4-tuple of strings only" | Structured values cannot be strings only. The spec also lists the refusal "an amount given as a JSON number", which needs a number in the file. That breaks the plan's rule and spec §5.1's ("No JSON numbers: a number would be a float in the Swift reader"). | Leaves are strings or `null`, with no numbers and no booleans (spec R15). **The JSON-number refusal is left out of the file.** It belongs in each language's unit test of the vector runner, which can build the number in code. | Keep it, with a "no numbers except in `refused`" exemption in the file-wide check | (absent by design) | spec R15; leaving it out is **mine** |
| A24 | "Greeks \| fixed per-Greek precision" | No precision is stated anywhere. | No Greek kind and no Greek vectors. Phase 8 states the precisions. | Inventing precisions | — | spec R16, §11.10 |
| A25 | "Times \| market times in ET …" | Is the stale age a "time"? | No. Market times are Step 1h's ("beside the 0b2 display vectors"). The age is a duration, so "ET with the zone printed" does not apply to it. | — | — | spec R16; the age point is **mine** |
| A26 | "Colour", "Size", "no animated digits", "a stale style" | Not string properties. | The renderer's. "Never colour alone" is why a loss shows a sign (and parentheses in tables) and a stale value shows its age as text. | — | — | spec §4.10 |
| A27 | "Never 0" | Only the figure `0`, or any digit? | No digit at all in a missing value's output (H10's test). Settled in spec v2: `ReasonCode` is `^[A-Z][A-Z_]{0,63}$`, so no reason code carries a digit and H10's "no digit" assertion holds for every valid input. `E2BIG` is refused. | Allow digits and narrow H10's test to "no figure" | D37–D40, D86, D87, D105; X37 | spec §4.10 v2 (the v1 pattern allowed digits) |
| A28 | (silent) | Percentages. | Not a kind and no vectors. §9.5 has no rule for them, and a vector would invent a format. | A `percent` kind | — | **mine** |
| A29 | "Stale" | The form of `stale_after_s`. | Whole non-negative seconds as a canonical scale-0 decimal string. A fraction, a negative value and a leading zero are refused. `0` is accepted: age 0 is fresh, age 1 s is stale. | Fractional thresholds | D107, D108; X29, X33, X34 | spec §5.4 ("whole seconds"); the refusals and `0` are **mine** |
| A30 | (silent) | Extra or missing keys in a vector's value. | Strict keys, as for Money and Price (spec §4.3, §4.4). A missing value carries exactly `state` and `reason`. A present one carries exactly `state`, `value` and `as_of` (which may be `null`). | Lenient readers | X31, X32 | **mine** |
| A31 | (silent) | Very large and very small values. | Fixed notation always, never an exponent (spec §4.2 "Output is fixed notation only", applied to the display). | `1E-8` (Python `str`), `1e+23` (JS `String`) | D69–D73, D80 | spec §4.2 |

## 7. Cross-check with the spec's §5.4

- **D01–D50: all 50 of the reference's strings equal the spec's.** The spec's
  numbering is kept. The spec gives no surface for D01–D03, D05–D10 and D16–D31, so
  those use `text`. The spec gives the stale ages as shorthand ("now−3h12m30s"); here
  they are full instants computed with integer microseconds.
- **Refusals: 10 of the spec's 11 are X01–X10, in its order.** The eleventh, "an amount
  given as a JSON number", is left out of the file (A23).
- **The spec's mutations M8 and M9** are both detected:
  - M8 (display HALF_EVEN → HALF_UP) fails D19, as the spec says, and seven more vectors;
  - M9 (`0.00` for missing) fails D37–D40.

## 8. Mutation check

`mutate_display.py` patches a fresh copy of the reference for each mistake below and
counts the vectors it gets wrong. **Every one of the 22 mutations fails at least two
vectors.** None survives. The output was re-run and recorded after the v2 rebuild on
2026-12-09 in `ref/mutate-output.txt`.

| Mutation | Vectors that fail |
| --- | --- |
| display rounding HALF_UP instead of HALF_EVEN | 8: D19, D27, D62, D63, D66, D67, D74, D76 |
| display rounding HALF_DOWN | 11: D18, D23, D60, D61, D64, D65, D68, D73 (+3 more) |
| display rounding truncates (DOWN) | 12: D18, D20, D23, D60, D61, D64, D65, D68 (+4 more) |
| display rounding UP (away from zero) | 14: D19, D27, D31, D62, D63, D66, D67, D69 (+6 more) |
| ASCII hyphen-minus instead of U+2212 | 21: D03, D04, D10, D11, D14, D15, D29, D32 (+13 more) |
| zero carries + | 8: D13, D30, D31, D35, D58, D76, D80, D99 |
| negative money in a table takes parentheses | 2: D04, D55 |
| P&L parentheses on every surface | 2: D10, D101 |
| P&L parentheses replace the sign | 5: D11, D14, D15, D48, D53 |
| price snapped to the tick | 5: D25, D66, D68, D72, D73 |
| an age equal to stale_after is stale | 3: D42, D102, D107 |
| age rounded to the nearest second, not floored | 4: D43, D91, D92, D94 |
| no 1 s skew allowance | 2: D49, D89 |
| missing shows the dash without the reason | 12: D37, D38, D39, D40, D86, D87, D105, X01 (+4 more) |
| no thousands separators | 24: D05, D06, D08, D15, D22, D36, D51, D52 (+16 more) |
| price change signed from the unrounded value | 3: D31, D76, D99 |
| price shown at its own scale, not the table's | 35: D17, D18, D19, D20, D21, D22, D23, D24 (+27 more) |
| price scale hard-coded to 2 (H5) | 6: D26, D27, D67, D68, D70, D81 |
| currency symbol $ instead of the ISO code | 23: D01, D02, D03, D04, D06, D07, D08, D09 (+15 more) |
| money always signed | 11: D01, D02, D05, D06, D07, D08, D54, D56 (+3 more) |
| negative price accepted | 2: X03, X14 |
| half a staleness context ignored, not refused | 2: X10, X11 |

D101 and D102 were added after a first run, in which the "every surface" and "equal is
stale" mutations were each caught by one vector only.

## 9. The vectors

`now` = `2026-12-09T15:00:00.000000Z`. "as_of now−Nµs" is shorthand here; the file holds
the full instant.

| id | kind | surface | input | expected |
| --- | --- | --- | --- | --- |
| D01 | money | text | `USD 125.00` | `USD 125.00` |
| D02 | money | text | `USD 0.00` | `USD 0.00` |
| D03 | money | text | `USD -90.00` | `USD −90.00` |
| D04 | money | table | `USD -90.00` | `USD −90.00` |
| D05 | money | text | `EUR 1234567.89` | `EUR 1,234,567.89` |
| D06 | money | text | `USD 92233720368547758.07` | `USD 92,233,720,368,547,758.07` |
| D07 | money | text | `USD 999.99` | `USD 999.99` |
| D08 | money | text | `USD 1000.00` | `USD 1,000.00` |
| D09 | pnl | text | `USD 125.00` | `USD +125.00` |
| D10 | pnl | text | `USD -125.00` | `USD −125.00` |
| D11 | pnl | table | `USD -125.00` | `USD (−125.00)` |
| D12 | pnl | table | `USD 125.00` | `USD +125.00` |
| D13 | pnl | table | `USD 0.00` | `USD 0.00` |
| D14 | pnl | table | `USD -0.01` | `USD (−0.01)` |
| D15 | pnl | table | `EUR -1234.50` | `EUR (−1,234.50)` |
| D16 | price | text | `USD 1.25; test-xsp` | `1.25` |
| D17 | price | text | `USD 1.2; test-xsp` | `1.20` |
| D18 | price | text | `USD 1.255; test-xsp` | `1.26` |
| D19 | price | text | `USD 1.265; test-xsp` | `1.26` |
| D20 | price | text | `USD 1.2651; test-xsp` | `1.27` |
| D21 | price | text | `USD 0; test-xsp` | `0.00` |
| D22 | price | text | `USD 1234.5; test-xsp` | `1,234.50` |
| D23 | price | text | `USD 2.675; test-xsp` | `2.68` |
| D24 | price | text | `USD 3.1; test-spx` | `3.10` |
| D25 | price | text | `USD 1.27; test-spx` | `1.27` |
| D26 | price | text | `USD 1.25; test-tick-0005` | `1.250` |
| D27 | price | text | `USD 1.2505; test-tick-0005` | `1.250` |
| D28 | price_change | text | `USD 0.05; test-xsp` | `+0.05` |
| D29 | price_change | text | `USD -0.1; test-xsp` | `−0.10` |
| D30 | price_change | text | `USD 0; test-xsp` | `0.00` |
| D31 | price_change | text | `USD -0.004; test-xsp` | `0.00` |
| D32 | price_change | table | `USD -0.10; test-xsp` | `−0.10` |
| D33 | quantity | text | `2` | `+2` |
| D34 | quantity | text | `-1` | `−1` |
| D35 | quantity | text | `0` | `0` |
| D36 | quantity | text | `1000` | `+1,000` |
| D37 | money | text | `missing NO_QUOTE` | `— NO_QUOTE` |
| D38 | price | text | `missing MARKET_CLOSED` | `— MARKET_CLOSED` |
| D39 | pnl | table | `missing NO_MARK` | `— NO_MARK` |
| D40 | quantity | text | `missing NOT_RECONCILED` | `— NOT_RECONCILED` |
| D41 | price | text | `USD 1.25; test-xsp; as_of now-3000000µs; stale_after 5s` | `1.25` |
| D42 | price | text | `USD 1.25; test-xsp; as_of now-5000000µs; stale_after 5s` | `1.25` |
| D43 | price | text | `USD 1.25; test-xsp; as_of now-5999999µs; stale_after 5s` | `1.25 · 5s old` |
| D44 | price | text | `USD 1.25; test-xsp; as_of now-12000000µs; stale_after 5s` | `1.25 · 12s old` |
| D45 | price | text | `USD 1.25; test-xsp; as_of now-245000000µs; stale_after 5s` | `1.25 · 4m 05s old` |
| D46 | price | text | `USD 1.25; test-xsp; as_of now-11550000000µs; stale_after 5s` | `1.25 · 3h 12m old` |
| D47 | price | text | `USD 1.25; test-xsp; as_of now-187200000000µs; stale_after 5s` | `1.25 · 2d 04h old` |
| D48 | pnl | table | `USD -125.00; as_of now-60000000µs; stale_after 5s` | `USD (−125.00) · 1m 00s old` |
| D49 | price | text | `USD 1.25; test-xsp; as_of now+500000µs; stale_after 5s` | `1.25` |
| D50 | price | text | `USD 1.25; test-xsp; as_of now+2000000µs; stale_after 5s` | `— AS_OF_AFTER_NOW` |
| D51 | money | text | `USD -92233720368547758.07` | `USD −92,233,720,368,547,758.07` |
| D52 | pnl | table | `USD 92233720368547758.07` | `USD +92,233,720,368,547,758.07` |
| D53 | pnl | table | `USD -92233720368547758.07` | `USD (−92,233,720,368,547,758.07)` |
| D54 | money | text | `USD 0.01` | `USD 0.01` |
| D55 | money | table | `USD -0.01` | `USD −0.01` |
| D56 | money | text | `USD 100000.00` | `USD 100,000.00` |
| D57 | money | text | `EUR 999999.99` | `EUR 999,999.99` |
| D58 | pnl | text | `EUR 0.00` | `EUR 0.00` |
| D59 | pnl | table | `USD 0.01` | `USD +0.01` |
| D60 | price | text | `USD 999.995; test-xsp` | `1,000.00` |
| D61 | price | text | `USD 9.995; test-xsp` | `10.00` |
| D62 | price | text | `USD 1234.565; test-xsp` | `1,234.56` |
| D63 | price | text | `USD 0.005; test-xsp` | `0.00` |
| D64 | price | text | `USD 0.015; test-xsp` | `0.02` |
| D65 | price | text | `USD 1.015; test-xsp` | `1.02` |
| D66 | price | text | `USD 3.125; test-spx` | `3.12` |
| D67 | price | text | `USD 0.0005; test-tick-0005` | `0.000` |
| D68 | price | text | `USD 0.0015; test-tick-0005` | `0.002` |
| D69 | price | text | `USD 0.0000000000000000000000000000000001; test-xsp` | `0.00` |
| D70 | price | text | `USD 0.00000001; test-tick-0005` | `0.000` |
| D71 | price | text | `USD 100000000000000000000000; test-xsp` | `100,000,000,000,000,000,000,000.00` |
| D72 | price | text | `USD 9999999999999999999999999999999999; test-xsp` | `9,999,999,999,999,999,999,999,999,999,999,999.00` |
| D73 | price | text | `USD 1234567890123456789012345678901.235; test-xsp` | `1,234,567,890,123,456,789,012,345,678,901.24` |
| D74 | price_change | text | `USD -1.265; test-xsp` | `−1.26` |
| D75 | price_change | text | `USD -1.275; test-xsp` | `−1.28` |
| D76 | price_change | text | `USD -0.005; test-xsp` | `0.00` |
| D77 | price_change | text | `USD -0.015; test-xsp` | `−0.02` |
| D78 | price_change | text | `USD 999.995; test-xsp` | `+1,000.00` |
| D79 | price_change | table | `USD -1234567.891; test-xsp` | `−1,234,567.89` |
| D80 | price_change | text | `USD 0.0000000000000000000000000000000001; test-xsp` | `0.00` |
| D81 | price_change | text | `USD 0.005; test-tick-0005` | `+0.005` |
| D82 | quantity | text | `9223372036854775807` | `+9,223,372,036,854,775,807` |
| D83 | quantity | text | `-9223372036854775807` | `−9,223,372,036,854,775,807` |
| D84 | quantity | table | `-1000` | `−1,000` |
| D85 | quantity | text | `999` | `+999` |
| D86 | price_change | text | `missing NO_QUOTE` | `— NO_QUOTE` |
| D87 | price | text | `missing NO_QUOTE; stale_after 5s` | `— NO_QUOTE` |
| D88 | price | text | `USD 1.25; test-xsp; as_of now-3600000000µs` | `1.25` |
| D89 | price | text | `USD 1.25; test-xsp; as_of now+1000000µs; stale_after 5s` | `1.25` |
| D90 | price | text | `USD 1.25; test-xsp; as_of now+1000001µs; stale_after 5s` | `— AS_OF_AFTER_NOW` |
| D91 | price | text | `USD 1.25; test-xsp; as_of now-59999999µs; stale_after 5s` | `1.25 · 59s old` |
| D92 | price | text | `USD 1.25; test-xsp; as_of now-3599999999µs; stale_after 5s` | `1.25 · 59m 59s old` |
| D93 | price | text | `USD 1.25; test-xsp; as_of now-3600000000µs; stale_after 5s` | `1.25 · 1h 00m old` |
| D94 | price | text | `USD 1.25; test-xsp; as_of now-86399999999µs; stale_after 5s` | `1.25 · 23h 59m old` |
| D95 | price | text | `USD 1.25; test-xsp; as_of now-86400000000µs; stale_after 5s` | `1.25 · 1d 00h old` |
| D96 | price | text | `USD 1.25; test-xsp; as_of now-86400000000000µs; stale_after 5s` | `1.25 · 1,000d 00h old` |
| D97 | money | text | `USD 125.00; as_of now-12000000µs; stale_after 5s` | `USD 125.00 · 12s old` |
| D98 | quantity | table | `-1; as_of now-245000000µs; stale_after 5s` | `−1 · 4m 05s old` |
| D99 | price_change | text | `USD -0.004; test-xsp; as_of now-12000000µs; stale_after 5s` | `0.00 · 12s old` |
| D100 | price | text | `USD 1.25; test-xsp; as_of now-61000000µs; stale_after 60s` | `1.25 · 1m 01s old` |
| D101 | pnl | text | `EUR -1234.50` | `EUR −1,234.50` |
| D102 | price | text | `USD 1.25; test-xsp; as_of now-60000000µs; stale_after 60s` | `1.25` |
| D103 | money | table | `USD 1234.50` | `USD 1,234.50` |
| D104 | quantity | table | `2` | `+2` |
| D105 | money | text | missing, reason `R` × 64 | `— ` + `R` × 64 |
| D106 | price | text | `EUR 1.25; test-xsp; EUR instrument` | `1.25` |
| D107 | price | text | `USD 1.25; test-xsp; as_of now; stale_after 0s` | `1.25` |
| D108 | price | text | `USD 1.25; test-xsp; as_of now-1000000µs; stale_after 0s` | `1.25 · 1s old` |


Refused (every one has `"code": "DISPLAY_INPUT_INVALID"`). X01–X10 are the spec's; the reason column is the reference's internal reason, not part of the file:

| id | refused input | reference reason |
| --- | --- | --- |
| X01 | missing with no reason | `MISSING_NO_REASON` |
| X02 | a reason that is not a code | `MISSING_REASON_MALFORMED` |
| X03 | a negative price | `PRICE_NEGATIVE` |
| X04 | a price in EUR against a USD instrument | `CURRENCY_MISMATCH` |
| X05 | a staleness context with a present value and no as_of | `STALENESS_WITHOUT_AS_OF` |
| X06 | money with an instrument | `INSTRUMENT_NOT_ALLOWED` |
| X07 | an unknown kind | `KIND_UNKNOWN` |
| X08 | an unknown tick-table reference (the right name, a different date) | `TICK_TABLE_UNKNOWN` |
| X09 | money not at the currency's scale | `MONEY_SCALE` |
| X10 | now without stale_after_s | `STALENESS_HALF_GIVEN` |
| X11 | stale_after_s without now | `STALENESS_HALF_GIVEN` |
| X12 | an empty reason | `MISSING_REASON_MALFORMED` |
| X13 | a reason of 65 characters | `MISSING_REASON_MALFORMED` |
| X14 | a negative price that would round to zero is still negative | `PRICE_NEGATIVE` |
| X15 | money one minor unit above 2^63 - 1 | `MONEY_RANGE` |
| X16 | a quantity of 2^63 | `QUANTITY_RANGE` |
| X17 | a quantity written with a fraction, even .0 | `QUANTITY_NOT_SCALE_0` |
| X18 | a fractional quantity | `QUANTITY_NOT_SCALE_0` |
| X19 | money of negative zero | `AMOUNT_GRAMMAR` |
| X20 | money written with U+2212 (a display glyph, never input) | `AMOUNT_GRAMMAR` |
| X21 | money written with a thousands separator | `AMOUNT_GRAMMAR` |
| X22 | an unknown surface | `SURFACE_UNKNOWN` |
| X23 | an unknown currency | `CURRENCY_UNKNOWN` |
| X24 | a price with no instrument | `INSTRUMENT_REQUIRED` |
| X25 | a quantity with an instrument | `INSTRUMENT_NOT_ALLOWED` |
| X26 | a Money object given for a price | `PRICE_SHAPE` |
| X27 | an as_of not in the canonical 6-digit form | `INSTANT_FORMAT` |
| X28 | a price with 35 significant digits | `PRICE_PRECISION` |
| X29 | stale_after_s with a fraction | `STALE_AFTER_NOT_WHOLE_SECONDS` |
| X30 | a price with an exponent | `PRICE_GRAMMAR` |
| X31 | a missing value that also carries as_of (now−1 s) | `VALUE_SHAPE` |
| X32 | a present value with no as_of key | `VALUE_SHAPE` |
| X33 | stale_after_s negative (`-1`) | `STALE_AFTER_NOT_WHOLE_SECONDS` |
| X34 | stale_after_s with a leading zero (`01`) | `STALE_AFTER_NOT_WHOLE_SECONDS` |
| X35 | now not in the canonical 6-digit form | `INSTANT_FORMAT` |
| X36 | an instrument in an unknown currency (GBP) | `CURRENCY_UNKNOWN` |
| X37 | a reason code with a digit (`E2BIG`) | `MISSING_REASON_MALFORMED` |

## 10. Traps found for the two formatters

Each was observed today (sources in §11):

- **Float formatting rounds the binary value, not the decimal one.**
  - Python `format(x, '.2f')` and Node `x.toFixed(2)` give `2.67` for 2.675, `1.01` for
    1.015 and `0.01` for 0.015.
  - The vectors expect `2.68` (D23), `1.02` (D65) and `0.02` (D64).
- **`Intl.NumberFormat('en-US')` is not the display formatter.**
  - At two fraction digits, −0.004 gives `-0.00`: an ASCII hyphen-minus on a zero. D31
    expects `0.00`.
  - `signDisplay: 'exceptZero'` gives `-1` with an ASCII hyphen-minus. D34 expects `−1`.
  - It does round a **string** input HALF_EVEN correctly (`'2.675'` → `2.68`) when
    `roundingMode: 'halfEven'` is set.
  - So `Intl` can be part of an implementation only with the sign and the zero handled
    outside it. Simpler: group the digits by hand from `Dec.roundTo(scale, HALF_EVEN)` and
    `toFixed`, as the reference does.
- **Exponent notation.**
  - JS `String(1e23)` is `1e+23` and `String(1e-7)` is `1e-7`.
  - decimal.js 10.6.0 defaults to `toExpNeg: -7` and `toExpPos: 21`.
  - Python `str(Decimal('0.00000001'))` is `1E-8`.

  D69–D73 and D80 expect fixed notation. Spec §4.2 already routes output through
  `toFixed`, which avoids all three.

## 11. Facts relied on

All were read on 2026-12-09.

| Id | Fact | Source | Confidence |
| --- | --- | --- | --- |
| V1 | §9.5's rows and the "Display vectors …" paragraph, as quoted in §5 | `docs/roadmap/02-architecture.md:1158-1174` in `/home/user/granivan-0a2`. File sha256 `509be620…7a65`; last commit `c23bde87…` | high |
| V2 | §9.5's `—` is U+2014 and its `−` is U+2212 | `python3 -I` with `unicodedata` over those lines | high |
| V3 | The prompt's P8: "(value, instrument, kind, context) -> expected string … missing renders "—" with a reason code, never 0; a stale value shows its age; signed values carry + or −; losses in parentheses in tables; prices use the contract's tick and scale; figures are tabular … At least 30 vectors." | `docs/roadmap/phases/phase-00-foundation.md` (Step 0b2, item 8) in `/home/user/granivan-0a2` | high |
| V4 | Plan §3.4: "0b2 display glyphs: the implementer applies §9.5 literally and records the reading." §5.2: "Use a 4-tuple of strings only, and update `evals/README.md`." | `docs/plans/phase-0-plan.md:113` and the §5.2 table, same tree | high |
| V5 | The readings and the D01–D50 / refusal table used for comparison | `prep/0b2-spec.md` §4.10, §5.2, §5.4, §11, R15, R16 (a proposal, not merged) | high as a record of the spec |
| V6 | The file conventions of `evals/canonical/vectors.json`: `format`/`about` header, `name` per entry, 2-space indent, raw UTF-8 for non-ASCII, `\u` only for control and surrogate cases, trailing newline. Its `decimal_string` lists hold 10 accepted and 25 refused values. | `python3 -I` reading the file, `grep -n '\\u'`, `od -c` on its tail | high |
| V7 | Python 3.13.18: `format(2.675,'.2f')` = `2.67`, `format(1.015,'.2f')` = `1.01`, `format(0.015,'.2f')` = `0.01`. `str(Decimal('0.00000001'))` = `1E-8`. | `python3 -I -c …` | high |
| V8 | Node v26.14.0: `toFixed(2)` gives the same three as V7. `Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(-0.004)` = `-0.00`. `signDisplay:'exceptZero'` on −1 gives `-1`. `roundingMode:'halfEven'` on `'2.675'` gives `2.68`. `String(1e23)` = `1e+23`; `String(1e-7)` = `1e-7`. | `node -e …` with `/tmp/claude-0/s/375971675767/scratchpad/node/node-v26.14.0-linux-x64/bin/node` | high |
| V9 | decimal.js 10.6.0 defaults `toExpNeg: -7`, `toExpPos: 21` | `grep -n` on `prep/dl/decimaljs/package/decimal.mjs:75,79` (package.json version 10.6.0). Read, not executed. | medium-high (source read; behaviour not run) |
| V10 | The 22 mutations and their failing vectors (§8), 0 survivors after the v2 rebuild | `python3 -I prep/ref/mutate_display.py`, output in `prep/ref/mutate-output.txt` | high |

No web source was needed: every fact above comes from a local file or a local command.

## 12. Proposed text for `evals/README.md`

```markdown
- `display/vectors.json`: display vectors (Step 0b2, `02-architecture.md` §9.5). Each
  vector is the 4-tuple `(value, instrument, kind, context)` and the string every client
  must render for it; `refused` lists inputs the formatter must refuse with
  `DISPLAY_INPUT_INVALID`. `packages/core` and `py/core` both read it, and the Swift
  client will. Every leaf is a string or null, never a JSON number. Price vectors name a
  dated test table in `money/tick-tables.json`, which gives the display scale. The stale
  group fixes `now` as an input. The readings of §9.5 behind the expected strings are in
  the 0b2 implementation note.
```

Also drop "and display vectors" from the file's closing sentence ("Golden snapshots,
injection corpora, parser golden pages and display vectors arrive in later steps.").
0a2's in-progress tree adds a `secret-patterns/vectors.json` entry above it (`git diff`
of `evals/README.md` in `/home/user/granivan-0a2`, read 2026-12-09). Place this entry
after that one.

## 13. Points for review

These are for the implementer and the PR review. None needs the owner, because each
changes only vectors.

1. **The JSON-number refusal (A23).** It is out of the file so that "no JSON numbers"
   holds file-wide. If review prefers it in the file, add it back to `refused` with
   `"amount": 125` and exempt `refused` from the number check. Python's `json` reads
   `125.00` as a float, so use an integer if it goes back.
2. **The tuple wording (A22).** This task's text says `(value, kind, context, expected)`;
   the prompt and the spec carry `instrument`. The instrument is kept, because the price
   kinds need their tick table.
3. **Readings marked "mine" in §6**: A11, A15's inclusive 1 s boundary, A16's exact unit
   boundaries, A17 (`1,000d`), A18's symmetric refusal, A19, A20, A23's removal,
   A28, A29, A30. Each is pinned by the vectors listed, so overruling one means editing
   those vectors only.
4. **Reason codes with digits (A27): settled in spec v2.** `ReasonCode` is
   `^[A-Z][A-Z_]{0,63}$`, so H10's "no digit" test holds for every valid code; X37 pins
   the refusal. Nothing left to decide.
5. **`.reason` values** are not pinned. The spec gives `DISPLAY_INPUT_INVALID` a
   `.reason` but no list of values. The reference's own reasons (§9's refused table) are
   a starting point if review wants them in the file.
6. **Ids.** The spec's sketch uses a slug (`pnl-table-loss`), while its table uses
   D-numbers. This draft uses D-numbers and X-numbers plus a `name` sentence, so the spec
   rows can be found by number.
