"""The skeleton strategy v0 (Step 1c items 2 to 7): a pure function of one snapshot.

``generate`` builds the CandidateSet (§4.4) and ``choose`` the rules twin's one choice. Both
read only their arguments: the snapshot the worker sent, the parameter file it pinned, and
the v0 IBKR fee row (IB-36). Nothing here reads a clock, a file or the network.

The strategy: a SPY put credit vertical, 2 to 7 calendar days to an expiry the session table
lists, short strike at most (1 - short_strike_min_otm) x the underlying bid, long strike the
next listed strike below (the width read from the two strikes), one contract.

Every expiry or structure the generator sets aside is listed in ``skipped`` with a stable
reason code (G13):

- OUTSIDE_DAYS_TO_EXPIRY: the expiry is outside the parameter file's range.
- CALENDAR_NOT_COVERED: the snapshot's calendar does not cover the expiry.
- NOT_AN_EXPIRY: the session table lists no SPY expiry that day.
- EX_DIVIDEND_NOT_COVERED: the ex-dividend table does not cover the structure's life
  [entry, expiry] (item 3: such a structure is not entered).
- TIME_EXIT_ON_ENTRY_DAY: the time exit falls on the entry's own trading day or earlier
  (item 2: it would be closed the same day and spend two orders, AL-20).
- NO_LOWER_STRIKE, LEG_HELD, LEG_IN_WORKING_ORDER (§4.4), QUOTE_UNAVAILABLE (a bid or ask
  missing, crossed, of another licence or not usable), NO_CREDIT (no positive natural credit).

The time exit is ``time_exit_minutes_before_close`` before the session's close on the trading
day before expiry, or before an ex-dividend date inside the structure's life, whichever is
earlier: 15:30 ET on a 16:00 close and 12:30 ET on a 13:00 close (MK-17, MK-18), read from
the session table, never computed from a clock.

The rules twin (item 7) reads the delta as the chain delivered it. A candidate whose short
delta is null is rejected DELTA_MISSING: it is never a candidate for the band and never
defaulted. Then the band, the width and the minimum credit, in that order; the eligible ones
are ordered by the stated tie-break (nearest expiry, smallest short |delta|, highest natural
credit, lowest candidate id) and the first is selected.

Prices: the natural credit is short bid - long ask; the mid is the difference of the two
mids at one more decimal place than the quotes (exact, never rounded); the strategy bound is
the natural credit (the least credit this rule accepts for the structure), and the maximum
loss, the maximum profit, the break-even and the profit-take are stated at that bound.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import cmp_to_key
from itertools import pairwise
from typing import Final, cast

from granivan_core.canonical_json import canonical_json_text
from granivan_core.contract_id import ContractId, notional
from granivan_core.decimals import Dec, RoundingMode
from granivan_core.errors import GranivanError
from granivan_core.instant import CalendarDate, Instant
from granivan_core.money import Money
from granivan_core.price import Price
from granivan_quant.ids import IdentityLeg, candidate_id
from granivan_quant.parameters import Parameters
from granivan_quant.risk import max_loss, max_profit, profit_take_limit

UNDERLYING: Final = "SPY"
STRUCTURE: Final = "PUT_CREDIT_VERTICAL"
CHAIN_LICENCE: Final = "ALPACA_MSA"
USABLE_QUALITIES: Final = frozenset({"ok", "indicative"})
ORDERS_PER_ROUND_TRIP: Final = 2
MICROS_PER_MINUTE: Final = 60_000_000

Json = Mapping[str, object]


def _obj(value: object) -> Json:
    return cast(Json, value)


def _list(value: object) -> Sequence[object]:
    return cast(Sequence[object], value)


def _text(value: object) -> str:
    return cast(str, value)


def _identity_key(contract: object) -> str:
    """A contract's identity: its canonical form with the broker aliases emptied."""
    no_alias: dict[str, str] = {}
    return canonical_json_text(
        {**ContractId.parse(contract).to_canonical(), "broker_ids": no_alias}
    )


