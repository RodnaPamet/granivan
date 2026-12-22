"""The Python broker services and the first steps of their start (Step 1b; G31, G41).

The twin, for the Python broker services of §3.1, of the TypeScript process registry
(packages/core/src/process-registry.ts) and the first steps of runStart
(packages/runtime/src/start.ts). A broker service declares here its name
(``<kind>-<binding>``), its binding, the module that runs it and the secret files it
may read. ``begin_start`` runs, in this order and before any file is read:

1. the arguments: ``--process <name> --config <absolute path> [--dev]``;
2. the name: a registered broker service of the main's kind (CONFIG_REFUSED,
   BINDING_MISMATCH);
3. the live brake (G31, OD-90): a live service refuses LIVE_NOT_ENABLED while
   ``LIVE_BINDING_ENABLED`` is false.

Then the service loads its configuration with ``granivan_core.settings.load_settings`` for
the binding the name gives (G41: the profile, the ``binding`` key and every value must
agree). A refusal prints one line, ``refused <CODE>: <reason>``, on stderr and exits with
``status_of(code)``: the TypeScript exit table. tests/guards/every-live-process-refuses.test.ts
starts every live entry's module and expects 64.

``python -m granivan_core.broker_services`` prints the registry as canonical JSON, the
population that guard reads.
"""

from __future__ import annotations

import sys
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Final, Literal

from granivan_core.binding_token import BINDINGS, Binding
from granivan_core.canonical_json import canonical_json_text
from granivan_core.errors import ErrorCodeLiteral, GranivanError
from granivan_core.live_binding import LIVE_BINDING_ENABLED
from granivan_core.settings import SecretDecl

type BrokerServiceKind = Literal["alpaca-read", "ibkr-read", "ibkr-orders"]
type ExitStatus = Literal[64, 65, 66, 69, 70]

_CONFIG_CODES: Final[frozenset[str]] = frozenset(
    {
        "CONFIG_REFUSED",
        "BINDING_MISMATCH",
        "SECRET_NOT_IN_ZONE",
        "SECRET_BINDING_MISMATCH",
        "SECRET_FILE_MODE",
        "SECRET_FILE_INVALID",
    }
)


@dataclass(frozen=True)
class BrokerService:
    """One Python broker service of one binding."""

    name: str
    kind: BrokerServiceKind
    binding: Binding
    module: str
    secrets: tuple[SecretDecl, ...]


def _alpaca_read(binding: Binding) -> BrokerService:
    # OA-20, OD-98: the free Alpaca data account's key pair, one file each (§3.3, MH-25).
    return BrokerService(
        name=f"alpaca-read-{binding}",
        kind="alpaca-read",
        binding=binding,
        module="granivan_broker_alpaca",
        secrets=(
            SecretDecl(f"alpaca-data-key-id-{binding}", "start-required", binding),
            SecretDecl(f"alpaca-data-secret-key-{binding}", "start-required", binding),
        ),
    )


def _ibkr_read(binding: Binding) -> BrokerService:
    # Step 1b0: the account id the gateway must open (item 9; §3.3 keeps the account number
    # in its zone, so it is a secret file, not configuration). The gateway's login is
    # ibgw's alone: this service holds no IBKR credential.
    return BrokerService(
        name=f"ibkr-read-{binding}",
        kind="ibkr-read",
        binding=binding,
        module="granivan_broker_ibkr",
        secrets=(SecretDecl(f"ibkr-account-id-{binding}", "start-required", binding),),
    )


def _ibkr_orders(binding: Binding) -> BrokerService:
    # Step 1b2: the account id the gateway must open, as ibkr-read reads it, and the client
    # token its one client, executor-<binding>, presents (§3.5; the executor's registry
    # entry, packages/core/src/process-registry.ts, declares the same file and no other
    # process does: tests/guards/order-service-client-token-is-held-by-its-executor-only.test.ts).
    return BrokerService(
        name=f"ibkr-orders-{binding}",
        kind="ibkr-orders",
        binding=binding,
        module="granivan_broker_ibkr",
        secrets=(
            SecretDecl(f"ibkr-account-id-{binding}", "start-required", binding),
            SecretDecl(f"ibkr-orders-client-token-{binding}", "start-required", binding),
        ),
    )


BROKER_SERVICES: Final[dict[str, BrokerService]] = {
    s.name: s for s in (f(b) for f in (_alpaca_read, _ibkr_read, _ibkr_orders) for b in BINDINGS)
}


def status_of(code: str) -> ExitStatus:
    """The exit status of a refusal: the TypeScript table (packages/runtime statusOf)."""
    if code == "LIVE_NOT_ENABLED":
        return 64
    if code in _CONFIG_CODES:
        return 65
    if code == "DATABASE_BINDING_MISMATCH":
        return 66
    if code == "DATABASE_UNREACHABLE":
        return 69
    return 70


@dataclass(frozen=True)
class StartArgs:
    process: str
    config: str
    dev: bool


def _refuse(code: ErrorCodeLiteral, detail: str) -> GranivanError:
    return GranivanError(code, detail)


def parse_start_args(argv: Sequence[str]) -> StartArgs:
    """``--process <name> --config <path> [--dev]``, each once; anything else refuses."""
    process: str | None = None
    config: str | None = None
    dev = False
    i = 0
    while i < len(argv):
        flag = argv[i]
        if flag == "--dev" and not dev:
            dev = True
            i += 1
            continue
        if flag in ("--process", "--config") and i + 1 < len(argv):
            value = argv[i + 1]
            if flag == "--process" and process is None:
                process = value
            elif flag == "--config" and config is None:
                config = value
            else:
                raise _refuse("CONFIG_REFUSED", f"{flag} is given twice")
            i += 2
            continue
        raise _refuse("CONFIG_REFUSED", "usage: --process <name> --config <path> [--dev]")
    if process is None or config is None:
        raise _refuse("CONFIG_REFUSED", "--process and --config are required")
    return StartArgs(process=process, config=config, dev=dev)


def begin_start(
    kind: BrokerServiceKind,
    argv: Sequence[str],
    *,
    live_binding_enabled: bool = LIVE_BINDING_ENABLED,
) -> tuple[BrokerService, StartArgs]:
    """Steps 1 to 3: the arguments, the registered name and the live brake. Reads no file."""
    args = parse_start_args(argv)
    entry = BROKER_SERVICES.get(args.process)
    if entry is None:
        raise _refuse("CONFIG_REFUSED", "--process names no registered broker service")
    if entry.kind != kind:
        raise _refuse("BINDING_MISMATCH", f"--process {entry.name} is not a {kind} service")
    # G31, before any file is read: only Step 7d lifts it.
    if entry.binding == "live" and not live_binding_enabled:
        raise _refuse("LIVE_NOT_ENABLED", f"{entry.name} cannot start until Step 7d")
    return entry, args


def refusal_line(err: GranivanError) -> str:
    """``refused <CODE>: <detail>``; the detail is fixed text and names only."""
    return f"refused {err.code}" if err.detail is None else f"refused {err.code}: {err.detail}"


def registry_json() -> str:
    """The registry as canonical JSON: name, kind, binding, module, secret names."""
    return canonical_json_text(
        {
            "services": [
                {
                    "name": s.name,
                    "kind": s.kind,
                    "binding": s.binding,
                    "module": s.module,
                    "secrets": [d.name for d in s.secrets],
                }
                for s in BROKER_SERVICES.values()
            ]
        }
    )


if __name__ == "__main__":
    sys.stdout.write(registry_json() + "\n")
