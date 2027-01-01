"""Typed configuration and secrets for a Python process (Step 0e, spec 2.4.6 and 2.5).

The Python twin of packages/runtime src/config (check.ts and read.ts), with the same
rules, the same order and the same refusal texts, proved by the shared ``loader``
vectors of evals/config/vectors.json. ``load_settings`` applies, in this order:

1. the YAML subset (``strict_yaml``);
2. the profile: present, one of dev/paper/live, allowed for the binding (paper: dev or
   paper; live: live), and ``dev`` set exactly when the profile is dev;
3. the ``binding`` key, when written, equals the process's binding;
4. every string value: not a connection string (spec 2.4.4), not a path in the secrets
   directory (spec 2.5.2); then ``""`` is unset, then the model validates (strict,
   unknown keys refuse, every key required), then the model's cross-key rules;
5. no string value carries the foreign binding token, and ``database.name`` (when the
   model has one) is ``granivan_<binding>``;
6. the secrets directory (spec 2.5.2's fixed order): a file with the foreign binding
   token, an undeclared file, a declared entry that is not a regular file, a mode other
   than 0400, a missing start-required file; then contents (1 to 4096 bytes, no NUL, CR
   or LF), two secrets with one value (compared by SHA-256), a configuration value equal
   to a secret.

Every refusal is a ``ConfigRefusalError`` naming a key path, a secret's file name or a line,
never a value. Validation errors are read from ``errors(include_input=False, ...)``,
never ``str(e)``, and every refusal is raised outside the ``except`` block that caught a
library error, so the library error is not its ``__context__``.

pydantic-settings' environment, ``.env`` and ``secrets_dir`` sources are all off:
``settings_customise_sources`` returns ``init_settings`` alone. Python services have no
live brake of their own: a broker service runs ``granivan_core.broker_services.begin_start``
(the brake, G31) before it calls ``load_settings`` (Step 1b).

``load_settings`` checks the secrets and returns the configuration only; a process that
needs a secret's value reads it after that with ``read_start_secret``, the same reader the
check used.
"""

from __future__ import annotations

import hashlib
import os
import posixpath
import re
import stat
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Final, Literal, NoReturn

from pydantic import BaseModel, ConfigDict, ValidationError
from pydantic_settings import BaseSettings, PydanticBaseSettingsSource, SettingsConfigDict

from granivan_core.binding_token import Binding, binding_tokens_in, other_binding, tokens_of
from granivan_core.errors import ConfigRefusalError, ErrorCodeLiteral
from granivan_core.strict_yaml import YamlMap, YamlValue, parse_strict_yaml

type Profile = Literal["dev", "paper", "live"]
type SecretPolicy = Literal[
    "start-required", "readiness-checked", "checked-if-present", "live-connection"
]

PROFILES: Final[tuple[Profile, ...]] = ("dev", "paper", "live")
RUN_SECRETS: Final = "/run/secrets"
RUN_SECRETS_PREFIX: Final = "/run/secrets/"
SECRET_MAX_BYTES: Final = 4096

_USER_PASSWORD: Final = re.compile(r"[^\s/@:]+:[^\s/@]*@")
_PASSWORD_KEYWORD: Final = re.compile(r"password=", re.IGNORECASE)


@dataclass(frozen=True)
class SecretDecl:
    """A secret a process declares: its file name under the secrets root, its policy
    (spec 2.5.1) and the binding token its name ends in."""

    name: str
    policy: SecretPolicy
    binding: Binding


class ConfigSection(BaseModel):
    """A nested section of a configuration file: strict, closed, every key required."""

    model_config = ConfigDict(strict=True, extra="forbid", frozen=True, hide_input_in_errors=True)


class GranivanSettings(BaseSettings):
    """The base of every Python process's configuration model.

    Only the values ``load_settings`` passes in are read: no environment variable, no
    ``.env`` file and no secrets directory. ``strict=True`` beside spec 2.4.6's keys, so
    ``"5432"`` is not read as a port and ``true`` is not read as 1.
    """

    model_config = SettingsConfigDict(
        extra="forbid",
        case_sensitive=True,
        hide_input_in_errors=True,
        env_prefix="",
        env_file=None,
        secrets_dir=None,
        validate_default=True,
        frozen=True,
        strict=True,
    )

    @classmethod
    def settings_customise_sources(
        cls,
        settings_cls: type[BaseSettings],
        init_settings: PydanticBaseSettingsSource,
        env_settings: PydanticBaseSettingsSource,
        dotenv_settings: PydanticBaseSettingsSource,
        file_secret_settings: PydanticBaseSettingsSource,
    ) -> tuple[PydanticBaseSettingsSource, ...]:
        return (init_settings,)

    def cross_key_problem(self) -> tuple[str, str] | None:
        """The first cross-key rule this configuration breaks, as (key path, reason).

        A model overrides it; the reason names keys only, never a value.
        """
        return None


