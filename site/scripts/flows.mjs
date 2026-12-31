import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { guarantees } from "./guarantees.mjs";
import { lifecycle } from "./lifecycle.mjs";
import { newProject, PROJECT, ran, run, wordsOf } from "./scratch.mjs";

const SITE = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(SITE, "clients/web/src/printed");
const SAMPLES = join(SITE, "clients/web/src/docs/samples");
const ORDER = "backend/src/modules/Order";
const INSTALLED = realpathSync(join(SITE, "node_modules/@psytogen/cli"));

const packageOf = (name) =>
	dirname(
		dirname(
			createRequire(join(INSTALLED, "package.json")).resolve(
				`@psytogen/${name}`,
			),
		),
	);

async function read() {
	const load = (file) =>
		import(pathToFileURL(join(packageOf("flow"), "dist", file)).href);
	return {
		"lifecycle.json": lifecycle(
			await load("states.js"),
			await load("lifecycle.js"),
		),
		"guarantees.json": guarantees(join(SITE, "..")),
	};
}

/** The bodies given to the generated flows of the examples, and what each imports and waits for. */
const BODIES = {
	remind: {
		uses: "flow, step, wait",
		takes: "{ waitFor }",
		waits: `reply: { answer: "anyone" },`,
		body: `
const sent = yield* step("send", Effect.succeed({ result: { to: input.id } }));
yield* wait("rest", "1 second");
const reply = yield* waitFor("reply", { within: "2 seconds" });
return { sent, reply };`,
	},
	approve: {
		uses: "flow, step",
		takes: "{ waitFor }",
		waits: `approve: { answer: "anyone", payload: Schema.Struct({ by: Schema.String }) },`,
		body: `
const price = yield* step("price", Effect.succeed({ result: 40 }));
const answer = yield* waitFor("approve", { within: "2 days" });
if ("timedOut" in answer) return { status: "stale" as const };
return { status: "approved" as const, price, by: answer.payload.by };`,
	},
	pack: {
		uses: "flow, step",
		waits: "",
		body: `
const boxes = yield* step("box", Effect.succeed({ result: 2 }));
return { boxes };`,
	},
	deliver: {
		uses: "flow, started, step",
		takes: "{ waitFor }",
		imports: `import { definition as pack } from "./pack.ts";\n`,
		waits: `packed: { answer: "flow" },`,
		body: `
const child = \`Order.pack:\${input.id}\`;
yield* step(
	"pack",
	started(pack(deps), child, { id: input.id }).pipe(Effect.as({ result: child })),
);
const packed = yield* waitFor("packed", { from: child });
return { packed };`,
	},
};

const NOTIFIED = [
	`return { status: "approved" as const, price, by: answer.payload.by };`,
	`yield* step("notify", Effect.succeed({ result: { told: input.id } }));
return { status: "approved" as const, price, by: answer.payload.by };`,
];

/** What a run gives anew each time: when it happened, and the ids drawn for it. */
const steady = (text) =>
	text
		.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>")
		.replace(/\b\d{13}(?:\d{6})?\b/g, "<time>")
		.replace(/\b[0-9a-f]{32}\b|\b[0-9a-f]{16}\b/g, "<id>")
		.replace(/127\.0\.0\.1:\d+/g, "<address>");

function keep(file, text, same = steady) {
	if (existsSync(file) && same(readFileSync(file, "utf8")) === same(text))
		return;
	writeFileSync(file, text);
}

const sample = (name, text) => keep(join(SAMPLES, `flow-${name}.txt`), text);

async function freePort() {
	const server = createServer().listen(0, "127.0.0.1");
	await once(server, "listening");
	const { port } = server.address();
	server.close();
	await once(server, "close");
	return port;
}

/** A flow's file from its definition to its end. */
const definitionOf = (source) =>
	source.slice(source.indexOf("export const definition"));

/** The body of a flow's file, from `Effect.gen` to its end, against the margin. */
function bodyOf(source) {
	const lines = source.split("\n");
	const from = lines.findIndex((line) => line.includes("Effect.gen("));
	const margin = /^\t*/.exec(lines[from])[0];
	const to = lines.findIndex(
		(line, at) => at > from && line.startsWith(`${margin}})`),
	);
	return lines
		.slice(from, to + 1)
		.map((line) => line.replace(margin, ""))
		.join("\n");
}

