import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { request } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { THEME_PROPERTIES } from "@psytogen/observatory/model";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
	OBSERVATORY_PAGE,
	OBSERVATORY_THEMES,
	startView,
} from "../../src/view-reads.js";
import type { ViewServer } from "../../src/view-server.js";
import { packRelease } from "../release.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");

const scratch = mkdtempSync(join(tmpdir(), "psytogen-eval-run-"));
const demo = join(scratch, "demo");
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const psytogen = (cwd: string, ...args: string[]) =>
	spawnSync(process.execPath, [CLI, ...args], {
		cwd,
		encoding: "utf8",
		env: { ...process.env, NO_COLOR: "1" },
	});
const made = (cwd: string, ...args: string[]) => {
	const r = psytogen(cwd, ...args);
	expect([args.join(" "), r.status, r.stderr]).toEqual([args.join(" "), 0, ""]);
};
const packageDir = (from: string, name: string) =>
	dirname(createRequire(from).resolve(`${name}/package.json`));

const runs = join(demo, ".psytogen/evals/Order.ship");
const committed = join(demo, "backend/src/modules/Order/evals/ship/ship.json");

beforeAll(() => {
	const release = packRelease(join(scratch, "release"));
	made(scratch, "new", "demo", "--psytogen", release);
	made(demo, "add", "module", "Order");
	made(demo, "add", "entity", "Order");
	made(demo, "add", "flow", "Order.ship");
	made(demo, "add", "eval", "Order.ship");
	const modules = join(demo, "node_modules");
	mkdirSync(join(modules, "@psytogen"), { recursive: true });
	for (const [name, dir] of [
		["vitest", packageDir(join(REPO, "package.json"), "vitest")],
		["effect", packageDir(join(REPO, "packages/flow/package.json"), "effect")],
		["@psytogen/flow", join(REPO, "packages/flow")],
		["@psytogen/mapper", join(REPO, "packages/mapper")],
	] as const)
		symlinkSync(dir, join(modules, name));
}, 300_000);

test("psytogen eval on a generated project runs a point under a change through the project's Vitest, writing one ended run file and never the result; --accept-run writes that run's entry alone into ship.json", {
	timeout: 300_000,
}, () => {
	const ran = psytogen(
		demo,
		"eval",
		"Order.ship:until-pause",
		"--change",
		"pause-2ms",
	);
	expect([0, 1], ran.stdout + ran.stderr).toContain(ran.status);
	expect(existsSync(committed)).toBe(false);
	const files = readdirSync(runs).filter((f) => !f.startsWith("."));
	expect(files).toHaveLength(1);
	const file = files[0] as string;
	expect(file).toMatch(/--recorded--until-pause--pause-2ms\.json$/);
	const run = JSON.parse(readFileSync(join(runs, file), "utf8"));
	expect(["pass", "fail"]).toContain(run.verdict);

	const accepted = psytogen(
		demo,
		"eval",
		"Order.ship",
		"--accept-run",
		join(".psytogen/evals/Order.ship", file),
	);
	expect([accepted.status, accepted.stderr]).toEqual([0, ""]);
	const after = JSON.parse(readFileSync(committed, "utf8"));
	expect(after.eval).toBe("ship");
	expect(after.results).toEqual([
		{
			case: "recorded",
			point: "until-pause",
			change: "pause-2ms",
			cutAt: run.cutAt,
			...(run.until === undefined ? {} : { until: run.until }),
			verdict: run.verdict,
			score: run.score,
			reason: run.reason,
			person: run.person,
			spend: run.spend,
			differing: run.differing,
		},
	]);
});

const TOKEN = "fake-token-for-eval-acts";

