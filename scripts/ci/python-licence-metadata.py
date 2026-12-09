"""Print the licence metadata of every installed Python distribution, as JSON.

scripts/ci/check-licences.ts runs this with the interpreter of .venv, in isolated mode
(python -I), so it reads the distributions that environment holds. With --path DIR
(repeatable) it reads the distributions in those directories instead; the tests use
that to plant a dependency.

It reads metadata only and decides nothing: scripts/ci/lib/licences.ts decides.
"""

import argparse
import json
import sys
from importlib.metadata import Distribution, distributions


def record(dist: Distribution) -> dict[str, object]:
    meta = dist.metadata
    return {
        "name": meta["Name"],
        "version": meta["Version"],
        "licenseExpression": meta.get("License-Expression"),
        "license": meta.get("License"),
        "classifiers": [c for c in meta.get_all("Classifier") or [] if c.startswith("License ::")],
    }


def order(rec: dict[str, object]) -> tuple[str, str]:
    return (str(rec["name"]).lower(), str(rec["version"]))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--path", action="append", default=[], help="read this directory only")
    args = parser.parse_args()
    paths: list[str] = args.path
    found = distributions(path=paths) if paths else distributions()
    out = sorted((record(d) for d in found), key=order)
    json.dump(out, sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())
