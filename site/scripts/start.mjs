import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { newProject, PROJECT, run } from "./scratch.mjs";

const SAMPLES = join(
	dirname(fileURLToPath(import.meta.url)),
	"../clients/web/src/docs/samples",
);
const NEW = `new ${PROJECT} --client web --kind spa --base /`;
const AGAIN = "docker compose up -d --wait --force-recreate";
const ADDED = [
	"add module Order",
	"add entity Order",
	"add flow Order.fulfil",
	"add page order --path /order/:id --reads Order",
];
/** What `pnpm check` prints that its page shows; each other line is left out at `…`. */
const TOLD = [/^\s+Test Files\s/, /^\s+Tests\s/, /^deviations:/, /^coverage: /];

async function freePort() {
	const server = createServer().listen(0, "127.0.0.1");
	await once(server, "listening");
	const { port } = server.address();
	server.close();
	await once(server, "close");
	return String(port);
}

function told(text) {
	const lines = [];
	for (const line of text.split("\n")) {
		if (TOLD.some((each) => each.test(line))) lines.push(line.trimEnd());
		else if (lines.at(-1) !== "…") lines.push("…");
	}
	return lines.join("\n");
}

/** The lines `new` tells the reader to type first, without what it says of them. */
function toType(said) {
	const [, lines] = /^next:\n((?: {2}.*\n)+)/m.exec(said);
	return lines
		.trimEnd()
		.split("\n")
		.map((line) => line.trim().replace(/ {2}\(.*$/, ""));
}

async function opened(root, env) {
	const child = spawn("pnpm", ["--silent", "psytogen", "view"], {
		cwd: root,
		env: { ...process.env, ...env },
		detached: true,
		stdio: ["ignore", "pipe", "inherit"],
	});
	let text = "";
	for await (const chunk of child.stdout) {
		text += chunk;
		if (text.includes("stops it\n")) break;
	}
	process.kill(-child.pid, "SIGINT");
	return text.replace(/token=\S+/, "token=…");
}

/** Every line is typed in a new project, its containers on ports of their own, and the server answers after each start. */
export async function printStart() {
	const scratch = realpathSync(mkdtempSync(join(tmpdir(), "psytogen-start-")));
	const port = await freePort();
	const env = {
		COMPOSE_PROJECT_NAME: `sitestart-print-${randomBytes(4).toString("hex")}`,
		PORT: port,
		WEB_PORT: await freePort(),
	};
	const root = join(scratch, PROJECT);
	const typed = (line, cwd = root) => run(cwd, "sh", ["-c", line], env);
	const answers = async () => {
		const health = await fetch(`http://127.0.0.1:${port}/health`);
		if (!health.ok) throw new Error(`/health: ${health.status}`);
	};
	const sample = (name, lines) =>
		writeFileSync(
			join(SAMPLES, `start-${name}.txt`),
			`${lines.join("\n").trimEnd()}\n`,
		);
	try {
		const said = newProject(scratch, NEW);
		sample("new", [said]);

		const first = toType(said);
		typed(first.join(" && "), scratch);
		await answers();
		sample("run", [...first.map((line) => `$ ${line}`), "…"]);

		typed("pnpm install");
		sample("grow", [
			"$ pnpm install",
			"…",
			...ADDED.map((line) => {
				const wrote = typed(`pnpm --silent psytogen ${line}`);
				return `$ pnpm psytogen ${line}\n${wrote.trimEnd()}`;
			}),
		]);
		typed(AGAIN);
		await answers();
		sample("again", [`$ ${AGAIN}`, "…"]);

		sample("check", ["$ pnpm check", told(typed("pnpm check"))]);
		sample("view", ["$ pnpm psytogen view", await opened(root, env)]);
	} finally {
		run(root, "docker", ["compose", "down", "-v"], env);
		rmSync(scratch, { recursive: true, force: true });
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await printStart();
