import { spawn } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BINARY = join(ROOT, "packages/cli/dist/main.js");
const FIXTURE = join(ROOT, "packages/mapper/fixtures/diagrams");
const COMPOSE = "postgres://postgres:postgres@localhost:5432/postgres";
const PORT = 39001;

const say = (line) => console.log(`view:demo: ${line}`);
const fail = (line) => {
	console.error(`view:demo: ${line}`);
	process.exit(1);
};

const at = process.argv.indexOf("--port");
const port = at < 0 ? PORT : Number(process.argv[at + 1]);
if (!Number.isInteger(port) || port < 1 || port > 65535)
	fail("usage: node scripts/view-demo.mjs [--port <n>]");
if (!existsSync(BINARY)) fail("run pnpm typecheck first: no built psytogen");

const pg = createRequire(join(ROOT, "packages/flow/package.json"))("pg");
const { seedDemo } = await import(
	join(ROOT, "packages/cli/test/running-system.ts")
);
const { seedEvalRuns } = await import(
	join(ROOT, "packages/cli/test/eval-runs.ts")
);

const admin = new pg.Client({
	connectionString: process.env.DATABASE_URL ?? COMPOSE,
});
await admin
	.connect()
	.catch((error) =>
		fail(`the compose database does not answer: ${error.message}`),
	);
const stamp = (
	await admin.query(
		"SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS') AS at",
	)
).rows[0].at;
const name = `view_demo_${stamp}_${process.pid}`;
const url = new URL(process.env.DATABASE_URL ?? COMPOSE);
url.pathname = `/${name}`;
await admin.query(`CREATE DATABASE ${name}`);
say(`created the database ${name} on ${url.host}`);

const run = mkdtempSync(join(tmpdir(), "psytogen-view-demo-"));
const PROJECT_ROOT = join(run, "diagrams");
const PROJECT = join(PROJECT_ROOT, "backend");
let dropped = false;
const drop = async () => {
	if (dropped) return;
	dropped = true;
	rmSync(run, { recursive: true, force: true });
	say(`removed the fixture's copy ${run}`);
	await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
	await admin.end();
	say(`dropped the database ${name}`);
};

try {
	cpSync(FIXTURE, PROJECT_ROOT, {
		recursive: true,
		filter: (from) => !from.includes(".psytogen"),
	});
	const modules = join(PROJECT_ROOT, "node_modules");
	mkdirSync(join(modules, "@psytogen"), { recursive: true });
	for (const [module, dir] of [
		["vitest", "node_modules/vitest"],
		["effect", "packages/flow/node_modules/effect"],
		["@psytogen/flow", "packages/flow"],
		["@psytogen/mapper", "packages/mapper"],
	])
		symlinkSync(join(ROOT, dir), join(modules, module));
	say(`copied the diagrams fixture into ${PROJECT_ROOT}`);
	await seedDemo(url.toString(), Date.now());
	const { runs, cases } = await seedEvalRuns(PROJECT_ROOT);
	say(`wrote the eval Order.fulfil's cases ${cases.join(", ")}`);
	say(`ran the eval Order.fulfil forward six times into ${runs}`);
} catch (error) {
	await drop();
	fail(`the demo could not be seeded: ${error.message}`);
}
say(
	`seeded; psytogen view on port ${port}, the database dropped when it stops`,
);

const view = spawn(
	process.execPath,
	[BINARY, "view", PROJECT, "--port", String(port)],
	{ stdio: "inherit", env: { ...process.env, DATABASE_URL: url.toString() } },
);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
	process.on(signal, () =>
		setTimeout(() => {
			if (view.exitCode === null && view.signalCode === null) view.kill(signal);
		}, 1000),
	);
view.on("exit", async (code) => {
	await drop();
	process.exit(code ?? 1);
});
