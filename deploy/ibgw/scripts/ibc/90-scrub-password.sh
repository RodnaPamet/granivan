#!/bin/bash
# Run by the image's run.sh once IBC has started (IBC_SCRIPTS; Step 1b0 item 1).
# The image writes the paper password into IBC's config.ini (envsubst of its template, mode
# 600) for IBC to log in with. Once the gateway's API port answers, the login is done and
# the password is blanked in that file, so it does not stay at rest in the container. IBC's
# daily restart reuses the session's token and needs no password; a cold start of the
# container reads it again from the secret file. If the API never comes up, the password is
# blanked anyway when the wait ends: the gateway is then unhealthy, and the health check
# refuses the services that depend on it.
set -u

ini="${IBC_INI:-/home/ibgateway/ibc/config.ini}"
scrub() {
	sed -i 's/^IbPassword=.*/IbPassword=/' "$ini" && echo ".> granivan: the password is blanked in config.ini"
}

(
	for _ in $(seq 1 180); do
		if (exec 3<>/dev/tcp/127.0.0.1/4002) 2>/dev/null; then
			break
		fi
		sleep 1
	done
	scrub
) &