def _refuse(
    code: ErrorCodeLiteral,
    detail: str,
    *,
    key_path: str | None = None,
    secret_name: str | None = None,
    file: str | None = None,
) -> NoReturn:
    raise ConfigRefusalError(code, detail, key_path=key_path, secret_name=secret_name, file=file)


type Leaf = str | int | bool


def leaves(data: YamlMap, prefix: str = "") -> list[tuple[str, Leaf]]:
    """Every leaf of a parsed document, with its dotted key path, in document order."""
    out: list[tuple[str, Leaf]] = []
    for k, v in data.items():
        p = k if prefix == "" else f"{prefix}.{k}"
        if isinstance(v, dict):
            out.extend(leaves(v, p))
        else:
            out.append((p, v))
    return out


def is_connection_string(value: str) -> bool:
    """A value that is, or carries, a database connection string (OD-91, spec 2.4.4)."""
    return (
        "://" in value
        or _USER_PASSWORD.search(value) is not None
        or _PASSWORD_KEYWORD.search(value) is not None
    )


def _resolve(p: str) -> str:
    """Node's path.resolve for an absolute path: lexical, and never a leading ``//``."""
    n = posixpath.normpath(p)
    return "/" + n.lstrip("/")


def names_secrets_path(value: str, root: Path) -> bool:
    """True when ``value`` names a path in the real secrets root or in ``root``."""
    if value.startswith(RUN_SECRETS_PREFIX) or value == RUN_SECRETS:
        return True
    if not value.startswith("/"):
        return False
    resolved = _resolve(value)
    r = _resolve(os.path.abspath(root))
    return resolved == r or resolved.startswith(f"{r}/")


def _without_empty_strings(data: YamlMap) -> YamlMap:
    out: YamlMap = {}
    for k, v in data.items():
        if v == "":
            continue
        out[k] = _without_empty_strings(v) if isinstance(v, dict) else v
    return out


def _has_path(data: YamlMap, loc: Sequence[int | str]) -> bool:
    cur: YamlValue = data
    for k in loc:
        if not isinstance(cur, dict) or str(k) not in cur:
            return False
        cur = cur[str(k)]
    return True


_OUT_OF_RANGE: Final = frozenset(
    {
        "greater_than",
        "greater_than_equal",
        "less_than",
        "less_than_equal",
        "string_too_short",
        "string_too_long",
    }
)


def _validation_refusal(err: ValidationError, data: YamlMap) -> tuple[str, str]:
    """The first validation error as (key path, reason): the location and the kind only."""
    first = err.errors(include_input=False, include_url=False, include_context=False)[0]
    loc = first["loc"]
    p = ".".join(str(x) for x in loc)
    kind = first["type"]
    if kind == "extra_forbidden":
        return p, f"unknown key {p}"
    if not _has_path(data, loc):
        return p, f"missing required key {p}"
    if kind.endswith("_type"):
        what = "has the wrong type"
    elif kind in _OUT_OF_RANGE:
        what = "is out of range"
    elif kind == "string_pattern_mismatch":
        what = "is malformed"
    else:
        what = "is not an allowed value"
    return p, f"{p} {what}"


def _check_profile(doc: YamlMap, binding: Binding, process: str, dev: bool) -> None:
    profile = doc.get("profile")
    if profile is None or profile == "":
        _refuse("CONFIG_REFUSED", "missing required key profile", key_path="profile")
    if not isinstance(profile, str) or profile not in PROFILES:
        _refuse("CONFIG_REFUSED", "profile is not an allowed value", key_path="profile")
    allowed = ("dev", "paper") if binding == "paper" else ("live",)
    if profile not in allowed:
        _refuse(
            "BINDING_MISMATCH",
            f"profile {profile} is not allowed for the {binding} process {process}",
            key_path="profile",
        )
    if profile == "dev" and not dev:
        _refuse("CONFIG_REFUSED", "profile dev needs --dev on the command line", key_path="profile")
    if profile != "dev" and dev:
        _refuse("CONFIG_REFUSED", "--dev needs profile dev", key_path="--dev")
    b = doc.get("binding")
    if isinstance(b, str) and b != "" and b != binding:
        _refuse(
            "BINDING_MISMATCH",
            f"binding does not match the process name {process}",
            key_path="binding",
        )


@dataclass(frozen=True)
class _SecretStat:
    is_file: bool
    is_symlink: bool
    mode: int
    size: int


@dataclass(frozen=True)
class _SecretsSnapshot:
    names: list[str]
    stats: dict[str, _SecretStat]
    contents: dict[str, bytes]


