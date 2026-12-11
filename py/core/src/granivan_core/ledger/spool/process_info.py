"""Who a process is, for the spool lock (Step 0d2, the twin of
packages/ledger/src/spool/process-info.ts): its PID, its start time as a token (so a reused
PID does not inherit a dead process's lock), the boot it runs in, its PID namespace and its
host name. The tokens are the same strings TypeScript reads, so a lock written by one
language is judged correctly by the other.
"""

from __future__ import annotations

import errno
import os
import re
import socket
import subprocess
import sys
from typing import Final, Protocol


class ProcessInfo(Protocol):
    def pid(self) -> int: ...

    def start_token(self, pid: int) -> str | None:
        """A file-name-safe token of the process's start time, or None when no such process."""
        ...

    def boot_id(self) -> str: ...

    def pid_ns(self) -> str:
        """The PID namespace, e.g. pid:[4026531836] (Linux), or 'macos'."""
        ...

    def host(self) -> str: ...

    def signalable(self, pid: int) -> bool:
        """kill(pid, 0): alive when it succeeds or fails EPERM, dead on ESRCH."""
        ...


def signalable(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except OSError as err:
        return err.errno == errno.EPERM
    return True


_DIGITS = re.compile(r"[0-9]+")


def linux_start_token(stat_text: str) -> str | None:
    """Field 22 (starttime, clock ticks since boot) of /proc/<pid>/stat, read after the last ')'."""
    close = stat_text.rfind(")")
    if close < 0:
        return None
    fields = stat_text[close + 2 :].split()
    if len(fields) < 20:
        return None
    t = fields[19]
    return t if _DIGITS.fullmatch(t) is not None else None


class LinuxProcessInfo:
    def pid(self) -> int:
        return os.getpid()

    def start_token(self, pid: int) -> str | None:
        try:
            with open(f"/proc/{pid}/stat", encoding="utf-8") as f:
                return linux_start_token(f.read())
        except (OSError, UnicodeDecodeError):
            return None

    def boot_id(self) -> str:
        with open("/proc/sys/kernel/random/boot_id", encoding="utf-8") as f:
            return f.read().strip()

    def pid_ns(self) -> str:
        return os.readlink("/proc/self/ns/pid")

    def host(self) -> str:
        return socket.gethostname()

    def signalable(self, pid: int) -> bool:
        return signalable(pid)


_NON_ALNUM = re.compile(r"[^A-Za-z0-9]+")


class MacProcessInfo:
    """Developer machines only (production runs Linux, OD-32). ``ps -o lstart=`` has
    one-second resolution: a PID reused within the same second looks alive, and the lock then
    refuses (it fails safe). Not probed on a Mac."""

    def pid(self) -> int:
        return os.getpid()

    def start_token(self, pid: int) -> str | None:
        try:
            out = subprocess.run(  # noqa: S603 - a fixed command; no shell
                ["/bin/ps", "-o", "lstart=", "-p", str(pid)],
                capture_output=True,
                text=True,
                check=True,
                env={"LC_ALL": "C", "PATH": "/bin:/usr/bin"},
            ).stdout.strip()
        except (OSError, subprocess.CalledProcessError):
            return None
        return None if out == "" else _NON_ALNUM.sub("-", out)

    def boot_id(self) -> str:
        return subprocess.run(
            ["/usr/sbin/sysctl", "-n", "kern.boottime"],
            capture_output=True,
            text=True,
            check=True,
            env={"PATH": "/usr/sbin:/sbin:/bin:/usr/bin"},
        ).stdout.strip()

    def pid_ns(self) -> str:
        return "macos"

    def host(self) -> str:
        return socket.gethostname()

    def signalable(self, pid: int) -> bool:
        return signalable(pid)


LINUX_PROCESS_INFO: Final[ProcessInfo] = LinuxProcessInfo()
MAC_PROCESS_INFO: Final[ProcessInfo] = MacProcessInfo()


def default_process_info() -> ProcessInfo:
    return MAC_PROCESS_INFO if sys.platform == "darwin" else LINUX_PROCESS_INFO


_PID_NS = re.compile(r"pid:\[([0-9]+)\]")


def pid_ns_key(pid_ns: str) -> str:
    """The inode of a PID namespace link (pid:[4026531836] -> 4026531836); the text otherwise."""
    m = _PID_NS.fullmatch(pid_ns)
    return m.group(1) if m is not None else _NON_ALNUM.sub("-", pid_ns)
