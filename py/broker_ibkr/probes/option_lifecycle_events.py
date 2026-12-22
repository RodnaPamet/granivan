"""Probe: does an option assignment, exercise or expiry on the paper account show through
the TWS API as an execution, as a position change, or both (Step 1e2 difference 3-new;
the owner's ruling of 2026-12-22, "Probe first, held break for now")?

``uv run python py/broker_ibkr/probes/option_lifecycle_events.py --snapshot FILE
[--client-id 94] [--secrets DIR] [--config FILE]``

``uv run python py/broker_ibkr/probes/option_lifecycle_events.py --compare FILE --event
assignment|exercise|expiry --draft OUT [--client-id 94] [--secrets DIR] [--config FILE]``

``uv run python py/broker_ibkr/probes/option_lifecycle_events.py --exercise-paper-option
--con-id N --quantity Q [--client-id 94] [--secrets DIR] [--config FILE]``

The contract's Activity (an assignment, an exercise or an expiry with the broker's own id)
has no feed in the TWS API that ib_async speaks, so the Step 1e2 reconciler holds an IBKR
option position change that no execution explains as a break (REDUCING and FROZEN). This
probe measures, on paper, what the API does show when one happens, so the owner can
decide whether ibkr-orders may serve such an event from it (an execution IBKR itself
marks), or whether it needs IBKR's statements (the Flex Web Service) instead.

How to run it, by hand, on the machine that holds the paper login (OA-31):

1. Hold, on the paper account, an option that will be assigned, exercised or expire: a
   short in-the-money option into its expiry (assignment), a long one you exercise (step
   3 below, or IBKR's automatic exercise at expiry), or a long out-of-the-money option
   into its expiry (expiry).
2. Before the event: ``--snapshot FILE``. It writes the account's positions and the
   executions IBKR lists for the last seven days (``reqPositions``, ``reqExecutions``
   with ``lastNDays``) to FILE, a JSON file of mode 0600 that must lie outside the
   repository: positions are the account's own records.
3. Optionally, for an exercise you cause: ``--exercise-paper-option --con-id N
   --quantity Q`` asks IBKR to exercise Q of the long option with that conId
   (``exerciseOptions``, action 1, no override). It refuses an option the account does
   not hold long, a quantity above the holding and an account id that does not begin
   with ``D``. IBKR processes an exercise at its own time, often overnight.
4. After the event (the next session): ``--compare FILE --event <kind> --draft OUT``.
   It takes a new snapshot, lists each position that changed between the two, and for
   each says whether an execution IBKR lists explains it, with that execution's
   exchange, side, order id, client id, liquidation flag and ``optExerciseOrLapseType``
   (the field the TWS API sets on an exercise or a lapse; -1 when unset), and whether the
   underlying's position moved by the option's quantity times its multiplier. It writes
   OUT, a fact draft in the shape of ``docs/facts/`` for the owner to read, take an id
   for (``node scripts/roadmap/build-facts.mjs --next IB``) and commit as
   ``docs/facts/<measured date>-ibkr-option-lifecycle-on-the-tws-api.md``.

It never prints or writes an account id (the configured one is ``<paper-account>``), a
price IBKR sends, a password or a token; every line passes the egress scanner
(``_common.safe``). It refuses CI before it reads a file, reads the account id from
``/run/secrets/ibkr-account-id-paper`` (mode 0400), connects read-only except for the
exercise, stops on any account but the configured one and never takes a configured
role's clientId. Times are IBKR's clock (``reqCurrentTime``), never the machine's (G3).
"""

from __future__ import annotations

import asyncio
import json
import os
import stat
from dataclasses import dataclass
from pathlib import Path
from typing import Final, Literal, cast

from _common import Output, Paper, arguments, connect, paper, probe_client_id, refuse_ci, safe, stop
from ib_async import IB, Contract, ExecutionFilter, Fill, Position

from granivan_broker_ibkr.numbers import NumberRefusedError, to_dec
from granivan_core.decimals import ZERO, Dec