def _list_secrets_dir(root: Path) -> list[str]:
    try:
        return os.listdir(root)
    except FileNotFoundError:
        return []
    except OSError:
        pass
    _refuse("SECRET_FILE_INVALID", "the secrets directory cannot be listed")


def _read_declared(root: Path, declared: Sequence[SecretDecl], process: str, name: str) -> bytes:
    """The one reader of a secret's bytes: only a name this process declares start-required."""
    d = next((s for s in declared if s.name == name), None)
    if d is None or d.policy != "start-required":
        _refuse("SECRET_NOT_IN_ZONE", f"{process} may not read secret {name}", secret_name=name)
    data: bytes | None = None
    try:
        fd = os.open(root / name, os.O_RDONLY | os.O_NOFOLLOW)
        try:
            chunks: list[bytes] = []
            while chunk := os.read(fd, SECRET_MAX_BYTES + 1):
                chunks.append(chunk)
            data = b"".join(chunks)
        finally:
            os.close(fd)
    except OSError:
        data = None
    if data is None:
        _refuse("SECRET_FILE_INVALID", f"secret {name} cannot be read", secret_name=name)
    return data


def read_start_secret(root: Path, declared: Sequence[SecretDecl], process: str, name: str) -> str:
    """A start-required secret's value, after ``load_settings`` checked the directory.

    Only a name ``declared`` holds as start-required is read (SECRET_NOT_IN_ZONE
    otherwise); the bytes are read again and held to the contents rule (1 to 4096 bytes of
    UTF-8, no NUL, CR or LF), so a file swapped after the check is refused, never used.
    """
    raw = _read_declared(root, declared, process, name)
    text: str | None = None
    if 1 <= len(raw) <= SECRET_MAX_BYTES and not any(b in (0x00, 0x0A, 0x0D) for b in raw):
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            text = None
    if text is None:
        _refuse("SECRET_FILE_INVALID", f"secret {name} is not a valid value", secret_name=name)
    return text


def _snapshot(root: Path, declared: Sequence[SecretDecl], process: str) -> _SecretsSnapshot:
    names = _list_secrets_dir(root)
    stats: dict[str, _SecretStat] = {}
    contents: dict[str, bytes] = {}
    for d in declared:
        if d.policy not in ("start-required", "checked-if-present") or d.name not in names:
            continue
        st: os.stat_result | None = None
        try:
            st = os.lstat(root / d.name)
        except OSError:
            st = None
        if st is None:
            _refuse("SECRET_FILE_INVALID", f"secret {d.name} cannot be read", secret_name=d.name)
        s = _SecretStat(
            is_file=stat.S_ISREG(st.st_mode),
            is_symlink=stat.S_ISLNK(st.st_mode),
            mode=st.st_mode,
            size=st.st_size,
        )
        stats[d.name] = s
        if d.policy != "start-required" or not s.is_file or s.is_symlink or s.mode & 0o777 != 0o400:
            continue
        if s.size < 1 or s.size > SECRET_MAX_BYTES:
            continue
        contents[d.name] = _read_declared(root, declared, process, d.name)
    return _SecretsSnapshot(names=names, stats=stats, contents=contents)


def _sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def _check_secrets(
    declared: Sequence[SecretDecl],
    binding: Binding,
    process: str,
    secrets: _SecretsSnapshot,
    data: YamlMap,
) -> None:
    by_name = {d.name: d for d in declared}
    names = sorted(secrets.names)
    # 1. A file of the other binding.
    foreign = other_binding(binding)
    hit = next((n for n in names if foreign in tokens_of(n)), None)
    if hit is not None:
        _refuse(
            "SECRET_BINDING_MISMATCH",
            f"secret {hit} carries the binding token {foreign}",
            secret_name=hit,
        )
    # 2. A file this process does not declare.
    undeclared = next((n for n in names if n not in by_name), None)
    if undeclared is not None:
        _refuse(
            "SECRET_NOT_IN_ZONE",
            f"{undeclared} is not declared by {process}",
            secret_name=undeclared,
        )
    checked = sorted(
        (d for d in declared if d.policy in ("start-required", "checked-if-present")),
        key=lambda d: d.name,
    )
    present = [d for d in checked if d.name in names]
    # 3. A declared entry that is not a regular file.
    for d in present:
        st = secrets.stats.get(d.name)
        if st is None or st.is_symlink or not st.is_file:
            _refuse(
                "SECRET_FILE_INVALID", f"secret {d.name} is not a regular file", secret_name=d.name
            )
    # 4. The wrong mode.
    for d in present:
        if secrets.stats[d.name].mode & 0o777 != 0o400:
            _refuse("SECRET_FILE_MODE", f"secret {d.name} must have mode 0400", secret_name=d.name)
    # 5. A start-required file missing.
    for d in checked:
        if d.policy == "start-required" and d.name not in names:
            _refuse("CONFIG_REFUSED", f"secret {d.name} missing", secret_name=d.name)
    # Contents: size, and no NUL, CR or LF in a password (a key file may hold LF: PEM).
    digests: list[tuple[str, str]] = []
    for d in present:
        st = secrets.stats[d.name]
        if st.size < 1 or st.size > SECRET_MAX_BYTES:
            _refuse(
                "SECRET_FILE_INVALID",
                f"secret {d.name} must hold 1 to {SECRET_MAX_BYTES} bytes",
                secret_name=d.name,
            )
        if d.policy != "start-required":
            continue
        raw = secrets.contents.get(d.name)
        if raw is None or len(raw) != st.size:
            _refuse(
                "SECRET_FILE_INVALID",
                f"secret {d.name} could not be read whole",
                secret_name=d.name,
            )
        if any(b in (0x00, 0x0A, 0x0D) for b in raw):
            _refuse(
                "SECRET_FILE_INVALID", f"secret {d.name} holds a NUL, CR or LF", secret_name=d.name
            )
        digests.append((d.name, _sha256(raw)))
    for i, (a, da) in enumerate(digests):
        for b, db in digests[i + 1 :]:
            if da == db:
                _refuse("CONFIG_REFUSED", f"secrets {a} and {b} hold the same value", secret_name=a)
    for key_path, v in leaves(data):
        if not isinstance(v, str):
            continue
        dv = _sha256(v.encode("utf-8"))
        same = next((n for n, d in digests if d == dv), None)
        if same is not None:
            _refuse(
                "CONFIG_REFUSED",
                f"{key_path} holds the value of secret {same}",
                key_path=key_path,
                secret_name=same,
            )


