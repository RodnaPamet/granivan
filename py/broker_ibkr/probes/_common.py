"""What every ibkr-read probe shares (Step 1b0 items 2, 3 and 14). Run by hand only, never
by CI (G49).

A probe:

- refuses to run when ``CI`` or ``GITHUB_ACTIONS`` is set, so no workflow can run it by
  accident;
- starts as ibkr-read-paper does: the live brake first (only the paper process name is
  accepted), then ibkr-read-paper's configuration (``--config``, by default
  ``/etc/granivan/ibkr-read-paper.yaml``) and the paper account id from the secrets
  directory (``/run/secrets/ibkr-account-id-paper``, a regular file of mode 0400; or
  ``--secrets <dir>`` with the same rules);
- reaches IBKR only through the running ibgw-paper gateway, which holds the paper login
  (the password file ``ibkr-password-paper`` is mounted into the gateway alone; a probe
  never reads it, and no probe takes a password or a username as an argument);
- runs the health check on every connection it opens and stops unless the gateway opened
  exactly the configured paper account;
- prints only what is safe to paste into a fact file: codes, counts, market data types,
  yes or no. Never a password, an account id (the configured one is printed as
  ``<paper-account>``, any other account-shaped token as its character classes) or an
  IBKR price (IBKR data stays local, D39, G19). Every line also passes the egress scanner
  (granivan_core.egress_scan); a line it flags is withheld.
"""

from __future__ import annotations

import argparse
import os
import re
import stat
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Final, NoReturn

from ib_async import IB, StartupFetchNONE

from granivan_broker_ibkr import health
from granivan_broker_ibkr.settings import IbkrReadSettings
from granivan_core.broker_services import begin_start
from granivan_core.egress_scan import scan
from granivan_core.errors import GranivanError
from granivan_core.settings import RUN_SECRETS, load_settings, read_start_secret

PROCESS: Final = "ibkr-read-paper"
DEFAULT_CONFIG: Final = "/etc/granivan/ibkr-read-paper.yaml"
CONNECT_TIMEOUT_S: Final = 10
HEALTH_DEADLINE_S: Final = 5
ACCOUNT_PLACEHOLDER: Final = "<paper-account>"
ACCOUNT_SHAPED: Final = re.compile(r"\b[A-Z]{1,4}[0-9]{5,12}\b")


def stop(reason: str) -> NoReturn:
    sys.stderr.write(f"probe refused: {reason}\n")
    raise SystemExit(2)


def refuse_ci() -> None:
    for name in ("CI", "GITHUB_ACTIONS"):
        if os.environ.get(name):
            stop(f"{name} is set: a probe runs by hand only (G49)")


def arguments(description: str) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--secrets", default=RUN_SECRETS, help="the secrets directory")
    parser.add_argument("--config", default=DEFAULT_CONFIG, help="ibkr-read-paper's configuration")
    return parser


@dataclass(frozen=True, slots=True)
class Paper:
    """ibkr-read-paper's configuration and the configured paper account id."""

    settings: IbkrReadSettings
    account: str

    @property
    def configured_client_ids(self) -> frozenset[int]:
        ids = self.settings.client_ids
        return frozenset({ids.read, ids.orders, ids.health, ids.master})


def paper(secrets: str, config: str) -> Paper:
    """The configuration and the account id, read as ibkr-read-paper reads them."""
    refuse_ci()
    root = Path(secrets)
    try:
        entry, args = begin_start("ibkr-read", ["--process", PROCESS, "--config", config])
        settings = load_settings(
            IbkrReadSettings,
            config_path=Path(args.config),
            secrets_root=root,
            declared=entry.secrets,
            binding=entry.binding,
            process=entry.name,
            dev=False,
        )
    except GranivanError as e:
        stop(f"ibkr-read-paper's configuration was refused: {e.code}")
    (decl,) = entry.secrets
    try:
        st = os.lstat(root / decl.name)
    except OSError:
        stop(f"{decl.name} is missing from {root}")
    if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o777 != 0o400:
        stop(f"{decl.name} must be a regular file of mode 0400")
    try:
        account = read_start_secret(root, entry.secrets, entry.name, decl.name)
    except GranivanError as e:
        stop(f"{decl.name}: {e.code}")
    return Paper(settings=settings, account=account)


def probe_client_id(p: Paper, client_id: int) -> int:
    """A clientId of the probe's own: never one ibkr-read's configuration gives a role."""
    if client_id in p.configured_client_ids or client_id < 0:
        stop(f"clientId {client_id} belongs to a configured role; give the probe its own")
    return client_id


async def connect(p: Paper, client_id: int, *, readonly: bool = True) -> IB:
    """An API connection to ibgw-paper that passed the health check, or a stop."""
    ib = IB()
    ib.RaiseRequestErrors = True
    try:
        await ib.connectAsync(
            p.settings.gateway.host,
            p.settings.gateway.port,
            clientId=client_id,
            timeout=CONNECT_TIMEOUT_S,
            readonly=readonly,
            fetchFields=StartupFetchNONE,
        )
    except (TimeoutError, ConnectionError, OSError) as e:
        ib.disconnect()
        stop(f"clientId {client_id} could not connect: {type(e).__name__}")
    h = await health.check(ib, expected_account=p.account, deadline_s=HEALTH_DEADLINE_S)
    if not h.healthy:
        ib.disconnect()
        stop(f"the health check refused clientId {client_id}: {h.state} ({h.reason})")
    return ib


def mask(text: str) -> str:
    """A string's character classes: A for a letter, 9 for a digit, the rest as written."""
    return "".join("A" if c.isalpha() else "9" if c.isdigit() else c for c in text)


def safe(text: str, account: str) -> str:
    """``text`` with the configured account replaced and any account-shaped token masked;
    a line the egress scanner still flags is withheld."""
    out = text.replace(account, ACCOUNT_PLACEHOLDER) if account else text
    out = ACCOUNT_SHAPED.sub(lambda m: mask(m.group(0)), out)
    hits = scan(out)
    return f"[line withheld: the egress scanner flagged {', '.join(hits)}]" if hits else out


class Output:
    """Every line a probe prints, made safe first."""

    def __init__(self, account: str) -> None:
        self._account = account

    def say(self, text: str) -> None:
        print(safe(text, self._account))
