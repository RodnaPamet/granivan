# OCC option-symbol notes for MK-27 and MK-28 (Step 0b2)

Read 2026-12-09. **Revised 2026-12-09 (v2)** after an independent check: the W roots, the
FLEX strike wording, the FLEX trailing-digit scope, the Saturday expiries, TWS's
`lastTradeDate`, the SEC 403 and the IBKR FAQ hash were corrected; the draft fact was
split into MK-27 (the format) and MK-28 (what each broker sends), both at `medium` until
the owner answers Q1 (§1). The v1 text is kept in `prep/history/v1/`. Every download is under
`/tmp/claude-0/s/375971675767/scratchpad/prep/dl/` with its sha256 listed below. Nothing in
`/home/user/granivan` or `/home/user/granivan-0a2` was changed.

The `dl/` directory is shared with another prep agent. `dl/occ/`, `dl/cboe-ic10-048/`,
`dl/decimaljs/` and `dl/nasdaq-osi-faq/options_symb_faqs.pdf` + `out.txt` are not mine and
are not cited here.

## 1. Result in one paragraph

OCC's own OSI page could not be read: theocc.com and infomemo.theocc.com return a
Cloudflare "Just a moment..." challenge (HTTP 403) to curl and to WebFetch. The archived
copy on web.archive.org could not be fetched either. So the format is **not** cited from
OCC's specification. It is established, without relying on memory, from four primary
sources that agree:

- Cboe's own series reference file: every one of 1,892,439 rows has a 21-character OSI symbol.
- Cboe's feed specification: a fixed 21-byte "OSI Symbol" field.
- IBKR's FIX manual: the field layout plus a padded example.
- OCC's own series data on marketdata.theocc.com: a 6-character product-symbol field, padded
  with spaces.

The drafts are `/tmp/claude-0/s/375971675767/scratchpad/prep/MK-27-draft.md` (the
format; intended path `docs/facts/2026-12-09-occ-option-symbol.md`, the name
`phase-00-foundation.md:838` asks for) and
`/tmp/claude-0/s/375971675767/scratchpad/prep/MK-28-draft.md` (the broker forms;
intended path `docs/facts/2026-12-09-option-symbol-broker-forms.md`).

**Decision point for the caller.** The plan (`docs/plans/phase-0-plan.md`, §5.2 note row)
says: "If the OSI spec cannot be reached, ask rather than cite from memory." Nothing in
MK-27 comes from memory. But OCC's own text was not read, so it is the caller's or the
owner's call whether exchange and broker primaries are enough.

Both drafts now stand at `medium` (v2). The repository's preamble rates "a fact inferred
from primary sources or from the absence of a statement" medium, and the plan says to ask
the owner. MK-27 moves to `high` only if the owner accepts the non-OCC primaries, or once
someone with a browser reads OCC's symbology page or infomemo #26853 ("Contract
Adjustments And The Options Symbology Initiative (OSI)",
https://infomemo.theocc.com/infomemos?number=26853, title seen in a search result only)
and it is added to the Source field. MK-28 stays `medium` either way: its TWS and Alpaca
parts are absences of a statement.

## 2. The format (what the parser can rely on)

| Offset (0-based) | Length | Field | Evidence |
| --- | --- | --- | --- |
| 0–5 | 6 | Option root, left-justified, right-padded with spaces | Cboe file (all rows); Cboe One feed spec "Printable ASCII ... left justified ... space padded on the right"; IBKR FIX manual "Option root [6 char]"; IBKR FAQ footnote "If the Option Root Symbol is less than 6 characters, spaces are added to equal the six character minimum"; OCC series data `ProductSymbol` = `XSP   ` |
| 6–11 | 6 | Expiration YYMMDD | IBKR FIX "Yr (2 char] Mo [2 char] Day [2 char]"; Cboe file (every date parses as `%y%m%d`) |
| 12 | 1 | `C` or `P` | IBKR FIX "c/p [1 char]"; Cboe file (only C and P seen) |
| 13–17 | 5 | Strike, dollar part, zero-padded | IBKR FIX "dollar strike [5 char]" |
| 18–20 | 3 | Strike, decimal part (thousandths) | IBKR FIX "decimal strike [3 char]"; OCC series data `Dec` column = 3 digits; Cboe IC10-48 "Strike prices will be expressed decimally down to 3 places" |

