"""The paper gateway's deploy steps that read ibkr-read's configuration (Step 1b0 items 1,
2, 4 and 5; Step 5a items 3, 4 and 6).

``python -m granivan_broker_ibkr.deploy env --process ibkr-read-<binding> --config <path>``
prints the gateway settings that come from configuration, as ``NAME=value`` lines for
``docker compose --env-file`` (deploy/compose.paper.yml):

- ``IBGW_AUTO_RESTART_TIME``: the daily restart (``daily_restart.time_et``) in IBC's
  ``hh:mm AM/PM`` form. The time is configuration, never a local clock (G3).
- ``IBGW_MASTER_CLIENT_ID``: ``client_ids.master``, so that the reconciler (Step 1e2)
  sees the orders of every clientId.

``python -m granivan_broker_ibkr.deploy check --process ibkr-read-<binding> --config <path>``
runs the health check once after the gateway starts, on ``client_ids.health`` (never an
order clientId), then disconnects. It prints ``healthy`` and exits 0, or a refusal line
(GATEWAY_NOT_STARTED, GATEWAY_UNHEALTHY or BINDING_MISMATCH) and its exit status.

Both start as ibkr-read does: the live brake first (a live name refuses LIVE_NOT_ENABLED
before any file is read), then the configuration and the account id secret file.
"""

from __future__ import annotations

import sys
from collections.abc import Sequence
from pathlib import Path
from typing import TextIO

from granivan_broker_ibkr.gateway import ConnectionFactory, GatewaySession, TrackingConnection
from granivan_broker_ibkr.restart_window import ibc_restart_time
from granivan_broker_ibkr.settings import IbkrReadSettings
from granivan_core.broker_services import BrokerService, begin_start, refusal_line, status_of
from granivan_core.errors import GranivanError
from granivan_core.settings import RUN_SECRETS, load_settings, read_start_secret

USAGE = "usage: env|check --process ibkr-read-<binding> --config <path> [--dev]"


def _load(argv: Sequence[str], secrets_root: Path) -> tuple[BrokerService, IbkrReadSettings]:
    entry, args = begin_start("ibkr-read", argv)
    settings = load_settings(
        IbkrReadSettings,
        config_path=Path(args.config),
        secrets_root=secrets_root,
        declared=entry.secrets,
        binding=entry.binding,
        process=entry.name,
        dev=args.dev,
    )
    return entry, settings


def env_lines(settings: IbkrReadSettings) -> list[str]:
    return [
        f"IBGW_AUTO_RESTART_TIME={ibc_restart_time(settings.daily_restart)}",
        f"IBGW_MASTER_CLIENT_ID={settings.client_ids.master}",
    ]


def main(
    argv: Sequence[str],
    *,
    secrets_root: Path = Path(RUN_SECRETS),
    stdout: TextIO = sys.stdout,
    stderr: TextIO = sys.stderr,
    connection_factory: ConnectionFactory = TrackingConnection,
) -> int:
    if not argv or argv[0] not in ("env", "check"):
        stderr.write(f"refused CONFIG_REFUSED: {USAGE}\n")
        return status_of("CONFIG_REFUSED")
    try:
        entry, settings = _load(argv[1:], secrets_root)
        if argv[0] == "env":
            stdout.write("".join(f"{line}\n" for line in env_lines(settings)))
            return 0
        (name,) = (d.name for d in entry.secrets)
        account_id = read_start_secret(secrets_root, entry.secrets, entry.name, name)
        session = GatewaySession(
            host=settings.gateway.host,
            port=settings.gateway.port,
            client_id=settings.client_ids.health,
            expected_account=account_id,
            connect_timeout_ms=settings.gateway.connect_timeout_ms,
            health_deadline_ms=settings.health_deadline_ms,
            connection_factory=connection_factory,
        )
        try:
            health = session.open()
        finally:
            session.close()
        if not health.healthy:
            raise health.refusal()
    except GranivanError as err:
        stderr.write(refusal_line(err) + "\n")
        return status_of(err.code)
    stdout.write("healthy\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
