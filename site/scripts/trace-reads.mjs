import fs, { appendFileSync } from "node:fs";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const log = process.env.TRACE_READS;
const seen = new Set();
const append = appendFileSync;

function note(target) {
	const path =
		target instanceof URL
			? fileURLToPath(target)
			: typeof target === "string"
				? resolve(target)
				: undefined;
	if (path === undefined || path === log || seen.has(path)) return;
	seen.add(path);
	append(log, `${path}\n`);
}

const wrap = (on, name) => {
	const real = on[name];
	on[name] = function traced(target, ...rest) {
		note(target);
		return real.call(this, target, ...rest);
	};
};

if (log !== undefined) {
	for (const name of [
		"readFileSync",
		"readFile",
		"openSync",
		"open",
		"createReadStream",
		"copyFileSync",
		"copyFile",
	])
		wrap(fs, name);
	for (const name of ["readFile", "open", "copyFile"]) wrap(fs.promises, name);
	syncBuiltinESMExports();
	registerHooks({
		load(url, context, next) {
			if (url.startsWith("file:")) note(new URL(url));
			return next(url, context);
		},
	});
}