def _price(currency: str, text: object) -> Price | None:
    if text is None:
        return None
    return Price.parse({"currency": currency, "price": _text(text)})


@dataclass(frozen=True)
class _Entry:
    raw: Json
    contract: ContractId
    bid: Price | None
    ask: Price | None
    delta: Dec | None
    usable: bool

    def quotes(self) -> tuple[Price, Price] | None:
        """The bid and ask when both are usable (present, positive, not crossed, of the
        chain's licence and quality); None otherwise."""
        if not self.usable or self.bid is None or self.ask is None:
            return None
        return self.bid, self.ask


def _entry(raw: Json) -> _Entry:
    contract = ContractId.parse(raw["contract"])
    currency = _text(raw["currency"])
    bid, ask = _price(currency, raw["bid"]), _price(currency, raw["ask"])
    delta = None if raw["delta"] is None else Dec.parse(raw["delta"])
    usable = (
        bid is not None
        and ask is not None
        and bid.sign() > 0
        and bid.compare(ask) <= 0
        and raw["licence"] == CHAIN_LICENCE
        and raw["quality"] in USABLE_QUALITIES
    )
    return _Entry(raw, contract, bid, ask, delta, usable)


@dataclass(frozen=True)
class _Exit:
    session: CalendarDate
    at: Instant
    rule: str


class _Calendar:
    """The snapshot's calendar facts, read as written (the session table's, item 1a)."""

    def __init__(self, calendar: Json, minutes_before_close: int) -> None:
        self.covered_from = CalendarDate.parse(calendar["covered_from"])
        self.covered_to = CalendarDate.parse(calendar["covered_to"])
        self.window_from = CalendarDate.parse(calendar["window_from"])
        self.window_to = CalendarDate.parse(calendar["window_to"])
        self.minutes = minutes_before_close
        self.sessions: dict[int, Json] = {}
        for row in _list(calendar["sessions"]):
            r = _obj(row)
            self.sessions[CalendarDate.parse(r["date"]).epoch_day()] = r
        self.ex_dividend = {
            _text(_obj(t)["underlying"]): _obj(t) for t in _list(calendar["ex_dividend"])
        }

    def covers(self, d: CalendarDate) -> bool:
        lo = max(self.covered_from.epoch_day(), self.window_from.epoch_day())
        hi = min(self.covered_to.epoch_day(), self.window_to.epoch_day())
        return lo <= d.epoch_day() <= hi

    def is_expiry(self, d: CalendarDate) -> bool:
        row = self.sessions.get(d.epoch_day())
        return row is not None and UNDERLYING in _list(row["expiries"])

    def ex_dividend_dates(
        self, start: CalendarDate, end: CalendarDate
    ) -> list[CalendarDate] | None:
        t = self.ex_dividend.get(UNDERLYING)
        if t is None:
            return None
        a, b = CalendarDate.parse(t["covered_from"]), CalendarDate.parse(t["covered_to"])
        if start.compare(a) < 0 or end.compare(b) > 0:
            return None
        dates = [CalendarDate.parse(d) for d in _list(t["dates"])]
        return [d for d in dates if start.compare(d) <= 0 and d.compare(end) <= 0]

    def session_before(self, d: CalendarDate) -> CalendarDate | None:
        """The last open session the calendar lists strictly before ``d``."""
        before = [k for k in self.sessions if k < d.epoch_day()]
        return None if not before else CalendarDate.from_epoch_day(max(before))

    def exit_on(self, session: CalendarDate, rule: str) -> _Exit:
        close = Instant.parse(self.sessions[session.epoch_day()]["close"])
        return _Exit(session, close.plus_micros(-self.minutes * MICROS_PER_MINUTE), rule)


