"""The VENUE zone's allowlist block of alpaca-read-paper is the service's own host list
(Step 1b item 5; G29), until Step 7b's proxy reads it."""

from __future__ import annotations

from pathlib import Path

import yaml

from granivan_broker_alpaca.endpoints import ALLOWED_HOSTS, ENDPOINTS, HTTPS_PORT

ROOT = Path(__file__).resolve().parents[3]
VENUE = ROOT / "deploy" / "egress" / "venue.yaml"


def test_the_paper_block_is_the_service_host_list_on_443() -> None:
    doc = yaml.safe_load(VENUE.read_text("utf-8"))
    assert doc["alpaca-read-paper"] == [f"{h}:{HTTPS_PORT}" for h in ALLOWED_HOSTS]
    assert doc["alpaca-read-live"] == []
    assert {e.host for e in ENDPOINTS} == set(ALLOWED_HOSTS)
    assert "api.alpaca.markets" not in ALLOWED_HOSTS
