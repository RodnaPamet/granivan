"""alpaca-read: the broker contract's market-data tools over Alpaca's free plan (Step 1b).

Three tools and nothing else (OD-98): ``get_option_chain``, ``get_quotes`` and
``get_market_hours``. The server is built with ``broker_server`` from exactly those
handlers, so ``tools/list`` names no account, position, order or activity tool, and a call
of one is -32602 (unknown tool).

Each tool call is one ``GuardedSession.call``: its own deadline and request budget, no
request twice (no retry, G7). Every failure of the read (a timeout, a refused or failed
request, a status other than 200, a body out of shape) is BROKER_CALL_FAILED with fixed
text; an empty list is answered only when Alpaca answered one (G18). No value from a
response (a key, an account field, a price) is ever put in an error or a log line.

Every record says where it came from (G17, G19; §4.3): ``src`` alpaca, ``feed``
alpaca_indicative (options, AL-25) or alpaca_iex (the underlying), ``licence``
ALPACA_MSA, ``quality`` indicative and ``plumbing_only`` true (DV-13: a free-plan quote
is never ``ok``), the event time Alpaca stamped (``quote_time``, truncated to the
microsecond) and the receipt time, one reading of the injected clock taken when the last
answer of the call came in (it is also the answer's ``as_of``). A requested contract or
symbol Alpaca had no quote for is a row of quality ``unavailable`` with nulls.

``check_account`` is the start's one read of the account the keys open (item 3): a GET of
``/v2/account`` on the paper host, which answers only a paper account's keys (AL-30). A 401
or 403 there is BINDING_MISMATCH: the keys are not a paper account's, and the service does
not start. Nothing of the account's body is kept or logged.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from contextlib import AbstractContextManager
from dataclasses import dataclass
from typing import Final, NoReturn, cast

from alpaca.common.exceptions import APIError
from pydantic import BaseModel

from granivan_broker_alpaca.contract_specs import (
    CONTRACT_SPECS,
    ContractSpec,
    contract_from_symbol,
    symbol_of,
)
from granivan_broker_alpaca.endpoints import MARKET_HOURS_MARKET
from granivan_broker_alpaca.exact_json import to_dec, to_whole
from granivan_broker_alpaca.http import GuardedSession
from granivan_broker_alpaca.rest import DATA_BASE_URL, PAPER_TRADING_BASE_URL, AlpacaRest
from granivan_core.clock import Clock
from granivan_core.contract_id import ContractId, ContractIdError
from granivan_core.errors import GranivanError
from granivan_core.generated.broker_get_market_hours_input import GetMarketHoursInput
from granivan_core.generated.broker_get_option_chain_input import GetOptionChainInput
from granivan_core.generated.broker_get_quotes_input import GetQuotesInput
from granivan_core.instant import CalendarDate, Instant
from granivan_core.mcp.broker import broker_server
from granivan_core.mcp.errors import ToolFailure
from granivan_core.mcp.server import JsonObject, McpServer, ToolAnswer, ToolHandler

SERVICE_VERSION: Final = "1b.0"
BROKER: Final = "alpaca"
LICENCE: Final = "ALPACA_MSA"
OPTION_FEED: Final = "alpaca_indicative"
UNDERLYING_FEED: Final = "alpaca_iex"
CURRENCY: Final = "USD"
# Alpaca's own feed names, sent on every data request (AL-25: the free plan's feeds).
ALPACA_OPTION_FEED: Final = "indicative"
ALPACA_STOCK_FEED: Final = "iex"

CHAIN_PAGE_LIMIT: Final = 1000  # Alpaca's maximum page (option_snapshot_limit)
CHAIN_MAX_PAGES: Final = 3
CHAIN_MAX_ENTRIES: Final = 2000  # the contract's bound on a chain answer
QUOTES_MAX_REQUESTS: Final = 2  # one for the options, one for the underlyings
MARKET_HOURS_MAX_REQUESTS: Final = 1
ACCOUNT_MAX_REQUESTS: Final = 1
_UNAUTHORISED: Final = frozenset({401, 403})

TOOLS: Final[tuple[str, ...]] = ("get_option_chain", "get_quotes", "get_market_hours")


class ShapeError(ValueError):
    """An answer from Alpaca that is not in the shape its documentation states."""


# Everything a read can raise: requests' errors and the session's refusals are OSError,
# alpaca-py's is APIError, a body out of shape is a ValueError (ShapeError, ExactJsonError,
# SymbolRefusedError, TimeError, DecimalError).
_READ_ERRORS: Final = (OSError, APIError, ValueError)


@dataclass(frozen=True)
class AlpacaKeys:
    key_id: str
    secret_key: str


def _obj(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ShapeError("an object was expected")
    return cast(dict[str, object], value)


def _opt_obj(value: object) -> dict[str, object] | None:
    return None if value is None else _obj(value)


def _price(value: object) -> str | None:
    """A price; Alpaca's 0 means there is none (no bid, or no ask)."""
    if value is None:
        return None
    d = to_dec(value)
    if d.sign() < 0:
        raise ShapeError("a negative price")
    if d.is_zero():
        return None
    return d.to_fixed(max(2, d.fraction_digits()))


