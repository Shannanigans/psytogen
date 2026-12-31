#!/bin/sh
# Run by the host before a new version goes live, one deploy at a time; a step
# that fails stops the deploy and ends the pause. Add a step here, one that
# writes after the pause. An instance this version leaves behind is named here
# for one deploy, as the plan says it: --leave-waiting <Module>.<flow>. A
# migration that code without it must not run over is named in stay, as
# --stay-paused <migration>: the older version then never serves again by itself.
# A change of a flow that its open instances may go on by is named in safe, as the
# plan prints it: --safe-change <Module>.<flow>:<mark>.
set -eu
leave=""
stay=""
safe=""
step() {
	name=$1
	shift
	kill -0 "$PPID" 2>/dev/null || exit 1
	echo "pre-deploy: $name"
	"$@" || {
		echo "pre-deploy: $name failed; this version does not go live" >&2
		exit 1
	}
}
plan() {
	# shellcheck disable=SC2086
	node_modules/.bin/psytogen plan $leave $stay $safe "$@"
}
migrations() {
	(cd backend && node_modules/.bin/prisma migrate deploy) && return
	node_modules/.bin/psytogen plan --why-failed --mark-undone || true
	return 1
}
migrate() {
	# shellcheck disable=SC2086
	node_modules/.bin/psytogen migrate --every --apply $leave
}
root=$(cd "$(dirname "$0")/.." && pwd)
if [ -z "${PSYTOGEN_DEPLOY-}" ]; then
	# shellcheck disable=SC2086
	exec node "$root/backend/deploy/pause.ts" run $stay sh "$root/deploy/pre-deploy.sh"
fi
cd "$root"
step "the plan" plan --mark-undone
step "the servers paused" node backend/deploy/pause.ts pause
step "the database's migrations" migrations
step "rows found wrong, folded again" node_modules/.bin/psytogen refold --apply
step "the plan again, on the migrated database" plan
step "the flows' instances carried to this version" migrate