def _time_exit(cal: _Calendar, expiry: CalendarDate, ex_div: list[CalendarDate]) -> _Exit | None:
    """The earliest time exit of a structure; BEFORE_EXPIRY wins a tie (its list order)."""
    rules: list[tuple[CalendarDate | None, str]] = [(cal.session_before(expiry), "BEFORE_EXPIRY")]
    rules += [(cal.session_before(d), "BEFORE_EX_DIVIDEND") for d in ex_div]
    found = [(session, rule) for session, rule in rules if session is not None]
    if len(found) < len(rules):
        return None
    best_session, best_rule = found[0]
    for session, rule in found[1:]:
        if session.compare(best_session) < 0:
            best_session, best_rule = session, rule
    return cal.exit_on(best_session, best_rule)


@dataclass(frozen=True)
class FeeRow:
    per_contract: Money
    per_order_minimum: Money

    @staticmethod
    def parse(raw: Json) -> FeeRow:
        return FeeRow(Money.parse(raw["per_contract"]), Money.parse(raw["per_order_minimum"]))

    def round_trip(self, contracts_per_order: int) -> Money:
        """Two orders (the entry and its close), each the greater of the per-contract fee
        over every leg's contracts and the per-order minimum (IB-36)."""
        per_order = self.per_contract.times_integer(contracts_per_order)
        if per_order.compare(self.per_order_minimum) < 0:
            per_order = self.per_order_minimum
        return per_order.times_integer(ORDERS_PER_ROUND_TRIP)


def _mid(a: Price, b: Price) -> Price:
    """(a + b) / 2 at one more decimal place than its inputs: exact, never rounded."""
    total = a + b
    scale = total.scale + 1
    # A sum at scale s halved at scale s + 1 is exact, so the mode never rounds.
    half = total.value.divided_by(Dec.from_integer(2), scale, mode=RoundingMode.HALF_EVEN)
    return Price.of(total.currency, half, scale)


def _skip(expiry: CalendarDate, strike: Price | None, reason: str) -> dict[str, object]:
    return {
        "expiry": str(expiry),
        "short_strike": None if strike is None else strike.text(),
        "reason": reason,
    }


def _candidate(
    params: Parameters,
    fee: FeeRow,
    entry_date: CalendarDate,
    expiry: CalendarDate,
    short: _Entry,
    long: _Entry,
    exit_: _Exit,
) -> dict[str, object] | str:
    """One candidate, or the reason it is not one."""
    short_quotes, long_quotes = short.quotes(), long.quotes()
    if short_quotes is None or long_quotes is None:
        return "QUOTE_UNAVAILABLE"
    (short_bid, short_ask), (long_bid, long_ask) = short_quotes, long_quotes
    natural = short_bid - long_ask
    if natural.sign() <= 0:
        return "NO_CREDIT"
    width = short.contract.strike - long.contract.strike
    if natural.compare(width) >= 0:
        return "QUOTE_UNAVAILABLE"
    mid = _mid(short_bid, short_ask) - _mid(long_bid, long_ask)
    qty = params.quantity
    legs = [
        IdentityLeg(short.raw["contract"], 1, "SELL"),
        IdentityLeg(long.raw["contract"], 1, "BUY"),
    ]
    net_delta = (
        None
        if short.delta is None or long.delta is None
        else long.delta.minus(short.delta).to_string()
    )
    loss = max_loss(short.contract, qty, width, natural)
    return {
        "candidate_id": candidate_id(params.version, legs),
        "structure": STRUCTURE,
        "underlying": UNDERLYING,
        "expiry": str(expiry),
        "days_to_expiry": expiry.epoch_day() - entry_date.epoch_day(),
        "legs": [_leg(short, "SELL"), _leg(long, "BUY")],
        "quantity": str(qty.count),
        "width": width.to_canonical(),
        "net_price": {
            "price_effect": "CREDIT",
            "mid": mid.to_canonical(),
            "natural": natural.to_canonical(),
            "strategy_bound": natural.to_canonical(),
        },
        "short_delta": None if short.delta is None else short.delta.to_string(),
        "long_delta": None if long.delta is None else long.delta.to_string(),
        "risk": {
            "max_loss": loss.to_canonical(),
            "max_profit": max_profit(short.contract, qty, natural).to_canonical(),
            "break_even": (short.contract.strike - natural).to_canonical(),
            "net_delta": net_delta,
        },
        "costs": {
            "cost_round_trip": fee.round_trip(2 * qty.count).to_canonical(),
            "half_spread_at_entry": notional(short.contract, qty, mid - natural).to_canonical(),
            "fee_source": "IB-36",
        },
        "exits": {
            "profit_take_limit": profit_take_limit(
                natural, params.profit_take_fraction, params.profit_take_tick
            ).to_canonical(),
            "profit_take_time_in_force": "GTC",
            "time_exit_at": str(exit_.at),
            "time_exit_session": str(exit_.session),
            "time_exit_rule": exit_.rule,
        },
        "licence": CHAIN_LICENCE,
        "plumbing_only": True,
    }


