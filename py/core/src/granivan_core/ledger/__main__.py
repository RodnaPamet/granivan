"""``python -m granivan_core.ledger verify`` (Step 0d2, spec 2.2; the twin of granivan-ledger
verify, packages/ledger/src/verify/cli-lib.ts)::

    python -m granivan_core.ledger verify --database <name> (--chain <id> | --all)
        --host <h> --port <p> --role <worker|validator|executor|registrar|updater>
        --password-file <path>

The binding comes from the database name; the LOGIN role is <role>_<binding>; the password is
read from the file (OD-91). Output: one canonical JSON line per chain, the same objects as
TypeScript. Exit 0 when every chain verifies, 2 on any break, 1 on any error, a usage error
included (LEDGER_VERIFY_ARGS_INVALID on stderr: argparse's own exit 2 would read as a break).
"""

from __future__ import annotations

import argparse
import asyncio
import re
import sys
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Final, NoReturn

from granivan_core.canonical_json import canonical_json_text
from granivan_core.ledger.chain import is_chain_id
from granivan_core.ledger.codes import LedgerError
from granivan_core.ledger.config import Binding, is_test_database_name, trading_database
from granivan_core.ledger.db import LEDGER_ROLE_BASES, connect_role
from granivan_core.ledger.verify import (
    ChainPageSource,
    PostgresChainSource,
    PostgresStatusTailSource,
    StatusTailSource,
    VerifyOk,
    VerifyResult,
    verify_chain_with_tail,
)

#: The CLI's own client limits, as TypeScript's verifyClientOptions.
CONNECT_TIMEOUT_MS: Final = 5000
LOCK_WAIT_TIMEOUT_MS: Final = 5000
TRANSACTION_TIMEOUT_MS: Final = 60_000
_PORT_RE = re.compile(r"[0-9]{1,5}", re.ASCII)


class VerifyArgsError(Exception):
    code: Final = "LEDGER_VERIFY_ARGS_INVALID"

    def __init__(self, detail: str) -> None:
        super().__init__(f"LEDGER_VERIFY_ARGS_INVALID: {detail}")


@dataclass(frozen=True, slots=True)
class VerifyArgs:
    database: str
    binding: Binding
    #: A chain id, or None for --all.
    chain: str | None
    host: str
    port: int
    role: str
    password_file: str


class _Parser(argparse.ArgumentParser):
    """Every usage error is a VerifyArgsError; argparse never exits the process."""

    def error(self, message: str) -> NoReturn:
        raise VerifyArgsError(message)

    def exit(self, status: int = 0, message: str | None = None) -> NoReturn:
        raise VerifyArgsError(message or f"argparse exit {status}")


class _Once(argparse.Action):
    """Stores a value and refuses the flag given twice (TypeScript does)."""

    def __call__(
        self,
        parser: argparse.ArgumentParser,
        namespace: argparse.Namespace,
        values: str | Sequence[object] | None,
        option_string: str | None = None,
    ) -> None:
        if getattr(namespace, self.dest, None) is not None:
            raise VerifyArgsError(f"{option_string} is given twice")
        setattr(namespace, self.dest, values)


def binding_of_database(name: str) -> Binding | None:
    for b in ("paper", "live"):
        binding: Binding = "paper" if b == "paper" else "live"
        if name == trading_database(binding) or is_test_database_name(name, binding):
            return binding
    return None


def _parser() -> _Parser:
    p = _Parser(prog="python -m granivan_core.ledger", add_help=False, allow_abbrev=False)
    p.add_argument("command", choices=["verify"])
    for flag in ("--database", "--chain", "--host", "--port", "--role", "--password-file"):
        p.add_argument(flag, action=_Once, default=None)
    p.add_argument("--all", action="count", default=0)
    return p