async function examples(scratch) {
	newProject(scratch, `new ${PROJECT} --client web --kind spa --base /`);
	const root = join(scratch, PROJECT);
	const stack = `siteflows-print-${randomBytes(4).toString("hex")}`;
	const port = await freePort();
	const serving = await freePort();
	const env = {
		DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${port}/${PROJECT}`,
		NODE_ENV: "development",
		PRISMA_HIDE_UPDATE_MESSAGE: "1",
	};
	const file = (path) => join(root, path);
	const change = (path, how) => {
		const before = readFileSync(file(path), "utf8");
		const after = how(before);
		if (after === before) throw new Error(`${path}: nothing changed`);
		writeFileSync(file(path), after);
	};
	const git = (...args) => run(root, "git", args);
	const commit = () => {
		git("add", "-A");
		const who = ["-c", "user.name=print", "-c", "user.email=print@localhost"];
		git(...who, "commit", "-q", "--allow-empty", "-m", "step");
	};
	const asked = (line, exit = 0) => {
		const main = file("node_modules/@psytogen/cli/dist/main.js");
		const args = [main, ...wordsOf(line)];
		const done = ran(root, process.execPath, args, env);
		if (done.status !== exit)
			throw new Error(
				`psytogen ${line}: exit ${done.status}\n${done.stdout}${done.stderr}`,
			);
		return done.stdout;
	};
	const shown = (line, exit) => `$ pnpm psytogen ${line}\n${asked(line, exit)}`;
	const command = (name, input) => {
		const given = JSON.stringify(input);
		const runner = "backend/src/wiring/command-runner/main.ts";
		const said = run(root, process.execPath, [runner, name, given], env);
		return `$ pnpm command ${name} '${given}'\n${said}`;
	};
	const servers = [];
	const serve = async (worker) => {
		const child = spawn(process.execPath, ["src/wiring/server/index.ts"], {
			cwd: file("backend"),
			env: {
				...process.env,
				...env,
				PORT: String(serving),
				HOST: "127.0.0.1",
				WORKER: worker,
			},
			stdio: ["ignore", "pipe", "pipe"],
		});
		servers.push(child);
		let text = "";
		await new Promise((up, failed) => {
			const hear = (chunk) => {
				text += chunk;
				if (text.includes("server listening")) up();
			};
			child.stdout.on("data", hear);
			child.stderr.on("data", hear);
			child.once("exit", () => failed(new Error(`the server ended: ${text}`)));
		});
		return child;
	};
	const stop = async (child, how) => {
		const ended = once(child, "exit");
		child.kill(how);
		await ended;
	};
	const compose = (...args) =>
		run(root, "docker", ["compose", "-p", stack, ...args]);

	change("compose.yaml", (text) =>
		text.replace(/127\.0\.0\.1:\d+:5432/, `127.0.0.1:${port}:5432`),
	);
	git("init", "-q");
	run(root, "pnpm", ["install"]);
	commit();
	let pool;
	try {
		const adds = ["add module Order", "add entity Order"].map((line) =>
			shown(line),
		);
		commit();
		adds.push(shown("add flow Order.fulfil"));
		git("add", "-A");
		const wrote = git("diff", "--cached", "--name-only", "--diff-filter=A")
			.split("\n")
			.filter((path) => path !== "");
		commit();
		sample("add", adds.join("\n"));
		const journals = {};
		const runs = {
			files: wrote.filter((path) => path.startsWith(ORDER)),
			journals,
		};
		sample("code", readFileSync(file(`${ORDER}/flows/fulfil.ts`), "utf8"));
		sample(
			"command",
			shown("add surface Order.start --binding command --offers fulfilStart"),
		);

		for (const [
			name,
			{ uses, takes, imports = "", waits, body },
		] of Object.entries(BODIES)) {
			asked(`add flow Order.${name}`);
			change(`${ORDER}/flows/${name}.ts`, (text) =>
				text
					.replace(
						/import \{[^}]*\} from "@psytogen\/flow";/,
						`import { ${uses} } from "@psytogen/flow";`,
					)
					.replace(/import \{ roleOf \}.*\n/, "")
					.replace(/import \{ make \}.*\n/, imports)
					.replace(
						"(input) =>",
						takes === undefined ? "(input) =>" : `(input, ${takes}) =>`,
					)
					.replace(
						/(Effect\.gen\(function\* \(\) \{)[\s\S]*?\n\t\t\t\}\),/,
						`$1${body}\n}),`,
					)
					.replace("waits: {", `waits: { ${waits}`),
			);
		}
		for (const [name, offers] of [
			["remind", "remindStart"],
			["approve", "approveStart"],
			["answer", "approveSignal"],
			["deliver", "deliverStart"],
		])
			asked(`add surface Order.${name} --binding command --offers ${offers}`);
		change(`${ORDER}/rule.ts`, (text) =>
			text.replace("mayStart = rule(isOwner)", "mayStart = rule(anyone)"),
		);
		run(root, "pnpm", ["exec", "biome", "check", "--write", ORDER]);
		run(root, "pnpm", ["typecheck"]);
		asked("check");
		commit();
		for (const name of Object.keys(BODIES))
			sample(
				name,
				definitionOf(readFileSync(file(`${ORDER}/flows/${name}.ts`), "utf8")),
			);

		compose("up", "-d", "--wait", "db");
		run(root, "pnpm", ["--filter", "./backend", "db:deploy"], env);
		const { Pool } = createRequire(file("backend/package.json"))("pg");
		pool = new Pool({ connectionString: env.DATABASE_URL });
		pool.on("error", () => {});
		const holds = async (id, kind) => {
			for (let tries = 0; tries < 600; tries += 1) {
				const { rowCount } = await pool.query(
					"SELECT 1 FROM facts WHERE entity_id = $1 AND kind = $2",
					[id, kind],
				);
				if (rowCount > 0) return;
				await pause(25);
			}
			throw new Error(`${id}: no ${kind}`);
		};
		const journal = (name, id) => {
			journals[name] = JSON.parse(asked(`history ${id}`)).facts.map(
				({ seq, kind, payload, recordedAt }) => ({
					seq,
					kind,
					payload,
					recordedAt,
				}),
			);
		};

		sample("start", command("order.start", { id: "1" }));
		command("order.start", { id: "2" });
		const first = await serve("worker-1");
		await holds("Order.fulfil:1", "flow_completed");
		await holds("Order.fulfil:2", "flow_completed");
		sample("trace", shown("trace Order.fulfil:1 --format json"));
		sample("history", shown("history Order.fulfil:1"));

		command("order.start", { id: "3" });
		await holds("Order.fulfil:3", "wait_started");
		await stop(first, "SIGKILL");
		const second = await serve("worker-2");
		await holds("Order.fulfil:3", "flow_completed");
		journal("crash", "Order.fulfil:3");

		command("order.remind", { id: "1" });
		command("order.deliver", { id: "1" });
		for (const id of ["1", "2"]) command("order.approve", { id });
		await holds("Order.approve:1", "wait_started");
		const answer = {
			id: "1",
			name: "approve",
			payload: { by: "Ada" },
			key: "click-1",
		};
		sample(
			"twice",
			[command("order.answer", answer), command("order.answer", answer)].join(
				"\n",
			),
		);
		await holds("Order.approve:1", "flow_completed");
		await holds("Order.remind:1", "flow_completed");
		await holds("Order.deliver:1", "flow_completed");
		const inbox = await pool.query(
			'SELECT seq::int, kind, payload, recorded_at AS "recordedAt" FROM facts WHERE entity_id = $1 ORDER BY seq',
			["Order.approve:1/inbox"],
		);
		journals.inbox = inbox.rows;
		for (const name of ["remind", "approve", "deliver"])
			journal(name, `Order.${name}:1`);

		await holds("Order.approve:2", "wait_started");
		await stop(second, "SIGTERM");
		change(`${ORDER}/flows/approve.ts`, (text) =>
			text.replace(...NOTIFIED).replace('version: "1"', 'version: "2"'),
		);
		run(root, "pnpm", ["exec", "biome", "check", "--write", ORDER]);
		commit();
		sample("plan-stops", shown("plan", 1));
		sample("migration", shown("add migration Order.approve --from 1"));
		sample("migrate-dry", shown("migrate Order.approve"));
		sample("migrate", shown("migrate Order.approve --apply"));
		sample("plan-goes", shown("plan"));
		await serve("worker-3");
		command("order.answer", { ...answer, id: "2", key: "click-2" });
		await holds("Order.approve:2#2", "flow_completed");
		journal("migrated", "Order.approve:2#2");
		keep(join(OUT, "runs.json"), JSON.stringify(runs), (text) =>
			steady(JSON.stringify(JSON.parse(text))),
		);
	} finally {
		await pool?.end();
		for (const child of servers)
			if (child.exitCode === null && child.signalCode === null)
				await stop(child, "SIGKILL");
		compose("down", "-v");
	}
}

export async function printFlows() {
	for (const [name, value] of Object.entries(await read()))
		writeFileSync(join(OUT, name), `${JSON.stringify(value, null, "\t")}\n`);
	sample(
		"schedule",
		`${bodyOf(readFileSync(join(packageOf("generator"), "templates/backup/module/flows/schedule.ts"), "utf8"))}\n`,
	);
	const scratch = realpathSync(mkdtempSync(join(tmpdir(), "psytogen-flows-")));
	try {
		await examples(scratch);
	} finally {
		if (process.env.KEEP !== "1")
			rmSync(scratch, { recursive: true, force: true });
		else process.stdout.write(`kept: ${scratch}\n`);
	}
	run(SITE, "pnpm", ["exec", "biome", "format", "--write", OUT]);
}

async function checkFlows() {
	for (const [name, value] of Object.entries(await read())) {
		const held = JSON.parse(readFileSync(join(OUT, name), "utf8"));
		if (!isDeepStrictEqual(held, value))
			throw new Error(`${name}: not what node scripts/flows.mjs prints`);
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	if (process.argv[2] === "check") await checkFlows();
	else {
		await printFlows();
		process.stdout.write(`written: ${OUT}, ${SAMPLES}\n`);
	}
}