def _leg(entry: _Entry, side: str) -> dict[str, object]:
    return {"contract": entry.raw["contract"], "side": side, "ratio": 1, "position_intent": "OPEN"}


def _working_keys(snapshot: Json) -> tuple[set[str], set[str]]:
    held = {
        _identity_key(_obj(p)["contract"])
        for p in _list(_obj(snapshot["positions"])["records"])
        if _text(_obj(p)["quantity"]) not in ("0", "-0")
    }
    working = {
        _identity_key(_obj(leg)["contract"])
        for o in _list(_obj(snapshot["open_orders"])["records"])
        for leg in _list(_obj(o)["legs"])
    }
    return held, working


def generate(
    snapshot: Json, snapshot_id: str, params: Parameters, fee_row: Json
) -> dict[str, object]:
    """The CandidateSet of one snapshot (§4.4)."""
    entry_date = CalendarDate.parse(snapshot["entry_date"])
    cal = _Calendar(_obj(snapshot["calendar"]), params.time_exit_minutes_before_close)
    fee = FeeRow.parse(fee_row)
    held, working = _working_keys(snapshot)
    underlying = _obj(snapshot["underlying"])
    bid = _price(_text(underlying["currency"]), underlying["bid"])
    keep = Dec.from_integer(1).minus(params.short_strike_min_otm)
    cap = None if bid is None else bid.value.times(keep)
    candidates: list[dict[str, object]] = []
    skipped: list[dict[str, object]] = []
    slices = sorted((_obj(s) for s in _list(snapshot["chain"])), key=lambda s: _text(s["expiry"]))
    for chain_slice in slices:
        expiry = CalendarDate.parse(chain_slice["expiry"])
        dte = expiry.epoch_day() - entry_date.epoch_day()
        if not params.days_to_expiry_min <= dte <= params.days_to_expiry_max:
            skipped.append(_skip(expiry, None, "OUTSIDE_DAYS_TO_EXPIRY"))
            continue
        if not cal.covers(expiry):
            skipped.append(_skip(expiry, None, "CALENDAR_NOT_COVERED"))
            continue
        if not cal.is_expiry(expiry):
            skipped.append(_skip(expiry, None, "NOT_AN_EXPIRY"))
            continue
        ex_div = cal.ex_dividend_dates(entry_date, expiry)
        if ex_div is None:
            skipped.append(_skip(expiry, None, "EX_DIVIDEND_NOT_COVERED"))
            continue
        exit_ = _time_exit(cal, expiry, ex_div)
        if exit_ is None or exit_.session.compare(entry_date) <= 0:
            skipped.append(_skip(expiry, None, "TIME_EXIT_ON_ENTRY_DAY"))
            continue
        if cap is None:
            skipped.append(_skip(expiry, None, "QUOTE_UNAVAILABLE"))
            continue
        puts = _puts(chain_slice, expiry)
        # Highest short strike first: the order the set lists candidates in.
        for i in range(len(puts) - 1, -1, -1):
            short = puts[i]
            strike = short.contract.strike
            if strike.value.compare(cap) > 0:
                continue
            if i == 0:
                skipped.append(_skip(expiry, strike, "NO_LOWER_STRIKE"))
                continue
            long = puts[i - 1]
            keys = {_identity_key(short.raw["contract"]), _identity_key(long.raw["contract"])}
            if keys & held:
                skipped.append(_skip(expiry, strike, "LEG_HELD"))
            elif keys & working:
                skipped.append(_skip(expiry, strike, "LEG_IN_WORKING_ORDER"))
            else:
                made = _candidate(params, fee, entry_date, expiry, short, long, exit_)
                if isinstance(made, str):
                    skipped.append(_skip(expiry, strike, made))
                else:
                    candidates.append(made)
    return {
        "schema_version": 1,
        "strategy": params.pin(),
        "snapshot_id": snapshot_id,
        "entry_date": str(entry_date),
        "candidates": candidates,
        "skipped": skipped,
    }


