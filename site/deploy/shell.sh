#!/bin/sh
# The operator's shell in the running server, opened as deploy/README.md says:
# the server's own user where a host opens one as root. That is against
# mistakes, not people: whoever opens it can leave this script out.
set -eu
cd /app
export HOME=/home/node HISTFILE=/dev/null NODE_REPL_HISTORY=
user=$(id -u)
if [ "$user" = 0 ]; then
	exec setpriv --reuid=node --regid=node --init-groups bash
fi
exec bash
