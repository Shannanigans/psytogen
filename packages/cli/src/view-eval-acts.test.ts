import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { type IncomingHttpHeaders, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	EVAL_ENV,
	EVAL_RUNS_DIR,
	type EvalResult,
	type EvalRunKept,
	recordedRun,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { contentSeen, type EvalSignal, type Spawner } from "./eval.js";
import { ALONGSIDE, evalActs, stoppable } from "./view-acts.js";
import { type DeclaredEval, evalReads } from "./view-evals.js";
import { serveView, type ViewServer } from "./view-server.js";

const NONE = { calls: 0, unpriced: 0, credits: 0, input: 0, output: 0 };

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const TOKEN = "fake-token-for-eval-acts";
const NAME = "Order.fulfil";
const RESULT = "backend/src/modules/Order/evals/fulfil/fulfil.json";

const FULFIL: DeclaredEval = {
	name: NAME,
	module: "Order",
	modulePath: "backend/src/modules/Order",
	eval: "fulfil",
	flow: NAME,
	cases: ["recorded"],
	points: [{ name: "after-start" }, { name: "until-pause", until: "pause" }],
	changes: ["none", "pause-2ms"],
	pass: { differing: 0 },
};

const result = (
	point: string,
	change: string,
	verdict: "pass" | "fail",
): EvalResult & EvalRunKept => ({
	person: { model: false },
	answers: [],
	replayed: [],
	case: "recorded",
	point,
	change,
	cutAt: 1,
	...(point === "until-pause" ? { until: 4 } : {}),
	verdict,
	score: verdict === "pass" ? 1 : 0.5,
	reason: verdict === "pass" ? "no fact differs" : "1 facts differ",
	spend: { recorded: NONE, replayed: NONE, person: NONE, judge: NONE },
	differing:
		verdict === "pass"
			? []
			: [{ seq: 4, recorded: "wait_started", replayed: null }],
});

let scratch: string;
let root: string;
let runs: string;
let view: ViewServer;
const said: string[] = [];
const wrote: string[] = [];
let told = 0;
const spawned: { argv: string[]; point?: string; change?: string }[] = [];
let ending: "pass" | "fail" | "none" | "said" = "pass";
let release: (() => void) | undefined;
const killed: EvalSignal[] = [];

const fake: Spawner = (argv, _cwd, env, write) => {
	const point = env[EVAL_ENV.point];
	const change = env[EVAL_ENV.change];
	spawned.push({
		argv,
		...(point ? { point } : {}),
		...(change ? { change } : {}),
	});
	let stopped = false;
	const ran = (async () => {
		if (point === undefined || change === undefined) return 2;
		if (ending === "none") return 1;
		if (ending === "said") {
			write("Startup Error: the fake vitest found no config\n");
			return 1;
		}
		if (release === undefined && point === "after-start")
			await new Promise<void>((done) => {
				release = done;
			});
		if (stopped) return 130;
		const verdict = ending;
		await Effect.runPromise(
			recordedRun(
				String(env[EVAL_ENV.runs]),
				{ eval: NAME, flow: NAME, case: "recorded", point, change },
				Effect.succeed(result(point, change, verdict)),
			),
		);
		writeFileSync(
			String(env[EVAL_ENV.report]),
			JSON.stringify({
				cells: 1,
				left: [],
				accepted: false,
				results: [
					{
						case: "recorded",
						point,
						change,
						verdict,
						agrees: verdict === "pass",
					},
				],
			}),
		);
		write("the fake vitest ran one case\n");
		return verdict === "pass" ? 0 : 1;
	})();
	return Object.assign(ran, {
		kill: (signal: EvalSignal) => {
			killed.push(signal);
			stopped = true;
			release?.();
		},
	});
};

beforeAll(async () => {
	scratch = mkdtempSync(join(tmpdir(), "psytogen-eval-acts-"));
	root = join(scratch, "diagrams");
	cpSync(join(REPO, "packages/mapper/fixtures/diagrams"), root, {
		recursive: true,
		filter: (from) => !from.includes(".psytogen"),
	});
	const modules = join(root, "node_modules");
	mkdirSync(join(modules, "@psytogen"), { recursive: true });
	for (const [name, dir] of [
		["vitest", join(REPO, "node_modules/vitest")],
		["effect", join(REPO, "packages/flow/node_modules/effect")],
		["@psytogen/flow", join(REPO, "packages/flow")],
		["@psytogen/mapper", join(REPO, "packages/mapper")],
	] as const)
		symlinkSync(dir, join(modules, name));
	runs = join(root, EVAL_RUNS_DIR);
	for (const [point, change, verdict] of [
		["until-pause", "none", "fail"],
		["until-pause", "pause-2ms", "pass"],
	] as const) {
		await Effect.runPromise(
			recordedRun(
				runs,
				{ eval: NAME, flow: NAME, case: "recorded", point, change },
				Effect.succeed(result(point, change, verdict)),
			),
		);
		await new Promise((done) => setTimeout(done, 5));
	}
	const declared = () => [FULFIL];
	view = await serveView({
		key: "diagrams",
		page: "/nonexistent",
		reads: evalReads({ root, declared }),
		acts: evalActs({
			root,
			declared,
			env: {},
			said: (line) => said.push(line),
			wrote: (text) => wrote.push(text),
			told: () => {
				told += 1;
			},
			spawner: fake,
		}),
		alongside: ALONGSIDE,
		port: 0,
		token: TOKEN,
	});
});

afterAll(async () => {
	await view.close();
	rmSync(scratch, { recursive: true, force: true });
});

type Asked = { status: number; headers: IncomingHttpHeaders; body: string };

const ask = (
	path: string,
	body: string,
	more: { headers?: Record<string, string>; drop?: readonly string[] } = {},
	method = "POST",
): Promise<Asked> =>
	new Promise((done, failed) => {
		const headers: Record<string, string> = {
			host: `127.0.0.1:${view.port}`,
			cookie: `psytogen-view-${view.port}=${TOKEN}`,
			origin: `http://127.0.0.1:${view.port}`,
			"sec-fetch-site": "same-origin",
			"content-type": "application/json",
			...more.headers,
		};
		for (const name of more.drop ?? []) delete headers[name];
		const req = request(
			{ host: "127.0.0.1", port: view.port, path, method, headers },
			(res) => {
				const chunks: Buffer[] = [];
				res.on("data", (chunk: Buffer) => chunks.push(chunk));
				res.on("end", () =>
					done({
						status: res.statusCode ?? 0,
						headers: res.headers,
						body: Buffer.concat(chunks).toString("utf8"),
					}),
				);
			},
		);
		req.on("error", failed);
		req.end(method === "POST" ? body : undefined);
	});

const answer = async (path: string, body: object | string) => {
	const got = await ask(
		path,
		typeof body === "string" ? body : JSON.stringify(body),
	);
	return [got.status, (JSON.parse(got.body) as { line: string }).line] as const;
};

const RUN = "/api/diagrams/act/run";
const ACCEPT = "/api/diagrams/act/accept";
const STOP = "/api/diagrams/act/stop";

const runFiles = () =>
	readdirSync(join(runs, NAME)).filter((f) => f.endsWith(".json"));

type Row = {
	file: string;
	seen: string;
	state: string;
	point: string;
	change: string;
};

const listed = async (): Promise<{ rows: Row[]; resultSeen: string }> => {
	const reads = evalReads({ root, declared: () => [FULFIL] });
	const page = await reads.evalRuns([], new URLSearchParams(`name=${NAME}`));
	const evals = await reads.evals([], new URLSearchParams());
	return {
		rows: (JSON.parse(page?.text ?? "{}") as { rows: Row[] }).rows,
		resultSeen: (
			JSON.parse(evals?.text ?? "{}") as { evals: { resultSeen: string }[] }
		).evals[0]?.resultSeen as string,
	};
};

describe("an eval's cell run from the page", () => {
	test("run takes a declared eval, case, point and change, and runs that cell through the command's own path: the project's Vitest on the evals config and the eval's file, the case in its environment, its line answered and printed, the page told", async () => {
		spawned.length = 0;
		said.length = 0;
		const before = runFiles().length;
		const told0 = told;
		const [status, line] = await answer(RUN, {
			eval: NAME,
			case: "recorded",
			point: "until-pause",
			change: "none",
		});
		expect([status, line]).toEqual([
			200,
			"Order.fulfil/recorded:until-pause under none: pass",
		]);
		expect(spawned).toHaveLength(1);
		expect(spawned[0]?.argv.slice(2)).toEqual([
			"run",
			"--config",
			"vitest.evals.config.ts",
			"backend/src/modules/Order/evals/fulfil/fulfil.eval.ts",
		]);
		expect([spawned[0]?.point, spawned[0]?.change]).toEqual([
			"until-pause",
			"none",
		]);
		expect(runFiles()).toHaveLength(before + 1);
		expect(said).toEqual([
			"Order.fulfil/recorded:until-pause under none: pass",
		]);
		expect(wrote.join("")).toContain("the fake vitest ran one case");
		expect(told).toBe(told0 + 1);
	});

	test("a cell that differs answers 200 with the command's line naming its accept; one that does not finish 409 with the command's line, saying where its output went when it printed any", async () => {
		ending = "fail";
		expect(
			await answer(RUN, {
				eval: NAME,
				case: "recorded",
				point: "until-pause",
				change: "pause-2ms",
			}),
		).toEqual([
			200,
			"Order.fulfil/recorded:until-pause under pause-2ms: fail · differs from the committed result; accept it with psytogen eval Order.fulfil/recorded:until-pause --change pause-2ms --accept",
		]);
		ending = "none";
		expect(
			await answer(RUN, {
				eval: NAME,
				case: "recorded",
				point: "until-pause",
				change: "none",
			}),
		).toEqual([409, "eval: Order.fulfil did not finish: 0 of its cells ran"]);
		ending = "said";
		expect(
			await answer(RUN, {
				eval: NAME,
				case: "recorded",
				point: "until-pause",
				change: "none",
			}),
		).toEqual([
			409,
			"eval: Order.fulfil did not finish: 0 of its cells ran; its output is printed where psytogen view runs",
		]);
		expect(wrote.at(-1)).toBe(
			"Startup Error: the fake vitest found no config\n",
		);
		ending = "pass";
	});

	test("every other body is refused 400 in one line, nothing run: not JSON, a key not taken or twice, an eval not declared or not of the form, a point or change the eval does not declare", async () => {
		spawned.length = 0;
		const each = "run takes eval and case and point and change, each a string";
		const eval_ = "run takes eval, an eval the map declares as <Module>.<eval>";
		for (const [body, line] of [
			["eval=Order.fulfil", `run takes a JSON object: ${each}`],
			['["Order.fulfil"]', each],
			[
				'{"eval":"Order.fulfil","case":"recorded","point":"until-pause","change":"none","root":"/"}',
				each,
			],
			['{"eval":"Order.fulfil","point":1,"change":"none"}', each],
			[
				'{"eval":"Order.fulfil","eval":"Order.fulfil","point":"until-pause","change":"none"}',
				"run takes each key once",
			],
			['{"point":"until-pause","change":"none"}', eval_],
			['{"eval":"Order.ship","point":"until-pause","change":"none"}', eval_],
			[
				'{"eval":"Order.fulfil:until-pause","point":"until-pause","change":"none"}',
				eval_,
			],
			[
				'{"eval":"../../etc/passwd","point":"until-pause","change":"none"}',
				eval_,
			],
			[
				'{"eval":"Order.fulfil","case":"late-ship","point":"until-pause","change":"none"}',
				"run takes case, one Order.fulfil holds: recorded",
			],
			[
				'{"eval":"Order.fulfil","case":"../recorded","point":"until-pause","change":"none"}',
				"run takes case, one Order.fulfil holds: recorded",
			],
			[
				'{"eval":"Order.fulfil","case":"recorded","point":"until-paused","change":"none"}',
				"run takes point, one Order.fulfil declares: after-start, until-pause",
			],
			[
				'{"eval":"Order.fulfil","case":"recorded","point":"until-pause"}',
				"run takes change, one Order.fulfil declares: none, pause-2ms",
			],
			[
				'{"eval":"Order.fulfil","case":"recorded","point":"until-pause","change":"none; rm -rf /"}',
				"run takes change, one Order.fulfil declares: none, pause-2ms",
			],
		] as const) {
			expect([body, ...(await answer(RUN, body))]).toEqual([body, 400, line]);
		}
		expect(spawned).toEqual([]);
	});

	test("one act at a time: an accept or a second run while a run runs is refused 409, the run answered after", async () => {
		const first = answer(RUN, {
			eval: NAME,
			case: "recorded",
			point: "after-start",
			change: "none",
		});
		while (release === undefined) await new Promise((r) => setTimeout(r, 5));
		for (const [path, body] of [
			[
				RUN,
				{ eval: NAME, case: "recorded", point: "until-pause", change: "none" },
			],
			[ACCEPT, { eval: NAME, run: "x", runSeen: "none", resultSeen: "none" }],
		] as const)
			expect(await answer(path, body)).toEqual([
				409,
				"another act is running; ask again once it answers",
			]);
		release();
		expect((await first)[0]).toBe(200);
	});

	test("the acts are behind the one door end and resume pass: another origin or none, another site or none, no cookie or another, a form's or no type, another Host, a query or a token, a second segment, any method but POST, an over-long body; none runs", async () => {
		spawned.length = 0;
		const body = JSON.stringify({
			eval: NAME,
			case: "recorded",
			point: "until-pause",
			change: "none",
		});
		for (const path of [RUN, ACCEPT]) {
			for (const [more, status] of [
				[{ headers: { origin: "http://127.0.0.1:3000" } }, 403],
				[{ headers: { origin: `http://localhost:${view.port}` } }, 403],
				[{ headers: { origin: "null" } }, 403],
				[{ drop: ["origin"] }, 403],
				[{ headers: { "sec-fetch-site": "same-site" } }, 403],
				[{ headers: { "sec-fetch-site": "cross-site" } }, 403],
				[{ headers: { "sec-fetch-site": "none" } }, 403],
				[{ drop: ["sec-fetch-site"] }, 403],
				[{ drop: ["cookie"] }, 403],
				[{ headers: { cookie: `psytogen-view-${view.port}=fake-other` } }, 403],
				[{ headers: { "content-type": "text/plain" } }, 415],
				[
					{ headers: { "content-type": "multipart/form-data; boundary=x" } },
					415,
				],
				[{ drop: ["content-type"] }, 415],
				[{ headers: { host: "127.0.0.1:1" } }, 421],
			] as const)
				expect([path, more, (await ask(path, body, more)).status]).toEqual([
					path,
					more,
					status,
				]);
			expect((await ask(`${path}?eval=${NAME}`, body)).status).toBe(404);
			expect((await ask(`${path}?token=${TOKEN}`, body)).status).toBe(403);
			expect((await ask(`${path}/more`, body)).status).toBe(404);
			for (const method of ["GET", "HEAD", "PUT", "DELETE", "OPTIONS"])
				expect([method, (await ask(path, "", {}, method)).status]).toEqual([
					method,
					405,
				]);
			expect((await ask(path, `{"eval":"${"x".repeat(5000)}"}`)).status).toBe(
				413,
			);
		}
		expect(spawned).toEqual([]);
	});
});

describe("a run stopped from the page", () => {
	test("stop names the eval of the run going and is asked while it runs, behind the same door: SIGINT reaches the child that run started alone, the run answers 409 stopped and the stop 200, nothing written by either; with none going, another eval or a second stop, 409; any other body 400", async () => {
		release = undefined;
		killed.length = 0;
		spawned.length = 0;
		said.length = 0;
		const before = runFiles().length;
		expect(await answer(STOP, { eval: NAME })).toEqual([
			409,
			"no run of Order.fulfil is going from this page",
		]);
		const first = answer(RUN, {
			eval: NAME,
			case: "recorded",
			point: "after-start",
			change: "none",
		});
		while (release === undefined) await new Promise((r) => setTimeout(r, 5));
		for (const [body, line] of [
			["{}", "stop takes eval, an eval the map declares as <Module>.<eval>"],
			['{"eval":"Order.fulfil","run":"x"}', "stop takes eval, each a string"],
			[
				'{"eval":"Order.ship"}',
				"stop takes eval, an eval the map declares as <Module>.<eval>",
			],
		] as const)
			expect([body, ...(await answer(STOP, body))]).toEqual([body, 400, line]);
		for (const more of [
			{ headers: { origin: "http://127.0.0.1:3000" } },
			{ drop: ["cookie"] },
			{ headers: { "sec-fetch-site": "cross-site" } },
		])
			expect(
				(await ask(STOP, JSON.stringify({ eval: NAME }), more)).status,
			).toBe(403);
		expect(killed).toEqual([]);
		expect(await answer(STOP, { eval: NAME })).toEqual([
			200,
			"stopping Order.fulfil/recorded:after-start under none: SIGINT sent to the Vitest it started, as Ctrl-C sends it",
		]);
		expect(await answer(STOP, { eval: NAME })).toEqual([
			409,
			"no run of Order.fulfil is going from this page",
		]);
		expect(await first).toEqual([409, "Order.fulfil was stopped (exit 130)"]);
		expect(killed).toEqual(["SIGINT"]);
		expect(spawned).toHaveLength(1);
		expect(runFiles()).toHaveLength(before);
		expect(said).toEqual([
			"stopping Order.fulfil/recorded:after-start under none: SIGINT sent to the Vitest it started, as Ctrl-C sends it",
		]);
	});

	test("a stop asked before the run's child is started reaches it as it starts, once; the outer signals are heard as before", () => {
		const outer: [string, () => void][] = [];
		const { signals, stop } = stoppable({
			on: (signal, listener) => outer.push([signal, listener]),
			off: () => undefined,
		});
		const heard: string[] = [];
		expect(stop()).toBe(true);
		expect(stop()).toBe(false);
		signals.on("SIGTERM", () => heard.push("SIGTERM"));
		signals.on("SIGINT", () => heard.push("SIGINT"));
		expect(heard).toEqual(["SIGINT"]);
		expect(outer.map(([signal]) => signal)).toEqual(["SIGTERM", "SIGINT"]);
	});
});

describe("a run accepted from the page", () => {
	test("accept takes a run the server lists and what the page read of it and of the committed result, and writes its entry as --accept-run does; its line answered", async () => {
		const { rows, resultSeen } = await listed();
		const run = rows.find(
			(r) =>
				r.point === "until-pause" &&
				r.change === "none" &&
				r.state === "completed",
		) as Row;
		const before = JSON.parse(readFileSync(join(root, RESULT), "utf8"));
		const [status, line] = await answer(ACCEPT, {
			eval: NAME,
			run: run.file,
			runSeen: run.seen,
			resultSeen,
		});
		expect([status, line]).toEqual([
			200,
			`Order.fulfil/recorded:until-pause under none: ${JSON.parse(readFileSync(join(runs, run.file), "utf8")).verdict} · accepted from ${run.file}`,
		]);
		const after = JSON.parse(readFileSync(join(root, RESULT), "utf8"));
		const recorded = JSON.parse(readFileSync(join(runs, run.file), "utf8"));
		expect(
			after.results.find(
				(r: EvalResult) => r.point === "until-pause" && r.change === "none",
			),
		).toEqual({
			case: "recorded",
			point: "until-pause",
			change: "none",
			cutAt: recorded.cutAt,
			until: recorded.until,
			verdict: recorded.verdict,
			score: recorded.score,
			reason: recorded.reason,
			person: recorded.person,
			spend: recorded.spend,
			differing: recorded.differing,
		});
		expect(
			after.results.filter(
				(r: EvalResult) => !(r.point === "until-pause" && r.change === "none"),
			),
		).toEqual(
			before.results.filter(
				(r: EvalResult) => !(r.point === "until-pause" && r.change === "none"),
			),
		);
	});

	test("refused, nothing written: a result or a run changed since the page read it, a run not listed, not ended, or of a path; seen not of its form; no run named", async () => {
		const { rows, resultSeen } = await listed();
		const run = rows.find((r) => r.state === "completed") as Row;
		const held = readFileSync(join(root, RESULT));
		const ask_ = (more: Record<string, string>) =>
			answer(ACCEPT, {
				eval: NAME,
				run: run.file,
				runSeen: run.seen,
				resultSeen,
				...more,
			});
		const other = "0".repeat(64);
		expect(await ask_({ resultSeen: other })).toEqual([
			409,
			`eval: ${RESULT} changed since it was read; nothing written, read it again`,
		]);
		expect(await ask_({ runSeen: other })).toEqual([
			409,
			`eval: ${run.file} changed since it was read; nothing written, read it again`,
		]);
		expect(await ask_({ resultSeen: "none" })).toEqual([
			409,
			`eval: ${RESULT} changed since it was read; nothing written, read it again`,
		]);
		const none = "Order.fulfil has no such run here; read its runs again";
		for (const file of [
			"Order.fulfil/../../../backend/src/modules/Order/evals/fulfil/fulfil.json",
			"../../package.json",
			"Order.fulfil/2026-01-01T00-00-00-000Z--recorded--until-pause--none.json",
			`Order.ship/${run.file.split("/")[1]}`,
		])
			expect(await ask_({ run: file })).toEqual([409, none]);
		for (const seen of ["", "unreadable", "../x", "A".repeat(64)])
			expect(await ask_({ runSeen: seen })).toEqual([
				400,
				"accept takes runSeen and resultSeen as the page read them",
			]);
		expect(
			await answer(ACCEPT, { eval: NAME, runSeen: run.seen, resultSeen }),
		).toEqual([
			400,
			"accept takes run, a run's file as the runs read names it",
		]);
		const current = join(
			runs,
			NAME,
			"2026-01-01T00-00-00-000Z--recorded--after-start--none.json",
		);
		writeFileSync(
			current,
			JSON.stringify({
				eval: NAME,
				flow: NAME,
				case: "recorded",
				point: "after-start",
				change: "none",
				started: "2026-01-01T00:00:00.000Z",
			}),
		);
		expect(
			await ask_({
				run: `${NAME}/2026-01-01T00-00-00-000Z--recorded--after-start--none.json`,
				runSeen: contentSeen(current),
			}),
		).toEqual([
			409,
			`eval: ${NAME}/2026-01-01T00-00-00-000Z--recorded--after-start--none.json has not ended: only a finished run is accepted`,
		]);
		renameSync(current, join(scratch, "current-run.json"));
		expect(readFileSync(join(root, RESULT))).toEqual(held);
	});

	test("a link among the runs, or a runs directory reached out of the root, refuses run and accept as the reads refuse them; a committed result swapped for a link out of the root after the page read it, its bytes the same, is refused at the write; nothing run or written", async () => {
		const { rows, resultSeen } = await listed();
		const run = rows.find((r) => r.state === "completed") as Row;
		const outside = join(scratch, "outside.json");
		writeFileSync(outside, readFileSync(join(runs, run.file)));
		const link = join(
			runs,
			NAME,
			"2026-01-02T00-00-00-000Z--recorded--until-pause--none.json",
		);
		symlinkSync(outside, link);
		spawned.length = 0;
		const stray = `.psytogen/evals/${NAME}/2026-01-02T00-00-00-000Z--recorded--until-pause--none.json`;
		expect(
			await answer(RUN, {
				eval: NAME,
				case: "recorded",
				point: "until-pause",
				change: "none",
			}),
		).toEqual([
			409,
			`run reads no run of ${NAME} while ${stray} is a link or no file of its own`,
		]);
		expect(
			await answer(ACCEPT, {
				eval: NAME,
				run: run.file,
				runSeen: run.seen,
				resultSeen,
			}),
		).toEqual([
			409,
			`accept reads no run of ${NAME} while ${stray} is a link or no file of its own`,
		]);
		expect(spawned).toEqual([]);
		renameSync(link, join(scratch, "the-link.json"));
		const result = join(root, RESULT);
		const kept = join(scratch, "fulfil-kept.json");
		const refusal = [
			409,
			`eval: ${RESULT} is a link, no file of its own or out of the root; nothing written`,
		];
		const asked = {
			eval: NAME,
			run: run.file,
			runSeen: run.seen,
			resultSeen,
		};
		renameSync(result, kept);
		const elsewhere = join(scratch, "elsewhere.json");
		writeFileSync(elsewhere, readFileSync(kept));
		symlinkSync(elsewhere, result);
		expect(contentSeen(result)).toBe(resultSeen);
		expect(await answer(ACCEPT, asked)).toEqual(refusal);
		expect(readFileSync(elsewhere)).toEqual(readFileSync(kept));
		renameSync(result, join(scratch, "the-result-link.json"));
		renameSync(kept, result);
		const own = join(root, ".psytogen");
		const away = join(scratch, "psytogen-away");
		renameSync(own, away);
		symlinkSync(away, own);
		const out = `.psytogen/evals/${NAME} is a link or no file of its own`;
		expect(
			await answer(RUN, {
				eval: NAME,
				case: "recorded",
				point: "until-pause",
				change: "none",
			}),
		).toEqual([409, `run reads no run of ${NAME} while ${out}`]);
		expect(
			(
				await evalReads({ root, declared: () => [FULFIL] }).evalRuns(
					[],
					new URLSearchParams(`name=${NAME}`),
				)
			)?.text,
		).toBe(`evalRuns reads no run of ${NAME} while ${out}`);
		expect(spawned).toEqual([]);
		renameSync(own, join(scratch, "the-psytogen-link"));
		renameSync(away, own);
	});
});
