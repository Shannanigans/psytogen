import { DUMP_URL, REPORT_DIR, token } from "../providers/env/env.ts";

export function dump(io) {
	return `${DUMP_URL}:${token()}:${io.name}`;
}

export function writeReport(io) {
	return `${REPORT_DIR}/${io.name}`;
}

export function serve() {
	return 0;
}

export function copy(args) {
	return args[0] ?? "";
}

export function stray() {
	return 0;
}
