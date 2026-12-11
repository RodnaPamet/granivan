"""The entry of every Python child a TypeScript test starts (Step 0d2, spec 2.5.2).

G49's network guard does not reach a child process: this script installs it first, then runs
the named module as ``__main__``. It is started as ``python -I tests/py/guarded_main.py
<module> [args...]``; ``-I`` keeps the script's directory off sys.path, so netguard.py is
loaded by its file path. tests/helpers/python-child.ts is the one way a TS test starts it.
"""

from __future__ import annotations

import importlib.util
import os
import runpy
import sys
from pathlib import Path


def main() -> None:
    if len(sys.argv) < 2:
        sys.stderr.write("usage: guarded_main.py <module> [args...]\n")
        raise SystemExit(64)
    guard = Path(__file__).with_name("netguard.py")
    spec = importlib.util.spec_from_file_location("netguard", guard)
    if spec is None or spec.loader is None:
        raise SystemExit(70)
    netguard = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(netguard)
    netguard.install(os.environ)
    module = sys.argv[1]
    sys.argv = [module, *sys.argv[2:]]
    runpy.run_module(module, run_name="__main__", alter_sys=True)


if __name__ == "__main__":
    main()
