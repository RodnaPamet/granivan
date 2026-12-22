"""``python -m granivan_broker_ibkr``: ibkr-read (main.py) or ibkr-orders (orders_main.py),
by the ``--process`` name (``ibkr-read-<binding>`` or ``ibkr-orders-<binding>``). Each main
runs the registered start itself: the name, the live brake, then any file (G31)."""

from __future__ import annotations

import sys
from collections.abc import Sequence

from granivan_broker_ibkr.main import main
from granivan_broker_ibkr.orders_main import main as orders_main


def _is_orders(argv: Sequence[str]) -> bool:
    return any(
        a == "--process" and i + 1 < len(argv) and argv[i + 1].startswith("ibkr-orders-")
        for i, a in enumerate(argv)
    )


if __name__ == "__main__":
    args = sys.argv[1:]
    raise SystemExit(orders_main(args) if _is_orders(args) else main(args))
