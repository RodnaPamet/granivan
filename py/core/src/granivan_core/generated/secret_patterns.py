# Generated from .secret-patterns by `npm run secret-patterns:generate`. Do not edit.
# ruff: noqa: E501
"""The rules of .secret-patterns, by id.

Each rule is matched per line: Python compiles ``source`` with re.ASCII and ``flags``,
JavaScript with ``flags`` only (.secret-patterns says why).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final


@dataclass(frozen=True)
class SecretRule:
    id: str
    source: str
    flags: str


SECRET_RULES: Final[tuple[SecretRule, ...]] = (
    SecretRule(
        id="alpaca-key-id",
        source="(?:(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?(?:api[_.-]?)?key)[A-Za-z0-9_.-]{0,12}[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*[\"'\\x60](?=[A-Za-z0-9]*[0-9])(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9][A-Za-z0-9]{11,}[\"'\\x60]|^[ \\t]*(?:-[ \\t]+)?(?:export[ \\t]+)?[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?(?:api[_.-]?)?key)[A-Za-z0-9_.-]{0,12}[ \\t]*[:=][ \\t]*(?=[A-Za-z0-9]*[0-9])(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9][A-Za-z0-9]{11,}(?![^ \\t#])|(?:(?<=[ \\t,;(\\[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?(?:api[_.-]?)?key)[A-Za-z0-9_.-]{0,12}=(?=[A-Za-z0-9]*[0-9])(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9][A-Za-z0-9]{11,}(?![^ \\t\"'\\x60\\\\#;])|(?:(?<=[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?(?:api[_.-]?)?key)[A-Za-z0-9_.-]{0,12}:[ \\t]*(?=[A-Za-z0-9]*[0-9])(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9][A-Za-z0-9]{11,}(?![^ \\t\"'\\x60\\\\#;},]))",
        flags="",
    ),
    SecretRule(
        id="alpaca-secret-key",
        source="(?:(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?(?:api[_.-]?)?secret)[A-Za-z0-9_.-]{0,12}[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*[\"'\\x60](?=[A-Za-z0-9/+=_-]*[0-9])(?=[A-Za-z0-9/+=_-]*[A-Za-z])[A-Za-z0-9+=_-][A-Za-z0-9/+=_-]{19,}[\"'\\x60]|^[ \\t]*(?:-[ \\t]+)?(?:export[ \\t]+)?[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?(?:api[_.-]?)?secret)[A-Za-z0-9_.-]{0,12}[ \\t]*[:=][ \\t]*(?=[A-Za-z0-9+=_-]*[0-9])(?=[A-Za-z0-9+=_-]*[A-Za-z])[A-Za-z0-9+=_-][A-Za-z0-9+=_-]{19,}(?![^ \\t#])|(?:(?<=[ \\t,;(\\[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?(?:api[_.-]?)?secret)[A-Za-z0-9_.-]{0,12}=(?=[A-Za-z0-9+=_-]*[0-9])(?=[A-Za-z0-9+=_-]*[A-Za-z])[A-Za-z0-9+=_-][A-Za-z0-9+=_-]{19,}(?![^ \\t\"'\\x60\\\\#;])|(?:(?<=[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?(?:api[_.-]?)?secret)[A-Za-z0-9_.-]{0,12}:[ \\t]*(?=[A-Za-z0-9+=_-]*[0-9])(?=[A-Za-z0-9+=_-]*[A-Za-z])[A-Za-z0-9+=_-][A-Za-z0-9+=_-]{19,}(?![^ \\t\"'\\x60\\\\#;},]))",
        flags="",
    ),
    SecretRule(
        id="alpaca-account-number",
        source="(?:(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?acc(?:oun)?t(?:[_.-]?(?:id|no|num|number))?(?:[_.-]?(?:paper|live))?)[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*[\"'\\x60](?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{6,32}[\"'\\x60]|^[ \\t]*(?:-[ \\t]+)?(?:export[ \\t]+)?[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?acc(?:oun)?t(?:[_.-]?(?:id|no|num|number))?(?:[_.-]?(?:paper|live))?)[ \\t]*[:=][ \\t]*(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{6,32}(?![^ \\t#])|(?:(?<=[ \\t,;(\\[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?acc(?:oun)?t(?:[_.-]?(?:id|no|num|number))?(?:[_.-]?(?:paper|live))?)=(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{6,32}(?![^ \\t\"'\\x60\\\\#;])|(?:(?<=[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:apca|alpaca)[_.-]?(?:(?:paper|live)[_.-]?)?acc(?:oun)?t(?:[_.-]?(?:id|no|num|number))?(?:[_.-]?(?:paper|live))?):[ \\t]*(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{6,32}(?![^ \\t\"'\\x60\\\\#;},]))",
        flags="",
    ),
    SecretRule(
        id="ibkr-username",
        source="(?:(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?(?:user[_.-]?(?:id|name)?|login[_.-]?(?:id|name)?))[A-Za-z0-9_.-]{0,12}[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*[\"'\\x60](?=[A-Za-z0-9._@-]*[a-z])[A-Za-z0-9][A-Za-z0-9._@-]{3,63}[\"'\\x60]|^[ \\t]*(?:-[ \\t]+)?(?:export[ \\t]+)?[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?(?:user[_.-]?(?:id|name)?|login[_.-]?(?:id|name)?))[A-Za-z0-9_.-]{0,12}[ \\t]*[:=][ \\t]*(?=[A-Za-z0-9_@-]*[a-z])[A-Za-z0-9][A-Za-z0-9_@-]{3,63}(?![^ \\t#])|(?:(?<=[ \\t,;(\\[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?(?:user[_.-]?(?:id|name)?|login[_.-]?(?:id|name)?))[A-Za-z0-9_.-]{0,12}=(?=[A-Za-z0-9_@-]*[a-z])[A-Za-z0-9][A-Za-z0-9_@-]{3,63}(?![^ \\t\"'\\x60\\\\#;])|(?:(?<=[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?(?:user[_.-]?(?:id|name)?|login[_.-]?(?:id|name)?))[A-Za-z0-9_.-]{0,12}:[ \\t]*(?=[A-Za-z0-9_@-]*[a-z])[A-Za-z0-9][A-Za-z0-9_@-]{3,63}(?![^ \\t\"'\\x60\\\\#;},]))",
        flags="",
    ),
    SecretRule(
        id="ibkr-password",
        source="(?:(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?(?:password|passwd|pass|pwd))[A-Za-z0-9_.-]{0,12}[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*(?:\"(?=[^\"]*[0-9])(?=[^\"]*[A-Za-z])[^\"$<{ \\t][^\"]{5,}\"|'(?=[^']*[0-9])(?=[^']*[A-Za-z])[^'$<{ \\t][^']{5,}'|\\x60(?=[^\\x60]*[0-9])(?=[^\\x60]*[A-Za-z])[^\\x60$<{ \\t][^\\x60]{5,}\\x60)|^[ \\t]*(?:-[ \\t]+)?(?:export[ \\t]+)?[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?(?:password|passwd|pass|pwd))[A-Za-z0-9_.-]{0,12}[ \\t]*[:=][ \\t]*(?=[^ \\t\"'\\x60(),;]*[0-9])(?=[^ \\t\"'\\x60(),;]*[A-Za-z])[^ \\t\"'\\x60(),;$<{#][^ \\t\"'\\x60(),;]{5,}(?![^ \\t#])|(?:(?<=[ \\t,;(\\[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?(?:password|passwd|pass|pwd))[A-Za-z0-9_.-]{0,12}=(?=[^ \\t\"'\\x60(),;]*[0-9])(?=[^ \\t\"'\\x60(),;]*[A-Za-z])[^ \\t\"'\\x60(),;$<{#][^ \\t\"'\\x60(),;]{5,}(?![^ \\t\"'\\x60\\\\#;])|(?:(?<=[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?(?:password|passwd|pass|pwd))[A-Za-z0-9_.-]{0,12}:[ \\t]*(?=[^ \\t\"'\\x60(),;]*[0-9])(?=[^ \\t\"'\\x60(),;]*[A-Za-z])[^ \\t\"'\\x60(),;$<{#][^ \\t\"'\\x60(),;]{5,}(?![^ \\t\"'\\x60\\\\#;},]))",
        flags="",
    ),
    SecretRule(
        id="ibkr-account-id",
        source="(?:(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?acc(?:oun)?t(?:[_.-]?(?:id|no|num|number))?)[A-Za-z0-9_.-]{0,12}[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*[\"'\\x60][A-Za-z]{0,4}[0-9]{5,12}[\"'\\x60]|^[ \\t]*(?:-[ \\t]+)?(?:export[ \\t]+)?[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?acc(?:oun)?t(?:[_.-]?(?:id|no|num|number))?)[A-Za-z0-9_.-]{0,12}[ \\t]*[:=][ \\t]*[A-Za-z]{0,4}[0-9]{5,12}(?![^ \\t#])|(?:(?<=[ \\t,;(\\[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?acc(?:oun)?t(?:[_.-]?(?:id|no|num|number))?)[A-Za-z0-9_.-]{0,12}=[A-Za-z]{0,4}[0-9]{5,12}(?![^ \\t\"'\\x60\\\\#;])|(?:(?<=[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:ibkr|ibc|tws|ib)[_.-]?(?:(?:paper|live)[_.-]?)?acc(?:oun)?t(?:[_.-]?(?:id|no|num|number))?)[A-Za-z0-9_.-]{0,12}:[ \\t]*[A-Za-z]{0,4}[0-9]{5,12}(?![^ \\t\"'\\x60\\\\#;},]))",
        flags="",
    ),
    SecretRule(
        id="ibkr-account-number",
        source="(?<![A-Za-z0-9_$-])(?i:(?:(?:clearing|customer)[_.-]?)?acc(?:oun)?t(?:s?[_.-]?list|[_.-]?(?:id|code|no|num|number|name))?)[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*[\"'\\x60]?[A-Z]{1,4}[0-9]{5,12}(?![A-Za-z0-9_-])",
        flags="",
    ),
    SecretRule(
        id="thetadata-credential",
        source="(?:(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:theta[_.-]?(?:data|terminal)[_.-]?(?:user(?:[_.-]?name)?|e?mail|login|pass(?:word)?|passwd|pwd|(?:api[_.-]?)?key|token|secret))[A-Za-z0-9_.-]{0,12}[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*(?:\"(?=[^\"]*[0-9@])(?=[^\"]*[A-Za-z])[^\"$<{ \\t][^\"]{5,}\"|'(?=[^']*[0-9@])(?=[^']*[A-Za-z])[^'$<{ \\t][^']{5,}'|\\x60(?=[^\\x60]*[0-9@])(?=[^\\x60]*[A-Za-z])[^\\x60$<{ \\t][^\\x60]{5,}\\x60)|^[ \\t]*(?:-[ \\t]+)?(?:export[ \\t]+)?[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:theta[_.-]?(?:data|terminal)[_.-]?(?:user(?:[_.-]?name)?|e?mail|login|pass(?:word)?|passwd|pwd|(?:api[_.-]?)?key|token|secret))[A-Za-z0-9_.-]{0,12}[ \\t]*[:=][ \\t]*(?=[^ \\t\"'\\x60(),;]*[0-9@])(?=[^ \\t\"'\\x60(),;]*[A-Za-z])[^ \\t\"'\\x60(),;$<{#][^ \\t\"'\\x60(),;]{5,}(?![^ \\t#])|(?:(?<=[ \\t,;(\\[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:theta[_.-]?(?:data|terminal)[_.-]?(?:user(?:[_.-]?name)?|e?mail|login|pass(?:word)?|passwd|pwd|(?:api[_.-]?)?key|token|secret))[A-Za-z0-9_.-]{0,12}=(?=[^ \\t\"'\\x60(),;]*[0-9@])(?=[^ \\t\"'\\x60(),;]*[A-Za-z])[^ \\t\"'\\x60(),;$<{#][^ \\t\"'\\x60(),;]{5,}(?![^ \\t\"'\\x60\\\\#;])|(?:(?<=[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:theta[_.-]?(?:data|terminal)[_.-]?(?:user(?:[_.-]?name)?|e?mail|login|pass(?:word)?|passwd|pwd|(?:api[_.-]?)?key|token|secret))[A-Za-z0-9_.-]{0,12}:[ \\t]*(?=[^ \\t\"'\\x60(),;]*[0-9@])(?=[^ \\t\"'\\x60(),;]*[A-Za-z])[^ \\t\"'\\x60(),;$<{#][^ \\t\"'\\x60(),;]{5,}(?![^ \\t\"'\\x60\\\\#;},]))",
        flags="",
    ),
    SecretRule(
        id="anthropic-api-key",
        source="(?<![A-Za-z0-9_-])sk-ant-[A-Za-z0-9_-]{32,}",
        flags="",
    ),
    SecretRule(
        id="jev-api-key",
        source="(?:(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:jev|typesafe|system[_.-]?(?:one|1))[_.-]?(?:api[_.-]?)?(?:key|token|secret))[A-Za-z0-9_.-]{0,12}[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*[\"'\\x60](?=[A-Za-z0-9._~+/=-]*[0-9])(?=[A-Za-z0-9._~+/=-]*[A-Za-z])[A-Za-z0-9_~+=-][A-Za-z0-9._~+/=-]{19,}[\"'\\x60]|^[ \\t]*(?:-[ \\t]+)?(?:export[ \\t]+)?[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:jev|typesafe|system[_.-]?(?:one|1))[_.-]?(?:api[_.-]?)?(?:key|token|secret))[A-Za-z0-9_.-]{0,12}[ \\t]*[:=][ \\t]*(?=[A-Za-z0-9_~+=-]*[0-9])(?=[A-Za-z0-9_~+=-]*[A-Za-z])[A-Za-z0-9_~+=-][A-Za-z0-9_~+=-]{19,}(?![^ \\t#])|(?:(?<=[ \\t,;(\\[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:jev|typesafe|system[_.-]?(?:one|1))[_.-]?(?:api[_.-]?)?(?:key|token|secret))[A-Za-z0-9_.-]{0,12}=(?=[A-Za-z0-9_~+=-]*[0-9])(?=[A-Za-z0-9_~+=-]*[A-Za-z])[A-Za-z0-9_~+=-][A-Za-z0-9_~+=-]{19,}(?![^ \\t\"'\\x60\\\\#;])|(?:(?<=[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?:(?<![A-Za-z])|(?<=[a-z0-9])(?=[A-Z]))(?i:(?:jev|typesafe|system[_.-]?(?:one|1))[_.-]?(?:api[_.-]?)?(?:key|token|secret))[A-Za-z0-9_.-]{0,12}:[ \\t]*(?=[A-Za-z0-9_~+=-]*[0-9])(?=[A-Za-z0-9_~+=-]*[A-Za-z])[A-Za-z0-9_~+=-][A-Za-z0-9_~+=-]{19,}(?![^ \\t\"'\\x60\\\\#;},]))",
        flags="",
    ),
    SecretRule(
        id="pem-private-key",
        source="-----BEGIN[ ](?:[A-Z0-9]+[ ]){0,4}PRIVATE[ ]KEY",
        flags="",
    ),
    SecretRule(
        id="ed25519-pkcs8-hex",
        source="(?i:30[0-9a-f]{2}02010[01]300506032b657004220420)[0-9A-Fa-f]{64}",
        flags="",
    ),
    SecretRule(
        id="ed25519-pkcs8-base64",
        source="M[A-Za-z0-9+/]{2}CAQ[AE]wBQYDK2VwBCIEI[A-Za-z0-9+/]{20,}",
        flags="",
    ),
    SecretRule(
        id="ed25519-private-key-hex",
        source="(?i:(?<!pub)(?<!pub[_.-])(?<!public)(?<!public[_.-])(?:priv(?:ate)?[_.-]?key|secret|sign(?:ing)?[_.-]?key|(?<!rng)(?<!rng[_.-])(?<!random)(?<!random[_.-])seed|(?<![A-Za-z0-9])sk(?![A-Za-z])))(?![A-Za-z0-9_.-]{0,30}?(?:[_.-]|(?<=[a-z0-9])(?=[A-Z]))(?i:ids?|kid|fingerprints?|fpr|hash(?:es)?|digests?|sha[0-9]*|pub(?:lic)?|commit(?:ment)?s?)(?![a-z]))[A-Za-z0-9_.-]{0,30}(?:[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*|[ \\t]*\\([ \\t]*)(?:new[ \\t]+)?(?:(?:[A-Za-z_][A-Za-z0-9_.]{0,40})?\\([ \\t]*){0,2}(?:[\"'\\x60]?(?:0x)?[0-9A-Fa-f]{64}(?:[0-9A-Fa-f]{64})?(?![0-9A-Fa-f])|\\[[ \\t]*(?:0x[0-9A-Fa-f]{1,2}[ \\t]*,[ \\t]*){31}0x[0-9A-Fa-f]{1,2}(?![0-9A-Fa-f]))",
        flags="",
    ),
    SecretRule(
        id="apns-p8-key",
        source="(?:MI[GH][A-Za-z0-9+/]AgEAMBMGByqGSM49AgEGCCqGSM49AwEH|ME[A-Za-z0-9+/]CAQAwEwYHKoZIzj0CAQYIKoZIzj0DAQc)[A-Za-z0-9+/]{8,}",
        flags="",
    ),
    SecretRule(
        id="p256-pkcs8-hex",
        source="(?i:020100301306072a8648ce3d020106082a8648ce3d030107)04[0-9A-Fa-f]{2}30[0-9A-Fa-f]{2}02010104",
        flags="",
    ),
    SecretRule(
        id="generic-secret-assignment",
        source="(?:(?i:password|passwd|secret|token|credential|api[_.-]?key|access[_.-]?key|auth[_.-]?key|private[_.-]?key|signing[_.-]?key|(?<!rng)(?<!rng[_.-])(?<!random)(?<!random[_.-])seed)(?![A-Za-z0-9_.-]{0,30}?(?:[_.-]|(?<=[a-z0-9])(?=[A-Z]))(?i:ids?|kid|fingerprints?|fpr|hash(?:es)?|digests?|sha[0-9]*|pub(?:lic)?|commit(?:ment)?s?)(?![a-z]))[A-Za-z0-9_.-]{0,30}[\"']?[ \\t]*(?::[ \\t]*[A-Za-z_][A-Za-z0-9_.]{0,30}[ \\t]*)?(?::=|=>|[:=])[ \\t]*[\"'\\x60](?=[A-Za-z0-9+/=_.~-]*[0-9])(?=[A-Za-z0-9+/=_.~-]*[a-z])(?=[A-Za-z0-9+/=_.~-]*[A-Z])[A-Za-z0-9+=_~-][A-Za-z0-9+/=_.~-]{19,}[\"'\\x60]|^[ \\t]*(?:-[ \\t]+)?(?:export[ \\t]+)?[A-Za-z0-9_.-]*(?i:password|passwd|secret|token|credential|api[_.-]?key|access[_.-]?key|auth[_.-]?key|private[_.-]?key|signing[_.-]?key|(?<!rng)(?<!rng[_.-])(?<!random)(?<!random[_.-])seed)(?![A-Za-z0-9_.-]{0,30}?(?:[_.-]|(?<=[a-z0-9])(?=[A-Z]))(?i:ids?|kid|fingerprints?|fpr|hash(?:es)?|digests?|sha[0-9]*|pub(?:lic)?|commit(?:ment)?s?)(?![a-z]))[A-Za-z0-9_.-]{0,30}[ \\t]*[:=][ \\t]*(?=[A-Za-z0-9+/=_~-]*[0-9])(?=[A-Za-z0-9+/=_~-]*[a-z])(?=[A-Za-z0-9+/=_~-]*[A-Z])[A-Za-z0-9+=_~-][A-Za-z0-9+/=_~-]{19,}(?![^ \\t#])|(?:(?<=[ \\t,;(\\[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?i:password|passwd|secret|token|credential|api[_.-]?key|access[_.-]?key|auth[_.-]?key|private[_.-]?key|signing[_.-]?key|(?<!rng)(?<!rng[_.-])(?<!random)(?<!random[_.-])seed)(?![A-Za-z0-9_.-]{0,30}?(?:[_.-]|(?<=[a-z0-9])(?=[A-Z]))(?i:ids?|kid|fingerprints?|fpr|hash(?:es)?|digests?|sha[0-9]*|pub(?:lic)?|commit(?:ment)?s?)(?![a-z]))[A-Za-z0-9_.-]{0,30}=(?=[A-Za-z0-9+/=_~-]*[0-9])(?=[A-Za-z0-9+/=_~-]*[a-z])(?=[A-Za-z0-9+/=_~-]*[A-Z])[A-Za-z0-9+=_~-][A-Za-z0-9+/=_~-]{19,}(?![^ \\t\"'\\x60\\\\#;])|(?:(?<=[{\"'\\x60])|(?<=\\\\n))[A-Za-z0-9_.-]*(?i:password|passwd|secret|token|credential|api[_.-]?key|access[_.-]?key|auth[_.-]?key|private[_.-]?key|signing[_.-]?key|(?<!rng)(?<!rng[_.-])(?<!random)(?<!random[_.-])seed)(?![A-Za-z0-9_.-]{0,30}?(?:[_.-]|(?<=[a-z0-9])(?=[A-Z]))(?i:ids?|kid|fingerprints?|fpr|hash(?:es)?|digests?|sha[0-9]*|pub(?:lic)?|commit(?:ment)?s?)(?![a-z]))[A-Za-z0-9_.-]{0,30}:[ \\t]*(?=[A-Za-z0-9+/=_~-]*[0-9])(?=[A-Za-z0-9+/=_~-]*[a-z])(?=[A-Za-z0-9+/=_~-]*[A-Z])[A-Za-z0-9+=_~-][A-Za-z0-9+/=_~-]{19,}(?![^ \\t\"'\\x60\\\\#;},]))",
        flags="",
    ),
    SecretRule(
        id="bearer-token",
        source="(?<![A-Za-z0-9])(?i:bearer)[ \\t]+(?=[A-Za-z0-9._~+/-]*[0-9])(?=[A-Za-z0-9._~+/-]*[A-Za-z])[A-Za-z0-9._~+/-]{20,}",
        flags="",
    ),
)
