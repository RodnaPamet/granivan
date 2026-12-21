"""The gateway's daily restart as a planned outage (Step 1b0 item 5; §6.4.3, MH-10; G3).

IB Gateway restarts once a day at the configured time (IBC ``AutoRestartTime``, read in
the gateway's time zone, America/New_York). From ``window_before_minutes`` before that
time to ``window_after_minutes`` after it, ibkr-read answers every read as failed
(BROKER_CALL_FAILED, which the Validator records as BROKER_READ_FAILED) and does not touch
the gateway. The order service refuses every send in its own window with
GATEWAY_RESTART_WINDOW (Step 1b2; §6.4.3's 10 minutes).

The instant comes from the injected clock (G3): this module converts it to New York time
with the IANA zone database (zoneinfo, the ``tzdata`` package when the system has none) and
never reads a clock itself. A window that crosses midnight is found from the restart times
of the day before, the day itself and the day after.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Final
from zoneinfo import ZoneInfo

from granivan_broker_ibkr.settings import DailyRestart
from granivan_core.instant import Instant

GATEWAY_TIME_ZONE: Final = "America/New_York"
_EPOCH: Final = datetime(1970, 1, 1, tzinfo=UTC)
_ZONE: Final = ZoneInfo(GATEWAY_TIME_ZONE)


def _datetime_of(at: Instant) -> datetime:
    return _EPOCH + timedelta(microseconds=at.micros_since(Instant.from_epoch_micros(0)))


def restart_instants(at: Instant, restart: DailyRestart) -> list[datetime]:
    """The restarts of the New York days around ``at`` (the day before, of, and after)."""
    hour, minute = (int(p) for p in restart.time_et.split(":"))
    day = _datetime_of(at).astimezone(_ZONE).date()
    out: list[datetime] = []
    for offset in (-1, 0, 1):
        d = day + timedelta(days=offset)
        out.append(datetime(d.year, d.month, d.day, hour, minute, tzinfo=_ZONE))
    return out


def in_restart_window(at: Instant, restart: DailyRestart) -> bool:
    """True when ``at`` lies in [restart - before, restart + after) of some day."""
    now = _datetime_of(at)
    before = timedelta(minutes=restart.window_before_minutes)
    after = timedelta(minutes=restart.window_after_minutes)
    return any(r - before <= now < r + after for r in restart_instants(at, restart))


def ibc_restart_time(restart: DailyRestart) -> str:
    """The restart time in IBC's ``AutoRestartTime`` form, ``hh:mm AM`` or ``hh:mm PM``."""
    hour, minute = (int(p) for p in restart.time_et.split(":"))
    suffix = "AM" if hour < 12 else "PM"
    twelve = hour % 12 or 12
    return f"{twelve:02d}:{minute:02d} {suffix}"