PROBE: Final = "option_lifecycle_events"
FACT_NAME: Final = "ibkr-option-lifecycle-on-the-tws-api"
EXECUTION_DAYS: Final = 7
EXERCISE: Final = 1  # IBKR's exerciseAction: 1 exercise, 2 lapse
NO_OVERRIDE: Final = 0
REPOSITORY: Final = Path(__file__).resolve().parents[3]

type Event = Literal["assignment", "exercise", "expiry"]
EVENTS: Final[tuple[Event, ...]] = ("assignment", "exercise", "expiry")


@dataclass(frozen=True, slots=True)
class Held:
    """One position, by IBKR conId: what it is and how many (never its cost)."""

    con_id: int
    sec_type: str
    symbol: str
    right: str
    strike: str
    expiry: str
    multiplier: str
    quantity: str


@dataclass(frozen=True, slots=True)
class Executed:
    """One execution IBKR lists: what was traded and how IBKR marks it (never its price)."""

    exec_id: str
    con_id: int
    sec_type: str
    symbol: str
    side: str
    shares: str
    time: str
    exchange: str
    order_id: int
    client_id: int
    liquidation: int
    exercise_or_lapse: int
    has_order_ref: bool


@dataclass(frozen=True, slots=True)
class Snapshot:
    as_of: str
    positions: tuple[Held, ...]
    executions: tuple[Executed, ...]


@dataclass(frozen=True, slots=True)
class Change:
    held: Held
    before: Dec
    after: Dec
    explained_by: tuple[Executed, ...]


def _number(value: object) -> str:
    try:
        return to_dec(value).to_string()
    except NumberRefusedError:
        return "unknown"


def held(p: Position) -> Held:
    c: Contract = p.contract
    return Held(
        con_id=int(c.conId),
        sec_type=c.secType,
        symbol=c.symbol,
        right=c.right,
        strike=_number(c.strike) if c.secType in ("OPT", "FOP") else "",
        expiry=c.lastTradeDateOrContractMonth,
        multiplier=c.multiplier or "1",
        quantity=_number(p.position),
    )


def executed(f: Fill) -> Executed:
    e = f.execution
    return Executed(
        exec_id=e.execId,
        con_id=int(f.contract.conId),
        sec_type=f.contract.secType,
        symbol=f.contract.symbol,
        side=e.side,
        shares=_number(e.shares),
        time=e.time.isoformat(),
        exchange=e.exchange,
        order_id=int(e.orderId),
        client_id=int(e.clientId),
        liquidation=int(e.liquidation),
        exercise_or_lapse=int(e.optExerciseOrLapseType),
        has_order_ref=bool(e.orderRef),
    )


def _qty(text: str) -> Dec:
    return ZERO if text in ("", "unknown") else Dec.parse(text)


def changes(before: Snapshot, after: Snapshot) -> list[Change]:
    """Every position whose quantity differs between the snapshots, with the executions of
    its conId that IBKR listed after the first snapshot was taken."""
    old = {h.con_id: h for h in before.positions}
    new = {h.con_id: h for h in after.positions}
    seen = {e.exec_id for e in before.executions}
    out: list[Change] = []
    for con_id in sorted(old.keys() | new.keys()):
        a = _qty(old[con_id].quantity) if con_id in old else ZERO
        b = _qty(new[con_id].quantity) if con_id in new else ZERO
        if a.compare(b) == 0:
            continue
        h = new.get(con_id) or old[con_id]
        fills = tuple(e for e in after.executions if e.con_id == con_id and e.exec_id not in seen)
        out.append(Change(held=h, before=a, after=b, explained_by=fills))
    return out


def _what(h: Held) -> str:
    if h.sec_type in ("OPT", "FOP"):
        return f"{h.symbol} {h.sec_type} {h.right} {h.strike} {h.expiry} x{h.multiplier}"
    return f"{h.symbol} {h.sec_type}"


def _execution_line(e: Executed) -> str:
    return (
        f"execution: exchange {e.exchange or 'none'}, side {e.side}, shares {e.shares}, "
        f"orderId {e.order_id}, clientId {e.client_id}, liquidation {e.liquidation}, "
        f"optExerciseOrLapseType {e.exercise_or_lapse}, orderRef "
        f"{'present' if e.has_order_ref else 'empty'}"
    )


