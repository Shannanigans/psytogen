#!/bin/sh
set -eu

cd "$(dirname "$0")/.."

find_chrome() {
	for candidate in \
		"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
		"/Applications/Chromium.app/Contents/MacOS/Chromium"; do
		if [ -f "$candidate" ] && [ -x "$candidate" ]; then
			printf '%s\n' "$candidate"
			return 0
		fi
	done
	for name in google-chrome google-chrome-stable chromium chromium-browser; do
		if candidate=$(command -v "$name" 2>/dev/null) &&
			[ -f "$candidate" ] && [ -x "$candidate" ]; then
			printf '%s\n' "$candidate"
			return 0
		fi
	done
	return 1
}

if [ -n "${PSYTOGEN_CHROME:-}" ]; then
	printf 'gates: PSYTOGEN_CHROME=%s\n' "$PSYTOGEN_CHROME"
elif PSYTOGEN_CHROME=$(find_chrome); then
	export PSYTOGEN_CHROME
	printf 'gates: PSYTOGEN_CHROME=%s\n' "$PSYTOGEN_CHROME"
else
	printf 'gates: no Chrome found; the browser tests will be skipped\n'
fi

gate() {
	printf 'gates: %s\n' "$*"
	if "$@"; then
		return 0
	else
		status=$?
	fi
	printf 'gates: failed at %s (exit %s)\n' "$*" "$status" >&2
	exit "$status"
}

gate pnpm install --frozen-lockfile
gate pnpm check
gate pnpm test:integrated
gate pnpm test:generated
gate pnpm parity
started=$(mktemp)
trap 'rm -f "$started"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
gate pnpm evals
if [ ! -L .psytogen ] && [ ! -L .psytogen/evals ] && [ -d .psytogen/evals ]; then
	find -P .psytogen/evals -type f -name '*.json' -newer "$started" \
		-exec rm -f -- {} +
fi

printf 'gates: passed · 6 commands\n'