What the data adds to the layout:

- **Root character set.** Cboe Options has 5,694 distinct roots and EDGX 5,305. Every root
  is `[A-Z0-9]`, with no interior space.
- **Root length.** Standard roots run from 1 to 5 characters. A FLEX root can be 6
  (`6DCH8T` in the Cboe FIX spec). Cboe IC10-48 says Flex "could consolidate to a six
  character symbol".
- **Strike range.** The largest strike on Cboe Options is `SPX   311219P20000000`
  (20000.000). The field's maximum is 99999.999. 194,316 Cboe Options rows have a nonzero
  decimal part. Example: `QQQ   261218C00204780` (204.780).
- **Date meaning.** The date is the series **expiration date**, not its last trading day.
  SPX AM monthlies carry the third Friday in both OCC's and Cboe's data (`SPX   261218…`,
  2026-12-18). MK-2 says trading in them ends the prior business day. A holiday moves the
  date: SPX 2027-06-17 is a Thursday because 2027-06-18 is a Cboe holiday (MK-18, MK-19).
- **Saturday dates exist.** Cboe IC10-48 (2010-02-09) says: "Please note that the
  expiration date for standard options is the Saturday following the 3rd Friday of the
  month" (`dl/cf-occ/ic.txt:28-30`, sha256 943afa03…). So historical OSI symbols can
  carry a Saturday, and a parser accepts any valid calendar date and never infers a
  weekday.
- **Compact form.** Root unpadded, then the same 15-character tail. Total length is root
  length + 15, between 16 and 21. It parses unambiguously from the right: the last 15
  characters are fixed and the prefix is the root. This is an inference from the format,
  not a documented rule.

## 3. Sources

Confidence uses `00-preamble.md`: high = primary read directly; medium = primary read
indirectly or inferred.

### 3.1 OCC (unreachable for the specification; reachable for data)

