"""``python -m granivan_broker_ibkr --process ibkr-read-<binding> --config <path> [--dev]``.

The start of ibkr-read, in this order (G31, G41; Step 1b0 items 4, 9 and 11):

1. ``begin_start``: the arguments, the registered name, then the live brake. A live
   process refuses LIVE_NOT_ENABLED (exit 64) before it reads any file.
2. ``load_settings`` for the binding the name gives: the profile, the ``binding`` key and
   the secrets directory must all agree with it.
3. The paper account id, read from its secret file (``ibkr-account-id-<binding>``). An
   ``account_ref`` that holds it is refused (CONFIG_REFUSED): the alias is answered to
   callers, the id never is.
4. The gateway: connect with the read clientId and run the health check. A gateway that
   does not answer refuses GATEWAY_NOT_STARTED, one that answers but does not serve
   GATEWAY_UNHEALTHY, and one that opens another account BINDING_MISMATCH (exit 65).
5. Serve the six read tools on the TCP transport, one client at a time. If a reconnect
   finds another account, the server is closed and the process exits 65 (item 9).

A refusal is one line on stderr, ``refused <CODE>: <reason>``, and the exit status of
``status_of``. Log lines go to stdout; the account id is known to the logger, so a line
that holds it is redacted, then dropped by the scan.
"""

from __future__ import annotations

import sys
import threading
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import TextIO

from granivan_broker_ibkr.gateway import ConnectionFactory, GatewaySession, TrackingConnection
from granivan_broker_ibkr.health import Health
from granivan_broker_ibkr.pacing import PacingGate
from granivan_broker_ibkr.service import IbkrReadService
from granivan_broker_ibkr.settings import IbkrReadSettings
from granivan_core.broker_services import begin_start, refusal_line, status_of
from granivan_core.clock import SYSTEM_CLOCK, Clock
from granivan_core.errors import GranivanError
from granivan_core.log import Logger, install_stdlib_bridge
from granivan_core.mcp.transport import TcpServer, serve_tcp
from granivan_core.settings import RUN_SECRETS, load_settings, read_start_secret

type Serve = Callable[[IbkrReadService, IbkrReadSettings, Logger, threading.Event], None]


class _LineWriter:
    def __init__(self, stream: TextIO) -> None:
        self._stream = stream

    def write(self, line: str) -> None:
        self._stream.write(line if line.endswith("\n") else line + "\n")
        self._stream.flush()


def serve_forever(
    service: IbkrReadService, settings: IbkrReadSettings, log: Logger, stop: threading.Event
) -> None:
    server = service.server()
    holder: list[TcpServer] = []

    def ready(tcp: TcpServer) -> None:
        holder.append(tcp)
        log.info("ibkr_read.listening", port=tcp.port)
        threading.Thread(target=lambda: (stop.wait(), tcp.close()), daemon=True).start()

    serve_tcp(
        server.handle_line,
        settings.listen.host,
        settings.listen.port,
        on_session=server.new_session,
        ready=ready,
    )


def main(
    argv: Sequence[str],
    *,
    clock: Clock = SYSTEM_CLOCK,
    secrets_root: Path = Path(RUN_SECRETS),
    stdout: TextIO = sys.stdout,
    stderr: TextIO = sys.stderr,
    connection_factory: ConnectionFactory = TrackingConnection,
    serve: Serve = serve_forever,
) -> int:
    stop = threading.Event()
    stopped: list[Health] = []
    session: GatewaySession | None = None
    try:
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
        (account_secret,) = (d.name for d in entry.secrets)
        account_id = read_start_secret(secrets_root, entry.secrets, entry.name, account_secret)
        if account_id.lower() in settings.account_ref.lower():
            raise GranivanError("CONFIG_REFUSED", "account_ref must not hold the account id")
        log = Logger(
            clock=clock,
            sink=_LineWriter(stdout),
            process=entry.name,
            binding=entry.binding,
            level=settings.log_level,
            known_secret_values=(account_id,),
        )
        install_stdlib_bridge(log, level="warn")
        session = GatewaySession(
            host=settings.gateway.host,
            port=settings.gateway.port,
            client_id=settings.client_ids.read,
            expected_account=account_id,
            connect_timeout_ms=settings.gateway.connect_timeout_ms,
            health_deadline_ms=settings.health_deadline_ms,
            connection_factory=connection_factory,
        )

        def on_stop(result: Health) -> None:
            stopped.append(result)
            log.error("ibkr_read.stopped", "BINDING_MISMATCH", reason=result.reason)
            stop.set()

        service = IbkrReadService(
            session=session,
            clock=clock,
            account_id=account_id,
            account_ref=settings.account_ref,
            restart=settings.daily_restart,
            deadline_ms=settings.read_deadline_ms,
            pacing=PacingGate(clock),
            on_stop=on_stop,
        )
        started = service.start()
        if not started.healthy:
            raise started.refusal()
        log.info("ibkr_read.started", tools=6)
        serve(service, settings, log, stop)
        if stopped:
            raise stopped[0].refusal()
    except GranivanError as err:
        stderr.write(refusal_line(err) + "\n")
        stderr.flush()
        return status_of(err.code)
    finally:
        if session is not None:
            session.close()
    return 0
