import {
	cpSync,
	existsSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ran, run } from "./scratch.mjs";

const SITE = join(dirname(fileURLToPath(import.meta.url)), "..");
const SAMPLES = join(SITE, "clients/web/src/docs/samples");
const MAIN = join(SITE, "node_modules/@psytogen/cli/dist/main.js");
const SURFACES = "backend/src/modules/MailingList/surfaces.ts";

/** This site as it stands, one declaration of it taken out. */
function undeclared(root) {
	const files = ["ls-files", "--cached", "--others", "--exclude-standard"];
	for (const file of run(SITE, "git", files).trimEnd().split("\n")) {
		if (!existsSync(join(SITE, file))) continue;
		cpSync(join(SITE, file), join(root, file), { recursive: true });
	}
	for (const at of ["", "backend", "clients/web"]) {
		const modules = join(at, "node_modules");
		symlinkSync(join(SITE, modules), join(root, modules));
	}
	const file = join(root, SURFACES);
	const before = readFileSync(file, "utf8");
	const after = before.replace(
		/export const leaveSurface = [\s\S]*?\n\}\);\n/,
		"",
	);
	if (after === before) throw new Error(`${SURFACES}: nothing taken out`);
	writeFileSync(file, after);
}

/** What the pages show of `psytogen map` and `psytogen check`, run on this site itself. */
export function printSite() {
	const tables = run(SITE, process.execPath, [MAIN, "map", "--format", "text"])
		.split(/\n\n/)
		.filter((table) => /^(Entities|Facts)\n/.test(table));
	writeFileSync(
		join(SAMPLES, "site-map.txt"),
		`${tables.join("\n\n").trimEnd()}\n`,
	);
	const scratch = realpathSync(mkdtempSync(join(tmpdir(), "psytogen-site-")));
	try {
		undeclared(scratch);
		const { stdout } = ran(scratch, process.execPath, [MAIN, "check"]);
		const lines = stdout.split("\n");
		const at = lines.findIndex((line) => line.startsWith("deviations:"));
		const shown = [
			lines[0],
			...lines.slice(at, at + 2),
			"…",
			...lines.filter((line) => /^(unresolved|unread text):/.test(line)),
		];
		writeFileSync(join(SAMPLES, "check-fails.txt"), `${shown.join("\n")}\n`);
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) printSite();