def report(event: Event, before: Snapshot, after: Snapshot) -> list[str]:
    """The lines the probe prints and puts in the fact draft's statement."""
    found = changes(before, after)
    lines = [
        f"probe {PROBE}: event named by the owner: {event}",
        f"snapshots by IBKR's clock: {before.as_of} and {after.as_of}",
        f"positions that changed: {len(found)}",
    ]
    options = [c for c in found if c.held.sec_type in ("OPT", "FOP")]
    if not options:
        lines.append("no option position changed: the event did not happen between the snapshots")
    for c in found:
        lines.append(
            f"- {_what(c.held)}: {c.before.to_string()} -> {c.after.to_string()}; "
            f"executions IBKR lists for it: {len(c.explained_by)}"
        )
        lines.extend(f"  - {_execution_line(e)}" for e in c.explained_by)
    for c in options:
        moved = [
            u
            for u in found
            if u.held.sec_type == "STK" and u.held.symbol == c.held.symbol and u is not c
        ]
        beside = (
            f"yes, {moved[0].before.to_string()} -> {moved[0].after.to_string()}" if moved else "no"
        )
        lines.append(f"underlying {c.held.symbol} position changed beside the option: {beside}")
    unexplained = [c for c in options if not c.explained_by]
    lines.append(
        "every option position change has an execution: "
        + ("yes" if options and not unexplained else "no" if options else "nothing to say")
    )
    return lines


def draft(event: Event, before: Snapshot, after: Snapshot, account: str) -> str:
    """A fact draft for docs/facts/<measured date>-ibkr-option-lifecycle-on-the-tws-api.md."""
    statement = " ".join(safe(line, account) for line in report(event, before, after))
    measured = after.as_of[:10]
    return "\n".join(
        [
            "# IB-?? (take the id with `node scripts/roadmap/build-facts.mjs --next IB`)",
            "",
            f"- Statement: On the IBKR paper account, an option {event} as the TWS API shows "
            f"it (reqPositions and reqExecutions, ib_async 3.1.0): {statement} Paper only; "
            "whether the live account shows the same is not measured.",
            "- Confidence: high for what this run observed on paper; one event of one kind",
            "- Source: py/broker_ibkr/probes/option_lifecycle_events.py, run by hand on the "
            "paper gateway (ibgw-paper)",
            f"- Measured: {measured}",
            "- Binds: 1b2, 1e2, G8, G10",
            "",
            f"<!-- file as docs/facts/{measured}-{FACT_NAME}.md after reading it -->",
            "",
        ]
    )


def _outside_repository(path: Path) -> Path:
    resolved = path.resolve()
    if resolved == REPOSITORY or REPOSITORY in resolved.parents:
        stop("the snapshot holds the account's positions: write it outside the repository")
    return resolved


def save(snapshot: Snapshot, path: Path) -> None:
    target = _outside_repository(path)
    body = {
        "probe": PROBE,
        "as_of": snapshot.as_of,
        "positions": [_fields(h) for h in snapshot.positions],
        "executions": [_fields(e) for e in snapshot.executions],
    }
    fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(body, f, indent=2, sort_keys=True)


def _fields(obj: Held | Executed) -> dict[str, object]:
    return {name: getattr(obj, name) for name in obj.__slots__}


def load(path: Path) -> Snapshot:
    target = _outside_repository(path)
    st = os.lstat(target)
    if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o077:
        stop("the snapshot must be a regular file readable by its owner only")
    body = cast(dict[str, object], json.loads(target.read_text(encoding="utf-8")))
    if body.get("probe") != PROBE:
        stop("the file is not a snapshot of this probe")
    positions = cast(list[dict[str, object]], body["positions"])
    fills = cast(list[dict[str, object]], body["executions"])
    return Snapshot(
        as_of=str(body["as_of"]),
        positions=tuple(Held(**p) for p in positions),  # pyright: ignore[reportArgumentType]
        executions=tuple(Executed(**e) for e in fills),  # pyright: ignore[reportArgumentType]
    )


async def take(ib: IB, account: str) -> Snapshot:
    now = await ib.reqCurrentTimeAsync()
    positions = [p for p in await ib.reqPositionsAsync() if p.account == account]
    fills = await ib.reqExecutionsAsync(ExecutionFilter(acctCode=account, lastNDays=EXECUTION_DAYS))
    return Snapshot(
        as_of=now.isoformat(),
        positions=tuple(held(p) for p in positions),
        executions=tuple(executed(f) for f in fills),
    )