def _read_config_text(config_path: Path) -> str:
    if not config_path.is_absolute():
        _refuse("CONFIG_REFUSED", "config_path must be an absolute path", key_path="--config")
    text: str | None = None
    try:
        # latin-1 maps each byte to one character, so the subset's byte check sees every byte.
        text = config_path.read_bytes().decode("latin-1")
    except OSError:
        text = None
    if text is None:
        _refuse(
            "CONFIG_REFUSED",
            f"{config_path.name}: the configuration file cannot be read",
            file=config_path.name,
        )
    return text


def load_settings[T: GranivanSettings](
    model: type[T],
    *,
    config_path: Path,
    secrets_root: Path,
    declared: Sequence[SecretDecl],
    binding: Binding,
    process: str,
    dev: bool = False,
) -> T:
    """Read, check and validate one process's configuration and secrets (spec 2.4.6).

    ``model`` is the schema of the profile the file names: a dev model when ``dev`` is
    set (the profile check refuses a dev profile without ``dev``, and ``dev`` without a
    dev profile, before the model runs). ``process`` is the process name refusals cite.
    """
    file = config_path.name
    doc = parse_strict_yaml(_read_config_text(config_path), file)
    _check_profile(doc, binding, process, dev)

    # Connection strings and secret paths in any value, then "" as unset, then the model.
    foreign = other_binding(binding)
    for key_path, v in leaves(doc):
        if not isinstance(v, str):
            continue
        if is_connection_string(v):
            _refuse("CONFIG_REFUSED", f"{key_path}: a connection string", key_path=key_path)
        if names_secrets_path(v, secrets_root):
            code: ErrorCodeLiteral = (
                "SECRET_BINDING_MISMATCH"
                if foreign in binding_tokens_in(v)
                else "SECRET_NOT_IN_ZONE"
            )
            _refuse(code, f"{key_path} names a path in the secrets directory", key_path=key_path)
    data = _without_empty_strings(doc)
    settings: T | None = None
    problem: tuple[str, str] | None = None
    try:
        settings = model(**data)
    except ValidationError as err:
        problem = _validation_refusal(err, data)
    if settings is None:
        key_path, reason = problem if problem is not None else ("", "is not an allowed value")
        _refuse("CONFIG_REFUSED", reason, key_path=key_path)
    cross = settings.cross_key_problem()
    if cross is not None:
        _refuse("CONFIG_REFUSED", cross[1], key_path=cross[0])

    # Foreign binding tokens, and the database name.
    for key_path, v in leaves(data):
        if isinstance(v, str) and foreign in binding_tokens_in(v):
            _refuse(
                "DATABASE_BINDING_MISMATCH" if key_path == "database.name" else "BINDING_MISMATCH",
                f"{key_path} carries the binding token {foreign}",
                key_path=key_path,
            )
    database = data.get("database")
    if isinstance(database, dict) and database.get("name") != f"granivan_{binding}":
        _refuse(
            "DATABASE_BINDING_MISMATCH",
            f"database.name must be granivan_{binding}",
            key_path="database.name",
        )

    _check_secrets(declared, binding, process, _snapshot(secrets_root, declared, process), data)
    return settings
