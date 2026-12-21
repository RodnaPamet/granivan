"""``python -m granivan_broker_alpaca``: alpaca-read (main.py)."""

from __future__ import annotations

import sys

from granivan_broker_alpaca.main import main

if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
