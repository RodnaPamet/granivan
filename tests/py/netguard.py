"""G49: tests never reach a broker, a data vendor or a model vendor.

install() replaces socket.getaddrinfo (where every host name is resolved) and
socket.socket.connect / connect_ex (where an address is dialled). A host that is
not loopback, and not named in GRANIVAN_TEST_DB_HOST (the CI database service
Step 0c adds), raises NetworkRefusedError before the original function runs,
so no DNS lookup happens and no packet leaves.
"""

from __future__ import annotations

import os
import socket
from collections.abc import Callable, Mapping
from typing import Any

LOOPBACK = frozenset({"localhost", "127.0.0.1", "::1"})

# The originals, kept in a dict so a test can replace one and prove it is never called.
ORIGINAL: dict[str, Callable[..., Any]] = {}


class NetworkRefusedError(ConnectionRefusedError):
    def __init__(self, host: str) -> None:
        super().__init__(f"G49: the test network guard refused an outbound connection to {host}")
        self.host = host


def allowed_hosts(env: Mapping[str, str] | None = None) -> frozenset[str]:
    source = os.environ if env is None else env
    extra = {h.strip() for h in source.get("GRANIVAN_TEST_DB_HOST", "").split(",") if h.strip()}
    return LOOPBACK | extra


def _check(host: object, allowed: frozenset[str]) -> None:
    if host is None:
        return
    name = host.decode() if isinstance(host, bytes) else str(host)
    if name not in allowed:
        raise NetworkRefusedError(name)


def install(env: Mapping[str, str] | None = None) -> None:
    if ORIGINAL:
        return
    allowed = allowed_hosts(env)
    ORIGINAL["getaddrinfo"] = socket.getaddrinfo
    ORIGINAL["connect"] = socket.socket.connect
    ORIGINAL["connect_ex"] = socket.socket.connect_ex

    def guarded_getaddrinfo(host: object, *args: Any, **kwargs: Any) -> Any:
        _check(host, allowed)
        return ORIGINAL["getaddrinfo"](host, *args, **kwargs)

    def guarded_connect(self: socket.socket, address: Any) -> Any:
        if self.family != socket.AF_UNIX:
            _check(address[0], allowed)
        return ORIGINAL["connect"](self, address)

    def guarded_connect_ex(self: socket.socket, address: Any) -> Any:
        if self.family != socket.AF_UNIX:
            _check(address[0], allowed)
        return ORIGINAL["connect_ex"](self, address)

    socket.getaddrinfo = guarded_getaddrinfo
    socket.socket.connect = guarded_connect  # type: ignore[method-assign]
    socket.socket.connect_ex = guarded_connect_ex  # type: ignore[method-assign]
