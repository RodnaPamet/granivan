"""ibkr-orders' one client (Step 1b2 item 2; §3.2, §3.5, §6.4.1).

The order service accepts exactly one client connection, authenticated as the Executor.
The TCP transport already serves one connection at a time and closes a second one
unanswered (``serve_tcp``, Step 1a2); this gate adds the authentication:

- A connection's first message must be ``initialize`` whose ``params._meta`` carries the
  client token under ``granivan/client_token`` (``CLIENT_TOKEN_META``), equal, compared in
  constant time, to the token in the secret file ``ibkr-orders-client-token-<binding>``,
  which only this service and executor-<binding> declare. The token is then removed from
  the message before the MCP server sees it.
- Any other first message (a call before initialize, an initialize without the token or
  with another, a line that is not JSON) drops the connection unanswered
  (``DropConnectionError``) and is logged with a fixed reason, never with what was sent.
- A connection that sends nothing within ``client_first_line_ms`` is closed by the
  transport, so a silent connection cannot hold the one client slot.

The Executor does not exist yet (Step 1e): the tests use a throwaway token.
"""

from __future__ import annotations

import hmac
import json
from collections.abc import Callable
from typing import cast

from granivan_core.mcp.client import CLIENT_TOKEN_META
from granivan_core.mcp.server import JsonObject, McpServer
from granivan_core.mcp.transport import DropConnectionError

type OnRefused = Callable[[str], None]


class ClientGate:
    """The line handler of ibkr-orders: one authenticated client, then the MCP server."""

    def __init__(self, server: McpServer, token: str, *, on_refused: OnRefused) -> None:
        if not token:
            raise ValueError("an empty client token")
        self._server = server
        self._token = token.encode("utf-8")
        self._on_refused = on_refused
        self._authenticated = False
        self.refused = 0

    def new_session(self) -> None:
        """A new connection: it authenticates again, and initializes again."""
        self._authenticated = False
        self._server.new_session()

    def second_connection(self) -> None:
        """The transport closed a second connection unanswered while one was served."""
        self._refuse("a second connection while a client is served")

    def _refuse(self, reason: str) -> None:
        self.refused += 1
        self._on_refused(reason)

    def _drop(self, reason: str) -> DropConnectionError:
        self._refuse(reason)
        return DropConnectionError(reason)

    def handle_line(self, line: bytes) -> list[bytes]:
        if self._authenticated:
            return self._server.handle_line(line)
        try:
            message = json.loads(line)
        except (ValueError, UnicodeDecodeError):
            raise self._drop("a first line that is not JSON") from None
        if not isinstance(message, dict):
            raise self._drop("a first message that is not an object")
        msg = cast(JsonObject, message)
        params = msg.get("params")
        if msg.get("method") != "initialize" or "id" not in msg or not isinstance(params, dict):
            raise self._drop("a first message that is not initialize")
        p = cast(JsonObject, params)
        meta = p.pop("_meta", None)
        token = cast(JsonObject, meta).get(CLIENT_TOKEN_META) if isinstance(meta, dict) else None
        if not isinstance(token, str):
            raise self._drop("an initialize without the client token")
        if not hmac.compare_digest(token.encode("utf-8"), self._token):
            raise self._drop("an initialize with another client token")
        self._authenticated = True
        return self._server.handle_line(json.dumps(msg).encode("utf-8") + b"\n")
