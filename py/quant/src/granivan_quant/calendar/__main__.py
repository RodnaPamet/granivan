"""``python -m granivan_quant.calendar check`` and ``... write``.

``write --generated-at <instant> --from <YYYY-01-01> --to <YYYY-12-31>``.

Run by hand (write) and by the drift test (check, py/quant/tests/test_calendar.py). Exit 0
when the table is current or written, 65 on drift or a fact mismatch, 64 on bad arguments.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence

from granivan_core.errors import GranivanError
from granivan_core.instant import CalendarDate, Instant
from granivan_quant.calendar.generate import check, write

EXIT_REFUSED = 65


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m granivan_quant.calendar")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check", help="regenerate the table and fail on drift")
    w = sub.add_parser("write", help="write a new version when the content changed")
    w.add_argument("--generated-at", required=True, help="the generation instant, RFC 3339 UTC")
    w.add_argument("--from", dest="first", required=True, help="the first covered day, YYYY-01-01")
    w.add_argument("--to", dest="last", required=True, help="the last covered day, YYYY-12-31")
    args = parser.parse_args(argv)
    try:
        if args.command == "check":
            sys.stdout.write(f"session table current: {check()}\n")
            return 0
        written = write(
            CalendarDate.parse(args.first),
            CalendarDate.parse(args.last),
            Instant.parse(args.generated_at),
        )
    except GranivanError as err:
        sys.stderr.write(f"{err}\n")
        return EXIT_REFUSED
    verb = "written" if written.changed else "unchanged"
    sys.stdout.write(f"session table {verb}: version {written.version}, {written.content_id}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