| What | URL | Result | sha256 / local path |
| --- | --- | --- | --- |
| OCC home | https://www.theocc.com/ | HTTP 403, Cloudflare challenge page ("Just a moment...") | `dl/occ1/occ-home.html` 4db1c085… |
| OCC OSI page (URL from FINRA Notice 09-18) | https://www.theocc.com/initiatives/symbology/default.jsp | 403 via curl; WebFetch: "HTTP 403 Forbidden" | — |
| OCC clearance page guess | https://www.theocc.com/clearance-and-settlement/options-symbology-initiative | 403 | — |
| OCC infomemo #22697 "OPTIONS SYMBOLOGY INITIATIVE" (title from search result) | https://infomemo.theocc.com/infomemos?number=22697 | 403 via curl and WebFetch | `dl/occ-infomemo-22697/page.html` (challenge page) |
| Old OCC OSI host named in a search snippet of an OCC infomemo | https://www.optionsclearing.com/symbology | connection reset (proxy: `ws_closed_mid_exchange`) | — |
| Wayback copy of the OCC OSI page (2011-03-02 snapshot exists per the archive.org availability API) | http://web.archive.org/web/20110302144616/http://www.theocc.com:80/initiatives/symbology/default.jsp | curl: connection reset twice (proxy `ws_closed_mid_exchange`); WebFetch: "unable to fetch from web.archive.org" | — |
| **OCC Series Search (OCC's own data)**, by option symbol | https://marketdata.theocc.com/series-search?symbolType=O&symbol=XSP (also `SPX`, `SPXW`) | 200, tab-separated text. Header: `ProductSymbol year Month Day Integer Dec C/P Call Put Position Limit`. `ProductSymbol` is 6 characters, right-padded: `XSP   ` (7,875 rows), `SPX   ` (4,997), `SPXW  ` (10,263). `Dec` is always 3 digits. "Products for this option symbol are traded on: CBOE". | `dl/occ-marketdata/xsp.txt` c4cbfa03…; `SPX.txt` 1d0700b3…; `SPXW.txt` 940b5469… |
| **OCC Series Search**, by underlying | https://marketdata.theocc.com/series-search?symbolType=U&symbol=SPX and `…&symbol=XSP` | Product symbols under SPX: `SPXW  `, `SPX   `, `SPXO  ` (431 rows, expirations 2026-12-16 and 2027-01-20), and FLEX `1SPX  `, `2SPX  `, `3SPX  `, `4SPX  `. Under XSP: `XSP   `, `4XSP  `, `2XSP  `. FLEX strikes carry non-round thousandths (e.g. `1SPX` 2031-12-19 16000.010 C); the largest FLEX strike in the file is `4SPX` 29378.920 (2027-02-26 and 2027-11-30), and `2SPX` reaches 27000.000 (re-fetch `dl/cf-occ/occ-U-SPX.txt`, sha256 f0f889bf…, same bytes). | `dl/occ-marketdata/U-SPX.txt` f0f889bf…; `U-XSP.txt` f13e46b0… |

Confidence: high for what the series data shows (OCC's own service). OCC's text on the
21-character concatenation was **not read**.

### 3.2 Cboe (exchange; primary)

| What | URL | What it says | Confidence | sha256 / local path |
| --- | --- | --- | --- | --- |
| U.S. Options Reference Data page | https://www.cboe.com/markets/us/options/market-statistics/reference-data (redirected from res.cboe.com) | Links "All Series (CSV)" per exchange: `cone` = Cboe Options, `opt` = BZX, `ctwo` = C2, `exo` = EDGX (mapped from the link text) | high | `dl/cboe-refdata/page.html` 3480a9dc… |
| **Cboe Options All Series CSV** | https://cdn-api.cboe.com/api/data/us/options/market_statistics/symbol_reference/cone-all-series.csv | Header `Cboe Symbol,OSI Symbol,Underlying,Matching Unit,Closing Only`. All 1,892,439 OSI symbols are 21 characters and match `^[A-Z0-9 ]{6}\d{6}[CP]\d{8}$`. Root lengths 1–5. No leading-digit root (no FLEX in this file). Examples: `SPX   261218C03800000`, `XSP   271217P00555000`, `SPXW  261231P05800000`, `SPXO  261216P07900000`. The underlying column gives SPX for SPXW and SPXO. | high | `dl/cboe-refdata/cone-all-series.csv` 255f1de8… |
| EDGX All Series CSV | https://cdn-api.cboe.com/api/data/us/options/market_statistics/symbol_reference/exo-all-series.csv | Same shape: 1,761,010 rows, all 21 characters. No SPX/XSP (index products are Cboe Options only). | high | `dl/cboe-refdata/exo-all-series.csv` b90200d6… |
| Cboe One Options Feed Specification v1.1.20 (2026-10-02) | https://cdn.cboe.com/resources/techspec/technical-specifications-cboe-titanium-cboe-one-options-feed-specification.md | Symbol Mapping message: "OSI Symbol \| 8 \| 21 \| Printable ASCII". Data types: "Printable ASCII fields are left justified ASCII fields that are space padded on the right". "Each OSI symbol is mapped to a unique six-character, base-62 compressed ASCII encoded Symbol." | high | `dl/cboe-one-feed/spec.md` 76f91252… |
| Cboe U.S. Options FIX Specification v2.8.24 (2026-11-20), "Flex Order Entry (C1 Only)" | https://cdn.cboe.com/resources/techspec/technical-specifications-cboe-titanium-u-s-options-fix-specification.md | Table 1, FLEX lead character. Index: 1 = AM American, 2 = AM European, 3 = PM American, 4 = PM European, 5 = Asian, 6 = Cliquet. Equity/ETF: 1 = PM American, 2 = PM European. "an OSI of `3SPX` would be used ... for an SPX option that is PM settled and that has an American exercise style". Asian: `5` + abbreviation + observation-day character (`5RUTC`). Cliquet: 6 characters (`6DCH8T`). FLEX Micro: `1SPX9` to `4SPX9`. Symbol (55) = "OSI root symbol (upper case) or Cboe format symbol (case sensitive)". | high | `dl/cboe-fix/spec.md` 9f7b9808… |
| Cboe Informational Circular IC10-48 (2010-02-09), "OSI - Options Symbology Initiative" | https://cdn.cboe.com/resources/regulation/circulars/general/IC-CBOE-2010-048.pdf | "The new option symbol can be up to Five (5) characters long and may contain a number." "Corporate action symbols will contain a number such as IBM1." Five-character underlyings: "replace the fifth character with a numeric when possible ... CHINA ... CHIN1". Flex: "potential does exist for a Flex symbol to consolidate to a six character symbol". Strikes "expressed decimally down to 3 places". Conversion effective 2010-02-12. Does **not** state the 21-character layout. | high (2010 text; the current data agrees) | `dl/cboe-ic2010-048/IC-CBOE-2010-048.pdf` b10fdb04… |
| Cboe Titanium Symbology Reference v1.9.4 (2025-01-15) | https://cdn.cboe.com/resources/techspec/technical-specifications-cboe-titanium-u-s-equitiesoptionsfutures-symbology-reference.md | "The Cboe Symbol ID is a unique 6 character base 62 compressed ID which maps to the OSI symbol." No layout. | high | `dl/cboe-titanium-symbology/ref.md` deb48f17… |

Adjusted roots in the Cboe Options **non-FLEX** series file (`cone-all-series.csv`), read
by me. All 296 roots there that end in a digit are adjusted classes. This does not hold
for FLEX roots, which are not in that file: FLEX Micro roots `1SPX9` … `4SPX9`, `1RUT9`
… `4RUT9`, `1DJX9` … `4DJX9` end in 9, and a FLEX Asian root's fifth character is the
observation day `1` … `9`, `0`, `A` … `U` (so `5RUT9` ends in a digit), per the Cboe FIX
spec v2.8.24, Tables 2 and 4 (`dl/cf-occ/cboe-fix.md:341-366`). Nothing should classify a
root by its last character:

- 291 are the underlying plus a digit (`AIV1` and `AIV2` for AIV, `YANG1` for YANG).
- 5 shorten a 5-character underlying: `CMCS1` (CMCSA), `LILK1` (LILAK), `SLAI1` (SLAIY),
  `RUSH1` (RUSHA), `CRES1` (CRESY).

13 roots without a trailing digit differ from their underlying:

- `BRKB` (BRK.B) and `BFB` (BF.B).
- Weekly roots: `SPXW`, `SPXO`, `RUTW`, `DJXW` and `VIXW`.
- `…W` roots of some X-suffixed underlyings: `SPEQW` (SPEQX), `MRTBW` (MRTBX), `XSPBW`
  (XSPBX).
- W-suffixed roots of `CBTX`, `MBTX` and `MGTN`: `CBTXW`, `MBTXW` and `MGTNW` (the file's
  Underlying column, rechecked 2026-12-09).

Real symbols for vectors (padded):

- `AIV1  280121P00002500`
- `CMCS1 280121C00015000`
- `BRKB  261218C00470000`
- `F     261218P00010000` (1-character root)
- `YANG1 270115P00017000`
- `ZVZZT 990101C00005000`: Cboe's test series, dated 990101. The two-digit year needs a
  century rule; a parser mapping YY to 20YY reads it as 2099-01-01.

### 3.3 Interactive Brokers (broker; primary for IBKR's behaviour)

| What | URL | What it says | Confidence | sha256 / local path |
| --- | --- | --- | --- | --- |
| **IBKR FIX Manual** (PDF, created 2024-11-06) | https://www.interactivebrokers.com/campus/wp-content/uploads/sites/2/2024/11/IBKR-Fix-Manual.pdf | Tag 6035 `IBKRLocalSymbol` (New Order-Single): "For US Equity Options, the OCC 21-character OSI symbol is used. Format: Option root [6 char] Yr (2 char] Mo [2 char] Day [2 char] c/p [1 char] dollar strike [5 char] decimal strike [3 char]. Example: MSFT  200117C00140000". `pdftohtml` gives `MSFT&#160; 200117C00140000`, two spaces, so 21 characters. `pdftotext` collapses it to one space. Also: derivatives route either by "Full exchange symbol in tag 6035" or by "Root symbol (a.k.a. Trading Class) in tag 6058 (TradingClass) or tag 55 (Symbol)" plus tags 200/201/202/205. | high (layout); medium (exact spacing of the example, read through PDF extraction) | `dl/ibkr/IBKR-Fix-Manual.pdf` cfb5efc7… |
| IBKR FAQ "Options Symbology Initiative" | https://www.interactivebrokers.com/support/faq/content/options-symbology-initiative-1369482712 | "Each OSI will replace the 5-character code with a 21-character OSI identifier ... The 21-character OSI identifier comprises six data elements arranged in logical order, each with a minimum field size." Table: Option Root Symbol [6]*, Yr [2], Mo [2], Day [2], C/P [1], Dollar Strike [5], Decimal Strike [3]. "*If the Option Root Symbol is less than 6 characters, spaces are added to equal the six character minimum." **Its examples are not padded as printed**: the raw HTML has `SPX 111216P01900000` and `MSFT 100116C00047500` with ONE space (19 and 20 characters). Do not copy them as vectors. | high (rule); the examples contradict it | `dl/ibkr/faq-osi.html` e4e47ad6… (the page is dynamic: a re-fetch the same day gave c5029f0e…, `dl/cf-ibkr/faq-osi.html`, with the footnote and examples unchanged; the hash identifies the saved copy, not the URL) |
| IBKR "OCC Option Symbology Initiative (OCI) Implementation Guide", September 2012 (IBKR-authored) | https://www.interactivebrokers.com.hk/download/ociguide.pdf (the .com URL now redirects to the FIX docs intro) | Same table and footnote as the FAQ. "Note: For more information and details, see the Symbology Initiative section of the OCC website." Examples again show one space (`SPX&#160;111216P01900000`). | high (rule), 2012 | `dl/ibkr-ociguide/ociguide.pdf` 5dd1d398… |
| TWS API Contract reference | https://www.interactivebrokers.com/docs/tws-api/ref/contract.md | "`localSymbol` ... The contract's symbol within its primary exchange. For options, this will be the OCC symbol". "`lastTradeDateOrContractMonth` ... YYYYMMDD will be interpreted as Last Trading Day." A separate "`lastTradeDate` ... The contract's last trading day." (line 30). "`tradingClass` ... The trading class name for this contract." **No example; padding not stated.** | high (text); unknown (padding) | `dl/ibkr/docs_tws-api_ref_contract.md` eb94f519… |
| TWS API "The Contract Object" | https://interactivebrokers.com/docs/tws-api/doc/contracts/object.md | "TradingClass: String. For derivatives, the trading class of the instrument. May be used to indicate between a monthly or a weekly contract." | high | `dl/ibkr/page-doc_contracts_object.md` 42d053a6… |
| TWS API Options page | https://www.interactivebrokers.com/docs/tws-api/contracts/options.md | Option defined by `symbol` (underlying), secType OPT, exchange, currency, `lastTradeDateOrContractMonth`, strike, right, multiplier. No OCC string in the example. | high | `dl/ibkr/docs_tws-api_contracts_options.md` aaf28763… |
| ib_async 3.1.0 wheel (PyPI) | https://files.pythonhosted.org/packages/py3/i/ib_async/ib_async-3.1.0-py3-none-any.whl (sha256 matches PyPI JSON) | `contract.py:62-63`: "localSymbol (str): The contract's symbol within its primary exchange. For options, this will be the OCC symbol." Nothing on padding. | high | `dl/pypi-ib_async/…whl` 6d87d9a4… |
| IBKR Web API, Finding Options Chains | https://interactivebrokers.com/docs/web-api/trading/instrument-discovery/finding-options-chains.md | `/iserver/secdef/info` returns `symbol`, `maturityDate` "20241018", `tradingClass` "AAPL", `desc2` "OCT 18 '24 217.5 Call". **No OCC string.** | high | `dl/ibkr/web-trading_instrument-discovery_finding-options-chains.md` 3c331dca… |
| IBKR Cboe product page | https://www.interactivebrokers.com/en/trading/cboe.php | Comparison table: "Ticker Symbol: SPX, SPXW, XSP, NANOS". Multipliers $100/$100/$100/$1. SPX standard "A.M. - settled", "Settlement Date 3rd Friday"; SPXW and XSP "P.M. - settled". | high | `dl/ibkr/ibkr-cboe-products.html` d7e21c0f… |

Reading for 5b, an inference:

- TWS `localSymbol` is probably the padded 21-character form, the same as FIX tag 6035,
  because both are "the OCC symbol". IBKR does not document it.
- Separately, TWS's `lastTradeDateOrContractMonth` (in its YYYYMMDD form) and its separate
  `lastTradeDate` are both defined as the last trading day. For AM-settled SPX monthlies
  that is the Thursday, while the OSI date is the Friday (OCC and Cboe data, plus MK-2).
  If so, a parser must never derive the OSI date from IBKR's last-trade date. 5b compares
  all three dates (the OSI date, `lastTradeDateOrContractMonth`, `lastTradeDate`).
- Both points are unverified. A paper-gateway contract-details read in 5b settles them.

### 3.4 Alpaca (broker; primary for Alpaca's behaviour)

| What | URL | What it says | Confidence | sha256 / local path |
| --- | --- | --- | --- | --- |
| Options Trading (updated 2026-11-24) | https://docs.alpaca.markets/us/docs/options-trading.md | Example contract: `"symbol": "AAPL240119C00100000"`, `"root_symbol": "AAPL"`, `"underlying_symbol": "AAPL"`, `"strike_price": "100"`, `"size": "100"`. | high | `dl/alpaca/options-trading.md` 0fa392af… |
| Get an option contract by ID or Symbol (OpenAPI) | https://docs.alpaca.markets/us/reference/get-option-contract-symbol_or_id.md | `symbol`: "The symbol representing the option contract.", example `AAPL250620C00100000`. `root_symbol`: "The root symbol of the option contract." `size`: "This field should **not** be used as a multiplier, specially for non-standard contracts." Error example: `option contract TSLA231110C00021000 not found`. | high | `dl/alpaca/reference_get-option-contract-symbol_or_id.md` 114a5946… |
| Get Option Contracts (updated 2026-05-27) | https://docs.alpaca.markets/us/reference/get-options-contracts.md | Same schema. `root_symbol` query filter "Filter contracts by the root symbol." | high | `dl/alpaca/reference_get-options-contracts.md` 75cf0e44… |
| Options Trading Overview (Broker API, updated 2026-11-24) | https://docs.alpaca.markets/us/docs/options-trading-overview.md | Examples `AAPL240223C00095000`, `PTON240126C00000500`, `QS240126P00006500`, `QS240301C00004500`: all compact. | high | `dl/alpaca/options-trading-overview.md` 98e783c0… |
| Level 3 (mleg), market-data references | https://docs.alpaca.markets/us/docs/options-level-3-trading.md ; https://docs.alpaca.markets/us/reference/optionlatestquotes.md ; https://docs.alpaca.markets/us/reference/optionchain.md | mleg legs `AAPL250117P00200000`. Market-data `symbols` "A comma-separated list of contract symbols", example `AAPL241220C00300000,AAPL240315C00225000`. Chain keys compact. | high | see list below |
| **Index Options** (Broker API, updated 2026-11-24) | https://docs.alpaca.markets/us/docs/index-options.md | Roots table: SPX (AM), SPXW (PM), SPXO (AM), XSP (PM), VIX, VIXW, DJX, DJXW. "List and trade by the index underlier (`SPX`, `XSP`, `VIX`, `DJX`). Weekly OSI roots (SPXW, SPXO, VIXW) sit under SPX and VIX; they are not separate underliers." Query by underlier "`SPX`: includes SPX monthlies and SPXW weeklies". **No index-option contract symbol appears in the page.** | high (text); medium (absence of an example) | `dl/alpaca/index-options.md` b55125ee… |
| alpaca-py 0.45.0 wheel (PyPI) | https://files.pythonhosted.org/packages/py3/a/alpaca_py/alpaca_py-0.45.0-py3-none-any.whl (sha256 matches PyPI JSON) | `GetOptionContractsRequest.root_symbol: "The option root symbol."` No OCC format statement, no padding. | high | `dl/pypi-alpaca-py/…whl` 49d19695… |
| Alpaca blog / learn pages | https://alpaca.markets/blog/alpaca-introduces-index-options-paper-trading/ ; https://alpaca.markets/learn/spx-vs-spy-options | "SPXW is the root symbol for PM-settled SPX options, including weekly and daily expirations." No contract-symbol examples. | high (text) | `dl/alpaca/blog_…html` f38d9c94…; `learn_…html` 747db779… |

Every Alpaca symbol in these pages is compact (root unpadded) and none uses the word
"OCC" or "OSI" for the symbol format. The index-options page uses "OSI roots" for the
roots. That SPXW and XSP contracts come back from Alpaca as `SPXW261231P05800000` and
`XSP271217P00555000` is an inference from the compact pattern. Alpaca shows no such
example. 1b's paper probe settles it.

Other hashes:

- `docs_options-level-3-trading.md` 9060ad4c…
- `reference_optionlatestquotes.md` 76afe57b…
- `reference_optionchain.md` a72c4cee…
- `reference_optionsnapshots.md` e5206c54…

### 3.5 Regulators and others

| What | URL | What it says | Confidence | sha256 / local path |
| --- | --- | --- | --- | --- |
| FINRA Regulatory Notice 09-18 (2009-03-30) | https://www.finra.org/rules-guidance/notices/09-18 | "By February 12, 2010, all exchange-traded options are expected to be described using explicit data elements". Endnote: "The new Symbology Key will contain explicit expiration dates (including day) and decimal strike price values. All current information regarding the Option Symbology Initiative is located at www.theocc.com/initiatives/ symbology/default.jsp". Its blue-sheet Record Six is a different layout (DERIVATIVE SYMBOL 8, EXPIRATION DATE YYMMDD 6, CALL/PUT 1, STRIKE DOLLAR 8, STRIKE DECIMAL 6), **not** the 21-character string. | high | `dl/finra-09-18/notice.html` efd40b5b… |
| Nasdaq OSI FAQ (2009-03-31) | https://nasdaqtrader.com/content/ProductsServices/Trading/OptionsMarket/options_symb_faqs.pdf | "The Options Symbology Initiative (OSI) is an industry-wide effort led by the Options Clearing Corporation (OCC)". No layout. | high | `dl/nasdaq-osi-faq/faq.pdf` 3bbf5eb2… |
| SEC DTC filing 34-60704 (2009) | https://www.sec.gov/files/rules/sro/dtc/2009/34-60704.pdf | **403**, page title "SEC.gov \| Request Rate Threshold Exceeded" (re-fetch `dl/cf-sec/sec.html`). The body names no reason beyond SEC.gov's access policy. Not retried with identifying details (rule: send nothing about the owner). | — | `dl/sec-34-60704/34-60704.pdf` is the 403 page |
| DTCC notices a6933 (2010-01-15), a6808 (2009-04-01) | https://www.dtcc.com/-/media/Files/pdf/2010/1/15/a6933.pdf ; https://www.dtcc.com/-/media/Files/pdf/2009/4/1/a6808.pdf | **404** | — | — |

Seen only in search results and not used as sources: Wikipedia "Option symbol",
macroption, Fidelity OSI page (which says up to 22 characters), Senzoukria, cutemarkets,
ibankguru, and the iqfeed .doc.

## 4. How SPX, SPXW, XSP and SPXO appear

| Source | SPX | SPXW | XSP | SPXO | Padding |
| --- | --- | --- | --- | --- | --- |
| OCC series data | `SPX   ` | `SPXW  ` | `XSP   ` | `SPXO  ` | product symbol padded to 6 |
| Cboe Options All Series | `SPX   261218C03800000` (underlying SPX) | `SPXW  261231P05800000` (underlying SPX) | `XSP   271217P00555000` (underlying XSP) | `SPXO  261216P07900000` (underlying SPX) | padded, 21 |
| IBKR | ticker symbol SPX; trading class distinguishes monthly from weekly | SPXW | XSP | not on IBKR's page | FIX 6035 padded 21; TWS localSymbol undocumented |
| Alpaca | root SPX (AM), underlier SPX | root SPXW (PM), underlier SPX | root and underlier XSP | root SPXO (AM), underlier SPX | compact in every documented example; no index example |

FLEX roots (OCC data and Cboe FIX spec):

- `1SPX` = AM American, `2SPX` = AM European, `3SPX` = PM American, `4SPX` = PM European.
- `2XSP` and `4XSP` read the same way.

## 5. Suggestions for the 0b2 parser (not decisions)

1. Accept the padded 21-character form everywhere: `^[A-Z0-9][A-Z0-9 ]{5}` (root, then
   trailing spaces only), `\d{6}`, `[CP]`, `\d{8}`.
   - Refuse an interior space.
   - Refuse lowercase (Cboe: "OSI root symbol (upper case)").
   - Refuse a length that is not 21.
   - Refuse an impossible date.
2. Accept the compact form (16 to 20 characters, root `[A-Z0-9]{1,6}`) only on a path
   tagged with a source that MK-27 says uses it, which today means Alpaca. Parse it from
   the right: the last 15 characters are fixed.
   - A compact string 21 characters long has a 6-character root and is byte-identical to
     the padded form, so the two forms cannot be told apart at that length. Say so in a
     vector.
3. Keep IBKR TWS `localSymbol` on the padded path until 5b measures it. If 5b finds it
   compact, MK-27 changes first.
4. Century: YY maps to 20YY unless the parser is given a window. Decide it, write it down,
   and add a vector (`ZVZZT 990101C00005000` is real and reads 2099-01-01 under 20YY).
5. A leading digit in the root means FLEX and an `OccSymbol` can carry it. A trailing
   digit means nothing on its own: adjusted classes and FLEX Micro or Asian roots both
   end in digits. Whether a ContractId may be built from a FLEX or adjusted root is the ContractId's business
   (multiplier and deliverable differ for adjusted classes). Alpaca's `size` description
   warns that it is not a multiplier for non-standard contracts.
6. The date in the symbol is the expiration date. The settlement time and the last trading
   day come from the ContractId and the settlement table (MK-1/2/3), never from the symbol.
   Any valid calendar date is accepted: 2010-era standard series expired on Saturdays
   (IC10-48, §2), so no weekday is inferred.

Vector candidates (real, from the Cboe file except where noted):

- `SPX   261218C03800000`
- `SPXW  261231P05800000`
- `XSP   271217P00555000`
- `SPXO  261216P07900000`
- `F     261218P00010000`
- `BRKB  261218C00470000`
- `AIV1  280121P00002500`
- `CMCS1 280121C00015000`
- `QQQ   261218C00204780`
- `SPX   311219P20000000`
- `1SPX  311219C16000010`: built from OCC's series row `1SPX 2031 12 19 16000 010 C`, not
  read as a string anywhere.

## 6. Other findings (outside MK-27)

- **SPXO is listed (MK-4's unknown).** OCC series search and the Cboe Options file both
  list SPXO series, expiring 2026-12-16 and 2027-01-20 (Wednesdays; 431 OCC series rows,
  862 Cboe rows counting calls and puts). MK-4 says "Live listing dates are unknown" and
  leaves it to 2d. This is evidence that they are live, but not their first listing date.
- **SPX 2027-06-17.** The SPX monthly that would expire on Friday 2027-06-18 (a holiday in
  MK-18) is dated Thursday 2027-06-17 in both OCC's and Cboe's data, consistent with
  MK-19's holiday shift.
- **OCC's series search still listed 2026-12-08 expirations on 2026-12-09.** Cboe's file
  starts at 2026-12-09.
- **The Cboe Symbol ID** (6-character base-62) is the key on Cboe's own feeds and order
  entry, mapped to the OSI symbol. Not relevant unless a direct Cboe feed is ever used.
- **Binds (v2).** The broker claims moved to MK-28, which binds `0b2, 1b, 5b`: 1b checks
  Alpaca's compact form, including for index options, and 5b measures IBKR `localSymbol`
  padding and the last-trade dates. MK-27, the format, binds `0b2`. Both step ids exist
  in `05-step-index.md`.

## 7. Validation done

v2, 2026-12-09 (Node 26.14.0):

- `parseDated` and `buildFromDir` from `/home/user/granivan-0a2/scripts/roadmap/build-facts.mjs`
  (imported read-only) on a scratch copy of `docs/facts/` plus both drafts, as
  `2026-12-09-occ-option-symbol.md` and `2026-12-09-option-symbol-broker-forms.md`: no
  problems. MK-27 medium, binds `0b2`, Statement 1,691 characters on one line; MK-28
  medium, binds `0b2, 1b, 5b`, 1,197 characters. `nextFreeId` then gives MK-29. Script:
  `/tmp/claude-0/s/375971675767/scratchpad/prep/history/factscheck/check.mjs`.
- `check-ids.mjs` on a scratch copy of `docs/` with both drafts added
  (`prep/history/factscheck/tree`): exit 0, as without them.
- Neither draft contains `|`.
- MK-26 is the highest MK id in `docs/facts/` of the 0a2 tree; re-read before commit,
  because an id taken in between moves both drafts up.
