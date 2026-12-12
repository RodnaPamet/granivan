"""The fake model servers of the dev stack (Step 1a2): a fake Claude and a fake Jev.

``python -m granivan_devstack.model_fixtures --name claude|jev --fixtures <dir>
--listen <host>:<port>``

Each answers only from recorded fixture files and refuses any request it has no fixture
for. A fixture is one JSON file in ``<dir>``::

    {"request": {"method": "POST", "path": "/v1/messages", "body": {...}},
     "response": {"status": 200, "body": {...}}}

A request matches a fixture when its method, its path and its body, read as JSON, are equal
to the fixture's (key order and spacing do not matter; a body that is not JSON matches
nothing). Headers are never read and never logged, so a key sent by a caller goes nowhere.
A request with no fixture is answered 404 with ``{"error": {"type": "no_fixture", ...}}``:
never a made-up answer, so a caller meets a missing answer as missing (G22). The servers
reach nothing: they run on the stack's internal network, with no egress.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Final, cast

MAX_BODY: Final = 1024 * 1024
NAMES: Final = ("claude", "jev")

JsonObject = dict[str, object]


class FixtureError(ValueError):
    """A fixture file does not have the shape above."""


def request_key(method: str, path: str, body: object) -> str:
    """The match key: sha256 of the method, path and body as sorted, compact JSON."""
    text = json.dumps([method, path, body], sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class Answer:
    status: int
    body: object


def load_fixtures(directory: Path) -> dict[str, Answer]:
    out: dict[str, Answer] = {}
    for f in sorted(directory.glob("*.json")):
        doc = cast(object, json.loads(f.read_text(encoding="utf-8")))
        if not isinstance(doc, dict) or sorted(cast(JsonObject, doc)) != ["request", "response"]:
            raise FixtureError(f"{f.name}: a fixture is {{request, response}}")
        req = cast(JsonObject, cast(JsonObject, doc)["request"])
        res = cast(JsonObject, cast(JsonObject, doc)["response"])
        if sorted(req) != ["body", "method", "path"] or sorted(res) != ["body", "status"]:
            raise FixtureError(
                f"{f.name}: request {{method, path, body}}, response {{status, body}}"
            )
        status = res["status"]
        if type(status) is not int or not 100 <= status <= 599:
            raise FixtureError(f"{f.name}: the status is an HTTP status")
        key = request_key(str(req["method"]), str(req["path"]), req["body"])
        if key in out:
            raise FixtureError(f"{f.name}: two fixtures answer the same request")
        out[key] = Answer(status, res["body"])
    return out


def no_fixture(name: str) -> Answer:
    return Answer(
        404,
        {"error": {"type": "no_fixture", "message": f"the fake {name} has no fixture for it"}},
    )


class FixtureServer:
    """The answers of one fake, and how many requests it refused."""

    def __init__(self, name: str, fixtures: dict[str, Answer]) -> None:
        if name not in NAMES:
            raise ValueError("the fake is claude or jev")
        self.name = name
        self.fixtures = fixtures
        self.refused = 0

    def answer(self, method: str, path: str, raw: bytes) -> Answer:
        try:
            body = cast(object, json.loads(raw.decode("utf-8"))) if raw else None
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.refused += 1
            return no_fixture(self.name)
        found = self.fixtures.get(request_key(method, path, body))
        if found is None:
            self.refused += 1
            return no_fixture(self.name)
        return found


def handler_for(server: FixtureServer) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def _serve(self, method: str) -> None:
            length = int(self.headers.get("Content-Length") or "0")
            if length > MAX_BODY:
                self.close_connection = True
                a = Answer(413, {"error": {"type": "too_large", "message": "body over 1 MiB"}})
            else:
                a = server.answer(method, self.path, self.rfile.read(length))
            data = json.dumps(a.body, separators=(",", ":")).encode("utf-8")
            self.send_response(a.status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            self._serve("GET")

        def do_POST(self) -> None:
            self._serve("POST")

        def log_message(self, format: str, *args: object) -> None:
            del format, args  # no access log: a request line could carry a caller's text

    return Handler


def serve(server: FixtureServer, host: str, port: int) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host, port), handler_for(server))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="granivan_devstack.model_fixtures")
    parser.add_argument("--name", required=True, choices=NAMES)
    parser.add_argument("--fixtures", required=True, type=Path)
    parser.add_argument("--listen", required=True)
    args = parser.parse_args(argv)
    host, _, port = cast(str, args.listen).rpartition(":")
    server = FixtureServer(cast(str, args.name), load_fixtures(cast(Path, args.fixtures)))
    serve(server, host, int(port)).serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
