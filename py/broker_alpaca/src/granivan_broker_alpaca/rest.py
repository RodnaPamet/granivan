"""alpaca-py's REST client with its retry loop turned off (Step 1b item 2; G7).

alpaca-py 0.45.0, pinned exactly (pyproject.toml), retries a request that answered 429 or
504 three times after a three-second sleep (``alpaca/common/rest.py``,
``RESTClient._request``). Passing ``retry_attempts=0`` does not stop it: the constructor
reads 0 as "not given" (``if retry_attempts and retry_attempts > 0``) and keeps the
default of 3, and the public clients (TradingClient, the historical data clients) take no
``retry_attempts`` at all. tests/test_rest.py proves both on the library as pinned.

So alpaca-read builds ``RESTClient`` itself, once per base URL, and after the library's
constructor sets ``_retry`` to 0 and ``_retry_codes`` to none, so ``_one_request`` raises
``APIError`` on the first 429. ``GuardedSession`` stands behind it as the second wall: a
retry is the same request twice in one call, and it refuses that before sending.

Only ``get`` is used. The library's post, put, patch and delete are reachable on the class,
so they are overridden here to refuse; the endpoint table refuses them as well.
"""

from __future__ import annotations

from typing import Final, NoReturn, cast, override

from alpaca.common.rest import RESTClient

from granivan_broker_alpaca.endpoints import DATA_HOST, PAPER_TRADING_HOST
from granivan_broker_alpaca.http import EgressRefusedError, GuardedSession

DATA_BASE_URL: Final = f"https://{DATA_HOST}"
PAPER_TRADING_BASE_URL: Final = f"https://{PAPER_TRADING_HOST}"


class AlpacaRest(RESTClient):
    """One base URL and API version of Alpaca, sending through ``session``, never retrying."""

    def __init__(
        self,
        *,
        base_url: str,
        api_version: str,
        key_id: str,
        secret_key: str,
        session: GuardedSession,
    ) -> None:
        super().__init__(
            base_url=base_url,
            api_key=key_id,
            secret_key=secret_key,
            api_version=api_version,
            raw_data=True,
            retry_attempts=0,
        )
        # The library's constructor kept its default of 3 for retry_attempts=0 (above).
        self._retry = 0
        self._retry_codes = []
        self._session = session

    @property
    def retry_attempts(self) -> int:
        return self._retry

    def get_json(self, path: str, params: dict[str, str]) -> object:
        """One GET of ``path`` under this client's base URL and version: the body as
        ``exact_json`` reads it (numbers as their text), or None for an empty body."""
        return cast(object, self.get(path, dict(params)))  # pyright: ignore[reportUnknownMemberType]

    @override
    def post(self, path: str, data: object = None) -> NoReturn:  # type: ignore[override]
        raise EgressRefusedError("alpaca-read sends GET only")

    @override
    def put(self, path: str, data: object = None) -> NoReturn:  # type: ignore[override]
        raise EgressRefusedError("alpaca-read sends GET only")

    @override
    def patch(self, path: str, data: object = None) -> NoReturn:  # type: ignore[override]
        raise EgressRefusedError("alpaca-read sends GET only")

    @override
    def delete(self, path: str, data: object = None) -> NoReturn:  # type: ignore[override]
        raise EgressRefusedError("alpaca-read sends GET only")