def _size(value: object) -> str | None:
    return None if value is None else str(to_whole(value))


def _decimal(value: object) -> str | None:
    return None if value is None else to_dec(value).to_string()


def _event_time(value: object) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ShapeError("a time was expected")
    return Instant.parse_rfc3339(value, sub_micro="TRUNCATE").to_canonical()


def _quote_fields(quote: dict[str, object] | None) -> JsonObject:
    if quote is None:
        return {"bid": None, "ask": None, "bid_size": None, "ask_size": None, "quote_time": None}
    bid, ask = _price(quote.get("bp")), _price(quote.get("ap"))
    return {
        "bid": bid,
        "ask": ask,
        "bid_size": None if bid is None else _size(quote.get("bs")),
        "ask_size": None if ask is None else _size(quote.get("as")),
        "quote_time": _event_time(quote.get("t")),
    }


def _tags(feed: str, quality: str, receipt: Instant) -> JsonObject:
    return {
        "src": BROKER,
        "feed": feed,
        "licence": LICENCE,
        "quality": quality,
        "plumbing_only": True,
        "receipt_time": receipt.to_canonical(),
    }


def _call_failed(tool: str) -> NoReturn:
    raise ToolFailure("BROKER_CALL_FAILED", f"alpaca-read could not read {tool}")


def _request_invalid(detail: str) -> NoReturn:
    raise ToolFailure("BROKER_REQUEST_INVALID", detail)


