"""``python -m granivan_broker_ibkr --process ibkr-orders-<binding> --config <path> [--dev]``.

The start of ibkr-orders (Step 1b2), in this order (G31, G41):

1. ``begin_start``: the arguments, the registered name, then the live brake. A live
   process refuses LIVE_NOT_ENABLED (exit 64) before it reads any file.
2. ``load_settings`` for the binding the name gives (profile, ``binding`` and the secrets
   directory agree with it).
3. The combination limit's sign convention: until probe (a)'s fact file is recorded
   (``bag.SIGN_FACT``), the paper binding refuses CONFIG_REFUSED (item 3: never assumed).
4. The paper account id (``ibkr-account-id-<binding>``) and the client token
   (``ibkr-orders-client-token-<binding>``), read from their secret files. An
   ``account_ref`` that holds the id is refused; a token shorter than 32 characters is
   refused (SECRET_FILE_INVALID). Both are known to the logger, so a line holding either is
   redacted, then dropped by the scan.
5. The gateway: connect read-write on ``client_ids.orders`` and run the health check
   (GATEWAY_NOT_STARTED, GATEWAY_UNHEALTHY, BINDING_MISMATCH refuse the start).
6. Serve the tool table on the TCP transport behind the client gate: one connection at a
   time, authenticated by the token; a second connection, or one without the token, is
   dropped and logged. If a reconnect finds another account, the process exits 65.
"""

from __future__ import annotations

import sys
import threading
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Final, TextIO

from granivan_broker_ibkr.bag import SIGN_FACT
from granivan_broker_ibkr.client_gate import ClientGate
from granivan_broker_ibkr.gateway import ConnectionFactory, GatewaySession, TrackingConnection
from granivan_broker_ibkr.health import Health
from granivan_broker_ibkr.main import LineWriter
from granivan_broker_ibkr.orders import ORDER_TOOLS, IbkrOrdersService
from granivan_broker_ibkr.pacing import PacingGate
from granivan_broker_ibkr.settings import IbkrOrdersSettings
from granivan_core.broker_services import begin_start, refusal_line, status_of
from granivan_core.clock import SYSTEM_CLOCK, Clock
from granivan_core.errors import GranivanError
from granivan_core.log import Logger, install_stdlib_bridge
from granivan_core.mcp.transport import TcpServer, serve_tcp
from granivan_core.settings import RUN_SECRETS, load_settings, read_start_secret

MIN_TOKEN_CHARS: Final = 32

type Serve = Callable[[ClientGate, IbkrOrdersSettings, Logger, threading.Event], None]


def serve_forever(
    gate: ClientGate, settings: IbkrOrdersSettings, log: Logger, stop: threading.Event
) -> None:
    def ready(tcp: TcpServer) -> None:
        log.info("ibkr_orders.listening", port=tcp.port)
        threading.Thread(target=lambda: (stop.wait(), tcp.close()), daemon=True).start()

    serve_tcp(
        gate.handle_line,
        settings.listen.host,
        settings.listen.port,
        on_session=gate.new_session,
        ready=ready,
        on_refused=gate.second_connection,
        first_line_timeout_ms=settings.client_first_line_ms,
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
    sign_fact: str | None = SIGN_FACT,
) -> int:
    stop = threading.Event()
    stopped: list[Health] = []
    session: GatewaySession | None = None
    try:
        entry, args = begin_start("ibkr-orders", argv)
        settings = load_settings(
            IbkrOrdersSettings,
            config_path=Path(args.config),
            secrets_root=secrets_root,
            declared=entry.secrets,
            binding=entry.binding,
            process=entry.name,
            dev=args.dev,
        )
        if sign_fact is None:
            raise GranivanError(
                "CONFIG_REFUSED",
                "the combination limit's sign convention is not recorded yet "
                "(probe (a), py/broker_ibkr/probes/combo_price_sign.py)",
            )
        account_secret, token_secret = (d.name for d in entry.secrets)
        account_id = read_start_secret(secrets_root, entry.secrets, entry.name, account_secret)
        token = read_start_secret(secrets_root, entry.secrets, entry.name, token_secret)
        if account_id.lower() in settings.account_ref.lower():
            raise GranivanError("CONFIG_REFUSED", "account_ref must not hold the account id")
        if len(token) < MIN_TOKEN_CHARS:
            raise GranivanError(
                "SECRET_FILE_INVALID",
                f"{token_secret} is shorter than {MIN_TOKEN_CHARS} characters",
            )
        log = Logger(
            clock=clock,
            sink=LineWriter(stdout),
            process=entry.name,
            binding=entry.binding,
            level=settings.log_level,
            known_secret_values=(account_id, token),
        )
        install_stdlib_bridge(log, level="warn")
        session = GatewaySession(
            host=settings.gateway.host,
            port=settings.gateway.port,
            client_id=settings.client_ids.orders,
            expected_account=account_id,
            connect_timeout_ms=settings.gateway.connect_timeout_ms,
            health_deadline_ms=settings.health_deadline_ms,
            connection_factory=connection_factory,
            readonly=False,
        )

        def on_stop(result: Health) -> None:
            stopped.append(result)
            log.error("ibkr_orders.stopped", "BINDING_MISMATCH", reason=result.reason)
            stop.set()

        def on_write(tool: str, ref: str, status: str) -> None:
            log.info("ibkr_orders.written", tool=tool, client_order_id=ref, status=status)

        service = IbkrOrdersService(
            session=session,
            clock=clock,
            account_id=account_id,
            account_ref=settings.account_ref,
            client_id=settings.client_ids.orders,
            restart=settings.daily_restart,
            read_deadline_ms=settings.read_deadline_ms,
            write_deadline_ms=settings.write_deadline_ms,
            pacing=PacingGate(clock),
            on_stop=on_stop,
            on_write=on_write,
        )
        server = service.server()  # the tool table's start gate
        started = service.start()
        if not started.healthy:
            raise started.refusal()

        def on_refused(reason: str) -> None:
            log.warn("ibkr_orders.client_refused", reason=reason)

        gate = ClientGate(server, token, on_refused=on_refused)
        log.info("ibkr_orders.started", tools=len(ORDER_TOOLS))
        serve(gate, settings, log, stop)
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
