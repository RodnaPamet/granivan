"""``python -m granivan_broker_ibkr``: ibkr-read (main.py)."""

from __future__ import annotations

import sys

from granivan_broker_ibkr.main import main

if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