class AlpacaReadService:
    """The three market-data tools over one guarded session."""

    def __init__(
        self,
        *,
        keys: AlpacaKeys,
        clock: Clock,
        session: GuardedSession,
        deadline_ms: int,
    ) -> None:
        self._clock = clock
        self._session = session
        self._deadline_ms = deadline_ms
        self._options = AlpacaRest(
            base_url=DATA_BASE_URL,
            api_version="v1beta1",
            key_id=keys.key_id,
            secret_key=keys.secret_key,
            session=session,
        )
        self._stocks = AlpacaRest(
            base_url=DATA_BASE_URL,
            api_version="v2",
            key_id=keys.key_id,
            secret_key=keys.secret_key,
            session=session,
        )
        self._trading = AlpacaRest(
            base_url=PAPER_TRADING_BASE_URL,
            api_version="v2",
            key_id=keys.key_id,
            secret_key=keys.secret_key,
            session=session,
        )
        self._calendar = AlpacaRest(
            base_url=PAPER_TRADING_BASE_URL,
            api_version="v3",
            key_id=keys.key_id,
            secret_key=keys.secret_key,
            session=session,
        )

    @property
    def clients(self) -> tuple[AlpacaRest, ...]:
        return (self._options, self._stocks, self._trading, self._calendar)

    def handlers(self) -> Mapping[str, ToolHandler]:
        return {
            "get_option_chain": self._guarded("get_option_chain", self._option_chain),
            "get_quotes": self._guarded("get_quotes", self._quotes),
            "get_market_hours": self._guarded("get_market_hours", self._market_hours),
        }

    def server(self) -> McpServer:
        return broker_server(name="alpaca-read", version=SERVICE_VERSION, handlers=self.handlers())

    # ---- start --------------------------------------------------------------------------

    def check_account(self) -> None:
        """Read the account the keys open, once, on the paper host (item 3; G41)."""
        status: int | None = None
        failed = False
        body: object = None
        try:
            with self._session.call(
                deadline_ms=self._deadline_ms, max_requests=ACCOUNT_MAX_REQUESTS
            ):
                body = self._trading.get_json("/account", {})
        except APIError as e:
            status = cast(int | None, e.status_code)  # pyright: ignore[reportUnknownMemberType]
            failed = True
        except _READ_ERRORS:
            failed = True
        if status in _UNAUTHORISED:
            raise GranivanError(
                "BINDING_MISMATCH", "the keys do not open an account on Alpaca's paper host"
            )
        if failed or not isinstance(body, dict):
            raise GranivanError("BROKER_CALL_FAILED", "the account the keys open could not be read")

    # ---- tools --------------------------------------------------------------------------

    def _guarded(self, tool: str, read: Callable[[BaseModel], JsonObject]) -> ToolHandler:
        def handler(args: BaseModel) -> ToolAnswer:
            answer: JsonObject | None = None
            try:
                answer = read(args)
            except _READ_ERRORS:
                answer = None
            if answer is None:
                _call_failed(tool)
            return answer

        return handler

    def _call(self, max_requests: int) -> AbstractContextManager[None]:
        return self._session.call(deadline_ms=self._deadline_ms, max_requests=max_requests)

    def _option_chain(self, args: BaseModel) -> JsonObject:
        a = cast(GetOptionChainInput, args)
        spec = CONTRACT_SPECS.get(a.underlying)
        if spec is None:
            _request_invalid("alpaca-read serves no contract table for this underlying")
        CalendarDate.parse(a.expiry)
        snapshots: dict[str, object] = {}
        with self._call(CHAIN_MAX_PAGES):
            token: str | None = None
            while True:
                params = {
                    "feed": ALPACA_OPTION_FEED,
                    "expiration_date": a.expiry,
                    "root_symbol": spec.root,
                    "limit": str(CHAIN_PAGE_LIMIT),
                }
                if token is not None:
                    params["page_token"] = token
                page = _obj(self._options.get_json(f"/options/snapshots/{spec.underlying}", params))
                for symbol, snap in _obj(page.get("snapshots")).items():
                    if symbol in snapshots:
                        raise ShapeError("a symbol on two pages")
                    snapshots[symbol] = snap
                if len(snapshots) > CHAIN_MAX_ENTRIES:
                    raise ShapeError("more entries than a chain answer holds")
                next_token = page.get("next_page_token")
                if next_token is None:
                    break
                if not isinstance(next_token, str) or next_token == "":
                    raise ShapeError("a page token was expected")
                token = next_token
        receipt = self._clock.now()
        entries = [
            self._chain_entry(spec, a.expiry, symbol, _obj(snapshots[symbol]), receipt)
            for symbol in sorted(snapshots)
        ]
        return {
            "broker": BROKER,
            "as_of": receipt.to_canonical(),
            "underlying": a.underlying,
            "expiry": a.expiry,
            "entries": cast(list[object], entries),
        }

    def _chain_entry(
        self, spec: ContractSpec, expiry: str, symbol: str, snap: dict[str, object], at: Instant
    ) -> JsonObject:
        contract = contract_from_symbol(spec, symbol)
        if str(contract.expiry) != expiry:
            raise ShapeError("a chain row of another expiry")
        quote = _quote_fields(_opt_obj(snap.get("latestQuote")))
        greeks = _opt_obj(snap.get("greeks"))
        return {
            "contract": contract.to_canonical(),
            "currency": CURRENCY,
            **quote,
            **_tags(OPTION_FEED, "indicative", at),
            "delta": None if greeks is None else _decimal(greeks.get("delta")),
            "implied_volatility": _decimal(snap.get("impliedVolatility")),
        }

    def _quotes(self, args: BaseModel) -> JsonObject:
        a = cast(GetQuotesInput, args)
        contracts: list[tuple[ContractId, str]] = []
        for form in a.contracts:
            try:
                cid = ContractId.parse(form.model_dump(mode="json"))
            except ContractIdError:
                _request_invalid("a contract of get_quotes is not a valid ContractId")
            symbol = symbol_of(cid)
            if symbol is None:
                _request_invalid("a contract outside alpaca-read's contract table")
            if all(s != symbol for _c, s in contracts):
                contracts.append((cid, symbol))
        symbols: list[str] = []
        for u in a.underlyings:
            if u.root not in CONTRACT_SPECS:
                _request_invalid("an underlying outside alpaca-read's contract table")
            if u.root not in symbols:
                symbols.append(u.root)
        option_rows: dict[str, object] = {}
        stock_rows: dict[str, object] = {}
        with self._call(QUOTES_MAX_REQUESTS):
            if contracts:
                body = _obj(
                    self._options.get_json(
                        "/options/quotes/latest",
                        {"symbols": ",".join(s for _c, s in contracts), "feed": ALPACA_OPTION_FEED},
                    )
                )
                option_rows = _obj(body.get("quotes"))
            if symbols:
                body = _obj(
                    self._stocks.get_json(
                        "/stocks/quotes/latest",
                        {"symbols": ",".join(symbols), "feed": ALPACA_STOCK_FEED},
                    )
                )
                if body.get("currency", CURRENCY) != CURRENCY:
                    raise ShapeError("quotes in another currency")
                stock_rows = _obj(body.get("quotes"))
        receipt = self._clock.now()
        if not set(option_rows) <= {s for _c, s in contracts} or not set(stock_rows) <= set(
            symbols
        ):
            raise ShapeError("a quote nobody asked for")
        options: list[object] = []
        for cid, symbol in contracts:
            row = _opt_obj(option_rows.get(symbol))
            contract = cid.to_canonical()
            # The contract as asked for, with Alpaca's own id beside the caller's.
            contract["broker_ids"] = dict(sorted({**cid.broker_ids, "alpaca": symbol}.items()))
            options.append(
                {
                    "contract": contract,
                    "currency": CURRENCY,
                    **_quote_fields(row),
                    **_tags(OPTION_FEED, "indicative" if row else "unavailable", receipt),
                }
            )
        unders: list[object] = []
        for symbol in symbols:
            row = _opt_obj(stock_rows.get(symbol))
            unders.append(
                {
                    "symbol": symbol,
                    "currency": CURRENCY,
                    **_quote_fields(row),
                    **_tags(UNDERLYING_FEED, "indicative" if row else "unavailable", receipt),
                }
            )
        return {
            "broker": BROKER,
            "as_of": receipt.to_canonical(),
            "option_quotes": options,
            "underlying_quotes": unders,
        }

    def _market_hours(self, args: BaseModel) -> JsonObject:
        a = cast(GetMarketHoursInput, args)
        CalendarDate.parse(a.date)
        with self._call(MARKET_HOURS_MAX_REQUESTS):
            body = _obj(
                self._calendar.get_json(
                    f"/calendar/{MARKET_HOURS_MARKET}", {"start": a.date, "end": a.date}
                )
            )
        receipt = self._clock.now()
        days = body.get("calendar")
        if not isinstance(days, list):
            raise ShapeError("a calendar list was expected")
        rows = [_obj(d) for d in cast(list[object], days)]
        if len(rows) > 1:
            raise ShapeError("more than one day for one date")
        open_at: str | None = None
        close_at: str | None = None
        if rows:
            day = rows[0]
            if day.get("date") != a.date:
                raise ShapeError("a calendar day of another date")
            open_at = _event_time(day.get("core_start"))
            close_at = _event_time(day.get("core_end"))
            if open_at is None or close_at is None or open_at >= close_at:
                raise ShapeError("a trading day without its core session")
        return {
            "broker": BROKER,
            "as_of": receipt.to_canonical(),
            "date": a.date,
            "is_open": bool(rows),
            "open": open_at,
            "close": close_at,
            "src": BROKER,
            "licence": LICENCE,
            "receipt_time": receipt.to_canonical(),
        }
