"""``python -m granivan_broker_alpaca --process alpaca-read-<binding> --config <path> [--dev]``.

The start of alpaca-read, in this order (G31, G41, item 3):

1. ``begin_start``: the arguments, the registered name, then the live brake. A live
   process refuses LIVE_NOT_ENABLED (exit 64) before it reads any file.
2. ``load_settings`` for the binding the name gives: the profile, the ``binding`` key and
   the secrets directory must all agree with it.
3. The key pair, read from its two secret files.
4. The account check: one GET of the account on the paper host; keys that are not a paper
   account's refuse BINDING_MISMATCH (exit 65).
5. Serve the three market-data tools on the TCP transport, one client at a time.

A refusal is one line on stderr, ``refused <CODE>: <reason>``, and the exit status of
``status_of``. Log lines go to stdout; the key values are known to the logger, so a line
that holds one is redacted, then dropped by the scan.
"""

from __future__ import annotations

import sys
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import TextIO

from granivan_broker_alpaca.http import GuardedSession
from granivan_broker_alpaca.service import AlpacaKeys, AlpacaReadService
from granivan_broker_alpaca.settings import AlpacaReadSettings
from granivan_core.broker_services import begin_start, refusal_line, status_of
from granivan_core.clock import SYSTEM_CLOCK, Clock
from granivan_core.errors import GranivanError
from granivan_core.log import Logger, install_stdlib_bridge
from granivan_core.mcp.transport import TcpServer, serve_tcp
from granivan_core.settings import RUN_SECRETS, load_settings, read_start_secret

type Serve = Callable[[AlpacaReadService, AlpacaReadSettings, Logger], None]
type SessionFactory = Callable[[Clock], GuardedSession]


class _LineWriter:
    def __init__(self, stream: TextIO) -> None:
        self._stream = stream

    def write(self, line: str) -> None:
        self._stream.write(line if line.endswith("\n") else line + "\n")
        self._stream.flush()


def serve_forever(service: AlpacaReadService, settings: AlpacaReadSettings, log: Logger) -> None:
    server = service.server()

    def ready(tcp: TcpServer) -> None:
        log.info("alpaca_read.listening", port=tcp.port)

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
    session_factory: SessionFactory = GuardedSession,
    serve: Serve = serve_forever,
) -> int:
    try:
        entry, args = begin_start("alpaca-read", argv)
        settings = load_settings(
            AlpacaReadSettings,
            config_path=Path(args.config),
            secrets_root=secrets_root,
            declared=entry.secrets,
            binding=entry.binding,
            process=entry.name,
            dev=args.dev,
        )
        key_id_name, secret_name = (d.name for d in entry.secrets)
        keys = AlpacaKeys(
            key_id=read_start_secret(secrets_root, entry.secrets, entry.name, key_id_name),
            secret_key=read_start_secret(secrets_root, entry.secrets, entry.name, secret_name),
        )
        log = Logger(
            clock=clock,
            sink=_LineWriter(stdout),
            process=entry.name,
            binding=entry.binding,
            level=settings.log_level,
            known_secret_values=(keys.key_id, keys.secret_key),
        )
        install_stdlib_bridge(log, level="warn")
        service = AlpacaReadService(
            keys=keys,
            clock=clock,
            session=session_factory(clock),
            deadline_ms=settings.read_deadline_ms,
        )
        service.check_account()
    except GranivanError as err:
        stderr.write(refusal_line(err) + "\n")
        stderr.flush()
        return status_of(err.code)
    log.info("alpaca_read.started", tools=3)
    serve(service, settings, log)
    return 0