async def open_read(secrets_dir: str, config: str, client_id: int) -> tuple[Paper, IB]:
    p = paper(secrets_dir, config)
    return p, await connect(p, probe_client_id(p, client_id))


async def snapshot(secrets_dir: str, config: str, client_id: int, out_path: Path) -> None:
    _outside_repository(out_path)
    p, ib = await open_read(secrets_dir, config, client_id)
    try:
        s = await take(ib, p.account)
    finally:
        ib.disconnect()
    save(s, out_path)
    out = Output(p.account)
    out.say(f"probe {PROBE}: snapshot at {s.as_of} by IBKR's clock")
    out.say(
        f"positions {len(s.positions)}, executions of the last {EXECUTION_DAYS} days "
        f"{len(s.executions)}"
    )


async def compare(
    secrets_dir: str, config: str, client_id: int, before_path: Path, event: Event, draft_path: Path
) -> None:
    before = load(before_path)
    p, ib = await open_read(secrets_dir, config, client_id)
    try:
        after = await take(ib, p.account)
    finally:
        ib.disconnect()
    out = Output(p.account)
    for line in report(event, before, after):
        out.say(line)
    fd = os.open(draft_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(draft(event, before, after, p.account))
    out.say(f"fact draft written: {draft_path}")


async def exercise(secrets_dir: str, config: str, client_id: int, con_id: int, qty: int) -> None:
    p = paper(secrets_dir, config)
    if not p.account.startswith("D"):
        stop("the configured account id does not begin with D: not taken for a paper account")
    if qty < 1:
        stop("the quantity must be at least 1")
    ib = await connect(p, probe_client_id(p, client_id), readonly=False)
    out = Output(p.account)
    try:
        mine = [
            pos
            for pos in await ib.reqPositionsAsync()
            if pos.account == p.account and int(pos.contract.conId) == con_id
        ]
        if len(mine) != 1 or mine[0].contract.secType != "OPT":
            stop(f"the account holds no option with conId {con_id}")
        long = to_dec(mine[0].position)
        if long.compare(Dec.from_integer(qty)) < 0:
            stop("the account does not hold that many of the option long")
        contract = mine[0].contract
        contract.exchange = contract.exchange or "SMART"
        ib.exerciseOptions(contract, EXERCISE, qty, p.account, NO_OVERRIDE)
        await asyncio.sleep(2)
        out.say(f"probe {PROBE}: asked IBKR to exercise {qty} of conId {con_id} (no override)")
        out.say("take --compare after IBKR has processed it (often the next session)")
    finally:
        ib.disconnect()


def main() -> None:
    refuse_ci()
    parser = arguments(__doc__ or "")
    parser.add_argument("--client-id", type=int, default=94)
    parser.add_argument("--snapshot", type=Path)
    parser.add_argument("--compare", type=Path)
    parser.add_argument("--event", choices=EVENTS)
    parser.add_argument("--draft", type=Path)
    parser.add_argument("--exercise-paper-option", action="store_true")
    parser.add_argument("--con-id", type=int)
    parser.add_argument("--quantity", type=int)
    args = parser.parse_args()
    modes = [args.snapshot is not None, args.compare is not None, args.exercise_paper_option]
    if sum(modes) != 1:
        stop("pass one of --snapshot FILE, --compare FILE or --exercise-paper-option")
    if args.snapshot is not None:
        asyncio.run(snapshot(args.secrets, args.config, args.client_id, args.snapshot))
    elif args.compare is not None:
        if args.event is None or args.draft is None:
            stop("--compare needs --event and --draft")
        asyncio.run(
            compare(args.secrets, args.config, args.client_id, args.compare, args.event, args.draft)
        )
    else:
        if args.con_id is None or args.quantity is None:
            stop("--exercise-paper-option needs --con-id and --quantity")
        asyncio.run(exercise(args.secrets, args.config, args.client_id, args.con_id, args.quantity))


if __name__ == "__main__":
    main()
