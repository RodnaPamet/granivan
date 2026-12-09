"""The Python network guard refuses a vendor host before any DNS lookup (G49)."""

import socket
from unittest import mock

import netguard
import pytest


def test_a_vendor_host_is_refused_by_the_guard_before_any_lookup() -> None:
    lookup = mock.Mock(name="original getaddrinfo")
    with mock.patch.dict(netguard.ORIGINAL, {"getaddrinfo": lookup}):
        with pytest.raises(netguard.NetworkRefusedError) as raised:
            socket.create_connection(("api.alpaca.markets", 443), timeout=1)
    assert raised.value.host == "api.alpaca.markets"
    lookup.assert_not_called()


def test_dialling_a_public_address_is_refused_before_the_original_connect() -> None:
    dial = mock.Mock(name="original connect")
    with mock.patch.dict(netguard.ORIGINAL, {"connect": dial}):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            with pytest.raises(netguard.NetworkRefusedError):
                sock.connect(("93.184.216.34", 443))
    dial.assert_not_called()


def test_loopback_is_allowed_through() -> None:
    assert socket.getaddrinfo("localhost", 80)


def test_the_ci_database_host_is_allowed_only_when_named() -> None:
    assert "db" not in netguard.allowed_hosts({})
    assert "db" in netguard.allowed_hosts({"GRANIVAN_TEST_DB_HOST": "db"})