const asked = (
	view: ViewServer,
	path: string,
	body?: object,
): Promise<{ status: number; text: string; location?: string }> =>
	new Promise((done, failed) => {
		const req = request(
			{
				host: "127.0.0.1",
				port: view.port,
				path,
				method: body === undefined ? "GET" : "POST",
				headers: {
					host: `127.0.0.1:${view.port}`,
					cookie: `psytogen-view-${view.port}=${TOKEN}`,
					origin: `http://127.0.0.1:${view.port}`,
					"sec-fetch-site": "same-origin",
					"content-type": "application/json",
				},
			},
			(res) => {
				const chunks: Buffer[] = [];
				res.on("data", (chunk: Buffer) => chunks.push(chunk));
				res.on("end", () =>
					done({
						status: res.statusCode ?? 0,
						text: Buffer.concat(chunks).toString("utf8"),
						...(res.headers.location === undefined
							? {}
							: { location: res.headers.location }),
					}),
				);
			},
		);
		req.on("error", failed);
		req.end(body === undefined ? undefined : JSON.stringify(body));
	});

test("from the page, run writes one run file through the project's Vitest and answers the command's line; accept with what the page read writes that run's entry, and with an older result's content is refused, nothing written", {
	timeout: 300_000,
}, async () => {
	const view = await startView({
		root: demo,
		options: {},
		page: OBSERVATORY_PAGE,
		home: join(scratch, "no-home"),
		psytogen: OBSERVATORY_THEMES,
		properties: THEME_PROPERTIES,
		port: 0,
		token: TOKEN,
		watch: () => ({ close: () => undefined }),
		env: { ...process.env, NO_COLOR: "1" },
	});
	try {
		const home = await asked(view, "/");
		expect(home.status).toBe(302);
		const key = String(home.location).split("/")[1];
		const before = readdirSync(runs).filter((f) => f.endsWith(".json"));
		const ran = await asked(view, `/api/${key}/act/run`, {
			eval: "Order.ship",
			case: "recorded",
			point: "until-pause",
			change: "none",
		});
		expect(ran.status, ran.text).toBe(200);
		expect(JSON.parse(ran.text).line).toMatch(
			/^Order\.ship\/recorded:until-pause under none: (pass|fail)/,
		);
		const file = readdirSync(runs)
			.filter((f) => f.endsWith(".json"))
			.find((f) => !before.includes(f)) as string;
		expect(file).toMatch(/--recorded--until-pause--none\.json$/);
		const record = JSON.parse(readFileSync(join(runs, file), "utf8"));
		const page = JSON.parse(
			(await asked(view, `/api/${key}/evalRuns?name=Order.ship`)).text,
		) as { rows: { file: string; seen: string }[] };
		const row = page.rows.find((r) => r.file === `Order.ship/${file}`);
		const entry = (
			JSON.parse((await asked(view, `/api/${key}/evals`)).text) as {
				evals: { name: string; resultSeen: string }[];
			}
		).evals.find((e) => e.name === "Order.ship");
		const held = readFileSync(committed, "utf8");
		const stale = await asked(view, `/api/${key}/act/accept`, {
			eval: "Order.ship",
			run: row?.file,
			runSeen: row?.seen,
			resultSeen: "0".repeat(64),
		});
		expect(stale.status, stale.text).toBe(409);
		expect(readFileSync(committed, "utf8")).toBe(held);
		const accepted = await asked(view, `/api/${key}/act/accept`, {
			eval: "Order.ship",
			run: row?.file,
			runSeen: row?.seen,
			resultSeen: entry?.resultSeen,
		});
		expect(accepted.status, accepted.text).toBe(200);
		const after = JSON.parse(readFileSync(committed, "utf8"));
		expect(
			after.results.find(
				(r: { point: string; change: string }) =>
					r.point === "until-pause" && r.change === "none",
			),
		).toEqual({
			case: "recorded",
			point: "until-pause",
			change: "none",
			cutAt: record.cutAt,
			...(record.until === undefined ? {} : { until: record.until }),
			verdict: record.verdict,
			score: record.score,
			reason: record.reason,
			person: record.person,
			spend: record.spend,
			differing: record.differing,
		});
		expect(after.results).toHaveLength(2);
	} finally {
		await view.close();
	}
});
