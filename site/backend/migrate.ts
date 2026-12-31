import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
	existsSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
	endsTooSoon,
	framedMigration,
	statesNothing,
} from "@psytogen/mapper/migration-frame";
import {
	DATABASE_URL,
	environmentPassedOn,
	loadEnv,
	readConfig,
} from "./src/providers/env/env.ts";

const BACKEND = fileURLToPath(new URL("./", import.meta.url));
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MIGRATIONS = fileURLToPath(
	new URL("prisma/migrations/", import.meta.url),
);

const UNNAMED = "unnamed";

const stop = (line: string, code: 0 | 1): never => {
	console.error(`db:migrate: ${line}`);
	process.exit(code);
};

function asked(): { name: string | undefined; draft: boolean } {
	try {
		const { values } = parseArgs({
			options: {
				name: { type: "string", short: "n" },
				"create-only": { type: "boolean", default: false },
			},
		});
		return { name: values.name, draft: values["create-only"] };
	} catch (error) {
		return stop((error as Error).message, 1);
	}
}

const written = (): string[] =>
	existsSync(MIGRATIONS) ? readdirSync(MIGRATIONS) : [];

const DRAFTED =
	/\s*Prisma Migrate created the following migration without applying it \S+\s+You can now edit it and apply it by running .*/;

async function migrateDev(
	output: "inherit" | "pipe",
	...args: string[]
): Promise<void> {
	const prisma = spawn(
		"node_modules/.bin/prisma",
		["migrate", "dev", ...args],
		{ cwd: BACKEND, stdio: ["inherit", output, "inherit"] },
	);
	prisma.stdout
		?.setEncoding("utf8")
		.on("data", (part: string) =>
			process.stdout.write(part.replace(DRAFTED, "")),
		);
	const [status] = await once(prisma, "close");
	if (status === 0) return;
	const why = spawnSync(
		"node_modules/.bin/psytogen",
		["plan", "--why-failed", "--mark-undone"],
		{
			cwd: ROOT,
			encoding: "utf8",
			env: environmentPassedOn(readConfig(DATABASE_URL)),
		},
	);
	if (why.status === 1) process.stderr.write(why.stdout);
	process.exit(status ?? 1);
}

loadEnv();
const { name, draft } = asked();
for (const each of written()) {
	const kept = `${MIGRATIONS}${each}/migration.sql`;
	if (existsSync(kept) && endsTooSoon(readFileSync(kept, "utf8")))
		stop(
			`${each} would end Prisma's record before its own last statement; next: put every statement after the block that ends the record, between one BEGIN; and one COMMIT;, or take the block out`,
			1,
		);
}
const before = new Set(written());
await migrateDev("pipe", "--create-only", "--name", name ?? UNNAMED);
const made = written().find((each) => !before.has(each));
if (made === undefined) stop("Prisma wrote no migration", 1);
const directory = `${MIGRATIONS}${made}`;
const file = `${directory}/migration.sql`;
const sql = readFileSync(file, "utf8");
const nothing = statesNothing(sql);
if (name === undefined || (nothing && !draft)) {
	rmSync(directory, { recursive: true });
	if (nothing && !draft)
		stop("the schema asks for no new migration, so that one is removed", 0);
	stop(
		"that migration has no name, so it is removed; next: pnpm --filter ./backend db:migrate --name <name>",
		1,
	);
}
writeFileSync(file, framedMigration(`${made}`, sql));
const shown = `backend/prisma/migrations/${made}/migration.sql`;
if (draft) {
	stop(
		`written, not applied: ${shown}; next: edit it between its two lines, then pnpm --filter ./backend db:migrate`,
		0,
	);
}
await migrateDev("inherit");
