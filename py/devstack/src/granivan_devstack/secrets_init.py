"""The dev stack's secrets volume, before Postgres starts (Step 1a2).

``python -m granivan_devstack.secrets_init <volume root>``

It makes the layout every other service mounts a part of, in the stack's own Docker volume
(never a host directory, never the repository):

- ``postgres/pg-superuser``: a throwaway superuser password, 0400, owned by the image's
  ``postgres`` user (uid 999) so its entrypoint can read it. Made once; kept on a restart.
- ``db/``: 0700, empty: the role bootstrap writes one password file per role here.
- ``proc/``: 0700: the database setup copies each zone service's own files into
  ``proc/<process>/``, the only part of the volume that service mounts (G28).

Run as root inside the stack. The values are random per stack and never leave the volume.
"""

from __future__ import annotations

import os
import secrets
import sys
from pathlib import Path
from typing import Final

POSTGRES_UID: Final = 999  # the postgres user of the official image


def init(root: Path, *, postgres_uid: int = POSTGRES_UID) -> None:
    for d in ("postgres", "db", "proc"):
        (root / d).mkdir(parents=True, exist_ok=True)
        os.chmod(root / d, 0o700)
    os.chmod(root, 0o700)
    os.chown(root / "postgres", postgres_uid, postgres_uid)
    su = root / "postgres" / "pg-superuser"
    if not su.exists():
        fd = os.open(su, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o400)
        with os.fdopen(fd, "w", encoding="ascii") as f:
            f.write(secrets.token_hex(32))
    os.chown(su, postgres_uid, postgres_uid)
    os.chmod(su, 0o400)


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1:
        sys.stderr.write("usage: python -m granivan_devstack.secrets_init <volume root>\n")
        return 2
    init(Path(args[0]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
