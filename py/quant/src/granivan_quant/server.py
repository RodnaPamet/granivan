"""py/quant's HTTP server (Step 1c; the Placements table of Phase 1).

``POST /v1/skeleton/analyze`` takes and answers canonical JSON (``service.analyze``);
``GET /healthz`` answers 200 once the parameter file is loaded. It opens no outbound
connection and holds no database role or secret (§3.2). A body above MAX_REQUEST_BYTES, a
missing length or another path is refused without reading further. No access log: a body
can hold the account's reconciled state.
"""

from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from granivan_quant.parameters import Parameters
from granivan_quant.service import MAX_REQUEST_BYTES, PATH, analyze


def handler_for(params: Parameters) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def _answer(self, status: int, body: str) -> None:
            data = body.encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            if self.path == "/healthz":
                self._answer(200, '{"status":"ok"}')
            else:
                self._answer(404, '{"status":"not found"}')

        def do_POST(self) -> None:
            if self.path != PATH:
                self._answer(404, '{"status":"not found"}')
                return
            length = self.headers.get("Content-Length")
            if length is None or not length.isdigit() or int(length) > MAX_REQUEST_BYTES:
                self.close_connection = True
                self._answer(413, '{"status":"length required, at most 8 MiB"}')
                return
            answer = analyze(self.rfile.read(int(length)), params)
            self._answer(answer.status, answer.body)

        def log_message(self, format: str, *args: object) -> None:
            del format, args  # no access log: a request carries the account's state

    return Handler


def serve(params: Parameters, host: str, port: int) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host, port), handler_for(params))