def parse_verify_args(argv: Sequence[str]) -> VerifyArgs:
    if len(argv) == 0 or argv[0] != "verify":
        raise VerifyArgsError("the only command is verify")
    ns = _parser().parse_args(list(argv))
    values: dict[str, object] = vars(ns)

    def need(key: str, flag: str) -> str:
        v = values.get(key)
        if not isinstance(v, str):
            raise VerifyArgsError(f"{flag} is required")
        return v

    database = need("database", "--database")
    binding = binding_of_database(database)
    if binding is None:
        raise VerifyArgsError(
            f"--database {database!r} is not granivan_paper, granivan_live or a test database"
        )
    chain = values.get("chain")
    all_count = values.get("all")
    if not isinstance(all_count, int) or all_count > 1:
        raise VerifyArgsError("--all is given twice")
    if (chain is None) == (all_count == 0):
        raise VerifyArgsError("give exactly one of --chain <id> and --all")
    if chain is not None and not is_chain_id(chain):
        raise VerifyArgsError('--chain is "system" or an account id (a lowercase UUID v4)')
    host = need("host", "--host")
    port_text = need("port", "--port")
    if _PORT_RE.fullmatch(port_text) is None or not 1 <= int(port_text) <= 65_535:
        raise VerifyArgsError("--port must be an integer from 1 to 65535")
    role = need("role", "--role")
    if role not in LEDGER_ROLE_BASES:
        raise VerifyArgsError(f"--role must be one of {', '.join(LEDGER_ROLE_BASES)}")
    password_file = need("password_file", "--password-file")
    return VerifyArgs(
        database=database,
        binding=binding,
        chain=chain if isinstance(chain, str) else None,
        host=host,
        port=int(port_text),
        role=role,
        password_file=password_file,
    )


def result_line(r: VerifyResult) -> str:
    if isinstance(r, VerifyOk):
        return canonical_json_text({"chain": r.chain_id, "result": "OK", "records": str(r.records)})
    return canonical_json_text(
        {
            "chain": r.chain_id,
            "result": "BREAK",
            "seq": str(r.seq),
            "code": r.code,
            "detail": r.detail,
        }
    )


async def run_verify(
    chain: str | None,
    source: ChainPageSource,
    status: StatusTailSource,
    write: Callable[[str], None],
    page_size: int | None = None,
) -> int:
    """Verifies the target and writes one line per chain; returns the exit code (0 or 2)."""
    broke = False

    async def one(c: str) -> None:
        nonlocal broke
        r = (
            await verify_chain_with_tail(source, status, c)
            if page_size is None
            else await verify_chain_with_tail(source, status, c, page_size)
        )
        if not isinstance(r, VerifyOk):
            broke = True
        write(result_line(r))

    if chain is not None:
        await one(chain)
    else:
        after: str | None = None
        while True:
            chains = await source.next_chains(after, 100)
            for c in chains:
                await one(c)
            if len(chains) == 0:
                break
            after = chains[-1]
    return 2 if broke else 0


def _write_line(line: str) -> None:
    sys.stdout.write(f"{line}\n")
    sys.stdout.flush()


async def _run(args: VerifyArgs) -> int:
    conn = await connect_role(
        host=args.host,
        port=args.port,
        database=args.database,
        role_base=args.role,
        binding=args.binding,
        password_file=args.password_file,
        ssl=False,
        connect_timeout_ms=CONNECT_TIMEOUT_MS,
        lock_wait_timeout_ms=LOCK_WAIT_TIMEOUT_MS,
        transaction_timeout_ms=TRANSACTION_TIMEOUT_MS,
    )
    try:
        return await run_verify(
            args.chain,
            PostgresChainSource(conn),
            PostgresStatusTailSource(conn),
            _write_line,
        )
    finally:
        try:
            await conn.close()
        except Exception:  # noqa: S110 - the exit code is already decided
            pass


def main(argv: Sequence[str] | None = None) -> int:
    """The entry; returns the exit code. In-process tests call it with an argv."""
    try:
        args = parse_verify_args(sys.argv[1:] if argv is None else argv)
    except VerifyArgsError as err:
        sys.stderr.write(f"{err}\n")
        return 1
    try:
        return asyncio.run(_run(args))
    except LedgerError as err:
        sys.stderr.write(f"granivan-ledger: {err}\n")
        return 1
    except Exception as err:
        sys.stderr.write(f"granivan-ledger: {type(err).__name__}: {err}\n")
        return 1


if __name__ == "__main__":
    sys.exit(main())
