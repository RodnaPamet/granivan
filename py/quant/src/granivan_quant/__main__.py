"""``python -m granivan_quant --params <file> --listen <host>:<port>``.

Loads the skeleton's parameter file (refusing it with STRATEGY_PARAMETERS_INVALID, exit 64,
before it listens) and serves ``POST /v1/skeleton/analyze`` until stopped. The quant
container holds nothing: no secret, no database role, no outbound route (§3.2). Its one
log line says where it listens; the log's clock is the system clock, which only stamps the
line (the service itself reads no clock).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import TextIO

from granivan_core.clock import SYSTEM_CLOCK
from granivan_core.errors import GranivanError
from granivan_core.log import Logger
from granivan_quant.parameters import load_parameters
from granivan_quant.server import serve

EXIT_REFUSED = 64


class _LineWriter:
    def __init__(self, stream: TextIO) -> None:
        self._stream = stream

    def write(self, line: str) -> None:
        self._stream.write(line if line.endswith("\n") else line + "\n")
        self._stream.flush()


def _host_port(text: str) -> tuple[str, int]:
    host, sep, port = text.rpartition(":")
    if sep == "" or host == "" or not port.isdigit() or not 0 <= int(port) <= 65535:
        raise argparse.ArgumentTypeError("expected <host>:<port>")
    return host, int(port)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="granivan_quant")
    parser.add_argument("--params", type=Path, required=True)
    parser.add_argument("--listen", type=_host_port, required=True)
    args = parser.parse_args(argv)
    sink = _LineWriter(sys.stdout)
    log = Logger(clock=SYSTEM_CLOCK, sink=sink, process="quant", binding=None, level="info")
    try:
        params = load_parameters(args.params)
    except GranivanError as e:
        log.error("quant.refused", e.code)
        return EXIT_REFUSED
    host, port = args.listen
    server = serve(params, host, port)
    log.info("quant.listening", port=server.server_address[1], strategy_version=params.version)
    try:
        server.serve_forever()
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
