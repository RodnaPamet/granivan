"""Content ids (architecture section 4.1); twin of packages/core content-id.ts.

contentId = SHA-256(domain || 0x00 || canonical_json(value)), lowercase hex. The domain
tag names the object kind and version ("granivan.proposal/1"), so two kinds with the
same canonical bytes never share an id. "granivan.ledger-record/<n>" is reserved for the
ledger record hash of Step 0d, which is built from length-prefixed fields; every version
of that kind is refused.
"""

from __future__ import annotations

import hashlib
import re
from typing import Final

from granivan_core.canonical_json import canonical_json

CONTENT_ID_DOMAIN_INVALID: Final = "CONTENT_ID_DOMAIN_INVALID"
CONTENT_ID_DOMAIN_RESERVED: Final = "CONTENT_ID_DOMAIN_RESERVED"

CONTENT_ID_DOMAIN_RE: Final = re.compile(
    r"granivan\.[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*/[1-9][0-9]*", re.ASCII
)
RESERVED_LEDGER_RECORD_KIND: Final = "granivan.ledger-record"


class ContentIdError(ValueError):
    """A domain tag contentId refuses. ``code`` names the refusal."""

    def __init__(self, code: str, domain: object, reason: str) -> None:
        super().__init__(f"{code}: {domain!r} {reason}")
        self.code = code


def assert_content_id_domain(domain: object) -> str:
    if type(domain) is not str or CONTENT_ID_DOMAIN_RE.fullmatch(domain) is None:
        raise ContentIdError(
            CONTENT_ID_DOMAIN_INVALID, domain, "is not a domain tag (granivan.<kind>/<version>)"
        )
    if domain.startswith(f"{RESERVED_LEDGER_RECORD_KIND}/"):
        raise ContentIdError(
            CONTENT_ID_DOMAIN_RESERVED, domain, "is reserved for the ledger record hash (Step 0d)"
        )
    return domain


def content_id(domain: str, value: object) -> str:
    """SHA-256(domain || 0x00 || canonical_json(value)), lowercase hex."""
    assert_content_id_domain(domain)
    digest = hashlib.sha256()
    digest.update(domain.encode("ascii"))
    digest.update(b"\x00")
    digest.update(canonical_json(value))
    return digest.hexdigest()
