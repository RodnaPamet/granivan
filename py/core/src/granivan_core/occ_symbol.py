"""The OCC (OSI) option symbol (Step 0b2; MK-27, MK-28); twin of
packages/core/src/occ-symbol.ts.

Root of 1 to 6 [A-Z0-9] right-padded to 6, YYMMDD (20YY), C or P, strike x 1000 in 8
digits: 21 characters. COMPACT leaves the root unpadded and is accepted only from a source
MK-28 says sends it; the caller names the source and the map decides the form. The symbol
carries no multiplier, style or settlement, and this module does not import contract_id:
a ContractId is never built from a symbol (G2).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final, Literal

from granivan_core.decimals import Dec
from granivan_core.instant import CalendarDate, TimeError

OCC_SYMBOL_INVALID: Final = "OCC_SYMBOL_INVALID"

Right = Literal["CALL", "PUT"]
RIGHTS: Final[tuple[Right, ...]] = ("CALL", "PUT")
OccSymbolForm = Literal["PADDED", "COMPACT"]
OccSymbolSource = Literal["occ", "cboe", "ibkr_fix", "alpaca"]

# Which form each source sends. Every entry cites MK-28; a new entry needs MK-28 first.
OCC_SYMBOL_SOURCE_FORMS: Final[dict[OccSymbolSource, OccSymbolForm]] = {
    "occ": "PADDED",
    "cboe": "PADDED",
    "ibkr_fix": "PADDED",
    "alpaca": "COMPACT",
}

_ROOT_RE: Final = re.compile(r"[A-Z0-9]{1,6}", re.ASCII)
_PADDED_ROOT_RE: Final = re.compile(r"[A-Z0-9]{1,6} *", re.ASCII)
_DATE_RE: Final = re.compile(r"[0-9]{6}", re.ASCII)
_STRIKE_RE: Final = re.compile(r"[0-9]{8}", re.ASCII)
_TAIL: Final = 15
_STRIKE_MAX: Final = 99_999_999


class OccSymbolError(ValueError):
    """OCC_SYMBOL_INVALID with ``reason`` LENGTH, ROOT, DATE, RIGHT or STRIKE."""

    code: Final = OCC_SYMBOL_INVALID

    def __init__(self, reason: str, detail: str) -> None:
        super().__init__(f"{OCC_SYMBOL_INVALID} ({reason}): {detail!r}")
        self.reason = reason


@dataclass(frozen=True, slots=True)
class OccSymbol:
    root: str
    expiry: CalendarDate
    right: Right
    strike: Dec


def _tail(root: str, tail: str, text: str) -> OccSymbol:
    date, right, strike = tail[:6], tail[6:7], tail[7:]
    if _DATE_RE.fullmatch(date) is None:
        raise OccSymbolError("DATE", text)
    try:
        expiry = CalendarDate.parse(f"20{date[:2]}-{date[2:4]}-{date[4:6]}")
    except TimeError:
        raise OccSymbolError("DATE", text) from None
    if right not in ("C", "P"):
        raise OccSymbolError("RIGHT", text)
    if _STRIKE_RE.fullmatch(strike) is None:
        raise OccSymbolError("STRIKE", text)
    return OccSymbol(
        root, expiry, "CALL" if right == "C" else "PUT", Dec.from_unscaled(int(strike), 3)
    )


def _parse_occ_symbol(text: object, form: OccSymbolForm) -> OccSymbol:
    """Module-private: callers name a source with parse_occ_symbol_from."""
    if type(text) is not str:
        raise OccSymbolError("LENGTH", repr(text))
    if form == "PADDED":
        if len(text) != 21:
            raise OccSymbolError("LENGTH", text)
        field = text[:6]
        if _PADDED_ROOT_RE.fullmatch(field) is None:
            raise OccSymbolError("ROOT", text)
        return _tail(field.rstrip(" "), text[6:], text)
    if not _TAIL + 1 <= len(text) <= _TAIL + 6:
        raise OccSymbolError("LENGTH", text)
    root = text[: len(text) - _TAIL]
    if _ROOT_RE.fullmatch(root) is None:
        raise OccSymbolError("ROOT", text)
    return _tail(root, text[len(text) - _TAIL :], text)


def parse_occ_symbol_from(source: OccSymbolSource, text: object) -> OccSymbol:
    """Reads a symbol in the form ``source`` sends (OCC_SYMBOL_SOURCE_FORMS)."""
    if source not in OCC_SYMBOL_SOURCE_FORMS:
        raise TypeError(f"{source!r} is not a known OCC symbol source")
    return _parse_occ_symbol(text, OCC_SYMBOL_SOURCE_FORMS[source])


def format_occ_symbol(symbol: OccSymbol, form: OccSymbolForm) -> str:
    """Writes either form; refuses what the format cannot hold with OCC_SYMBOL_INVALID."""
    if _ROOT_RE.fullmatch(symbol.root) is None:
        raise OccSymbolError("ROOT", symbol.root)
    d = symbol.expiry
    if not 2000 <= d.year <= 2099:
        raise OccSymbolError("DATE", str(d))
    if symbol.right not in RIGHTS:
        raise OccSymbolError("RIGHT", str(symbol.right))
    if symbol.strike.sign() < 0 or symbol.strike.fraction_digits() > 3:
        raise OccSymbolError("STRIKE", str(symbol.strike))
    thousandths = symbol.strike.to_unscaled(3)
    if thousandths > _STRIKE_MAX:
        raise OccSymbolError("STRIKE", str(symbol.strike))
    root = symbol.root.ljust(6) if form == "PADDED" else symbol.root
    right = "C" if symbol.right == "CALL" else "P"
    return f"{root}{d.year % 100:02d}{d.month:02d}{d.day:02d}{right}{thousandths:08d}"
