"""What every alpaca-read probe shares (Step 1b item 7). Run by hand only, never by CI (G49).

A probe:

- refuses to run when ``CI`` is set, so no workflow can run it by accident;
- reads the free data account's key pair from the secrets directory as the service does
  (``/run/secrets/alpaca-data-key-id-paper`` and ``alpaca-data-secret-key-paper``, regular
  files of mode 0400; Step 0e), or from ``--secrets <dir>`` with the same rules;
- refuses a live account: it reads the account on Alpaca's paper host first, and keys that
  host does not accept stop it (item 3, AL-30);
- sends through alpaca-read's own GuardedSession, so it reaches only the endpoints the
  service reaches, never the live host and never an order endpoint;
- prints only what is safe to paste into a fact file: shapes, counts, field names, status
  codes and rate-limit headers. Never a key, an account number or a quote value (ALPACA_MSA
  data stays local, G19).
"""

from __future__ import annotations

import argparse
import os
import stat
import sys
from pathlib import Path
from typing import NoReturn

from granivan_broker_alpaca.http import GuardedSession
from granivan_broker_alpaca.service import AlpacaKeys, AlpacaReadService
from granivan_core.broker_services import BROKER_SERVICES
from granivan_core.clock import SYSTEM_CLOCK
from granivan_core.errors import GranivanError
from granivan_core.settings import RUN_SECRETS, read_start_secret

PROCESS = "alpaca-read-paper"
DEADLINE_MS = 10_000


def stop(reason: str) -> NoReturn:
    sys.stderr.write(f"probe refused: {reason}\n")
    raise SystemExit(2)


def arguments(description: str) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--secrets", default=RUN_SECRETS, help="the secrets directory")
    return parser


def keys(secrets: str) -> AlpacaKeys:
    if os.environ.get("CI"):
        stop("CI is set: a probe runs by hand only (G49)")
    root = Path(secrets)
    entry = BROKER_SERVICES[PROCESS]
    values: list[str] = []
    for decl in entry.secrets:
        path = root / decl.name
        try:
            st = os.lstat(path)
        except OSError:
            stop(f"{decl.name} is missing from {root}")
        if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o777 != 0o400:
            stop(f"{decl.name} must be a regular file of mode 0400")
        try:
            values.append(read_start_secret(root, entry.secrets, PROCESS, decl.name))
        except GranivanError as e:
            stop(f"{decl.name}: {e.code}")
    return AlpacaKeys(key_id=values[0], secret_key=values[1])


def paper_service(secrets: str) -> tuple[AlpacaReadService, GuardedSession, AlpacaKeys]:
    """The service over the network, after the account check refused a non-paper account."""
    session = GuardedSession(SYSTEM_CLOCK)
    pair = keys(secrets)
    service = AlpacaReadService(
        keys=pair, clock=SYSTEM_CLOCK, session=session, deadline_ms=DEADLINE_MS
    )
    try:
        service.check_account()
    except GranivanError as e:
        stop(f"the account check failed: {e.code} (a live or unknown key pair is refused)")
    return service, session, pair


def shape(value: object) -> str:
    """A value's JSON type, never the value."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, str) and type(value) is not str:
        return "number"  # exact_json's JsonNumber
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    if isinstance(value, dict):
        return "object"
    return "other"


def mask(text: str) -> str:
    """A string's character classes: A for a letter, 9 for a digit, the rest as written."""
    return "".join("A" if c.isalpha() else "9" if c.isdigit() else c for c in text)


def fraction_digits(instant: str) -> int:
    """How many fraction digits a timestamp carries (nanoseconds are 9)."""
    if "." not in instant:
        return 0
    tail = instant.split(".", 1)[1]
    return len(tail) - len(tail.lstrip("0123456789"))
