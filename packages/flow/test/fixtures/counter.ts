import { appendFileSync } from "node:fs";
import { isAbsolute } from "node:path";

const COUNTER = process.env.COUNTER ?? "";
if (!isAbsolute(COUNTER)) {
	console.error("counter: COUNTER must be an absolute path; refusing to start");
	process.exit(64);
}

const WORKER = process.env.WORKER ?? "";

/** `new Date()`, never `Date.now()`, which `skew.mjs` shifts. */
export const mark = (line: string): void => {
	appendFileSync(
		COUNTER,
		`${new Date().toISOString()} pid=${process.pid} worker=${WORKER} ${line}\n`,
	);
};
