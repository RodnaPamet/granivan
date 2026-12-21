#!/bin/bash
# Run by the image's run.sh before Xvfb and IBC start (START_SCRIPTS; Step 1b0 item 1).
# run.sh swallows a hook's failure, so a refusal here stops the container itself: it kills
# run.sh (the container runs with init: true, so run.sh is not PID 1), and the container
# exits non-zero. A gateway that cannot start safely is a refusal, never a fallback.
set -u

refuse() {
	echo ".> granivan: refused: $1" >&2
	kill -KILL "$PPID"
	exit 1
}

# The image grants its user NOPASSWD sudo (/etc/sudoers). The compose file runs it with
# no-new-privileges and no capabilities, so sudo cannot raise privileges; if it can, stop.
if sudo -n true 2>/dev/null; then
	refuse "sudo raises privileges in this container"
fi

# Paper only, precautions on, credentials only as files (deploy/compose.paper.yml says why).
[ "${TRADING_MODE:-}" = "paper" ] || refuse "TRADING_MODE is not paper"
[ -z "${BYPASS_WARNING:-}" ] || refuse "BYPASS_WARNING is set"
[ -z "${TWS_PASSWORD:-}" ] || refuse "TWS_PASSWORD is set as a variable, not a file"
[ -n "${TWS_PASSWORD_FILE:-}" ] && [ -r "${TWS_PASSWORD_FILE}" ] || refuse "TWS_PASSWORD_FILE is not a readable file"
[ -z "${VNC_SERVER_PASSWORD:-}${VNC_SERVER_PASSWORD_FILE:-}" ] || refuse "a VNC server is configured"
[ -z "${SSH_TUNNEL:-}" ] || refuse "an SSH tunnel is configured"
[ "${TWS_ACCEPT_INCOMING:-}" = "reject" ] || refuse "TWS_ACCEPT_INCOMING is not reject"
echo ".> granivan: the gateway's settings are the paper stack's"