def _puts(chain_slice: Json, expiry: CalendarDate) -> list[_Entry]:
    """The slice's SPY puts of that expiry, by strike; one strike listed twice is refused."""
    puts: list[_Entry] = []
    for raw in _list(chain_slice["entries"]):
        e = _entry(_obj(raw))
        c = e.contract
        if c.right == "PUT" and c.underlying == UNDERLYING and c.expiry.compare(expiry) == 0:
            puts.append(e)
    puts.sort(key=cmp_to_key(lambda a, b: a.contract.strike.compare(b.contract.strike)))
    for a, b in pairwise(puts):
        if a.contract.strike.compare(b.contract.strike) == 0:
            raise GranivanError("QUANT_REQUEST_INVALID", "a chain slice lists one strike twice")
    return puts


def _reject_reason(c: Json, params: Parameters) -> str | None:
    if c["short_delta"] is None:
        return "DELTA_MISSING"
    d = Dec.parse(c["short_delta"]).abs()
    if d.compare(params.short_delta_abs_min) < 0 or d.compare(params.short_delta_abs_max) > 0:
        return "DELTA_OUTSIDE_BAND"
    if Price.parse(c["width"]).compare(params.width_max) > 0:
        return "WIDTH_ABOVE_MAX"
    if Price.parse(_obj(c["net_price"])["natural"]).compare(params.credit_min) < 0:
        return "CREDIT_BELOW_MINIMUM"
    return None


def _tie_break(a: Json, b: Json) -> int:
    """NEAREST_EXPIRY, SMALLEST_SHORT_DELTA, HIGHEST_NATURAL_CREDIT, LOWEST_CANDIDATE_ID."""
    by_expiry = CalendarDate.parse(a["expiry"]).compare(CalendarDate.parse(b["expiry"]))
    if by_expiry != 0:
        return by_expiry
    by_delta = Dec.parse(a["short_delta"]).abs().compare(Dec.parse(b["short_delta"]).abs())
    if by_delta != 0:
        return by_delta
    na = Price.parse(_obj(a["net_price"])["natural"])
    nb = Price.parse(_obj(b["net_price"])["natural"])
    by_credit = nb.compare(na)
    if by_credit != 0:
        return by_credit
    ia, ib = _text(a["candidate_id"]), _text(b["candidate_id"])
    return -1 if ia < ib else (1 if ia > ib else 0)


def choose(candidate_set: Json, params: Parameters) -> dict[str, object]:
    """The rules twin's choice (§4.5): one candidate by fixed rule, or NO_TRADE."""
    eligible: list[Json] = []
    rejected: list[dict[str, object]] = []
    for raw in _list(candidate_set["candidates"]):
        c = _obj(raw)
        reason = _reject_reason(c, params)
        if reason is None:
            eligible.append(c)
        else:
            rejected.append({"candidate_id": c["candidate_id"], "reason": reason})
    eligible.sort(key=cmp_to_key(_tie_break))
    ids = [_text(c["candidate_id"]) for c in eligible]
    if not ids:
        return {
            "outcome": "NO_TRADE",
            "candidate_id": None,
            "no_trade_reason": "NO_CANDIDATE",
            "eligible": [],
            "rejected": rejected,
        }
    return {
        "outcome": "SELECTED",
        "candidate_id": ids[0],
        "no_trade_reason": None,
        "eligible": ids,
        "rejected": rejected,
    }
