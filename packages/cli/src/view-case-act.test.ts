import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Fact,
	type History,
	historyText,
	recordHistoryWithin,
	type Store,
	writeNew,
} from "@psytogen/flow";
import type { InstanceHistoryRead } from "@psytogen/observatory/model";
import { Effect } from "effect";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	expectTypeOf,
	test,
} from "vitest";
import { CASE_BODY_MOST, caseAct, type RowSeen } from "./view-acts.js";
import type { DeclaredEval } from "./view-evals.js";
import {
	type CaseHistory,
	HISTORY_MOST,
	type HistoryShown,
	historyShown,
	wordsIn,
} from "./view-running.js";
import { serveView, type ViewServer } from "./view-server.js";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const TOKEN = "fake-token-for-the-case-act";
const ID = "Order.fulfil:Order-9";
const DIR = "backend/src/modules/Order/evals/fulfil";

const FULFIL: DeclaredEval = {
	name: "Order.fulfil",
	module: "Order",
	modulePath: "backend/src/modules/Order",
	eval: "fulfil",
	flow: "Order.fulfil",
};

const fact = (
	entityId: string,
	seq: number,
	payload: { type: string; [key: string]: unknown },
): Fact => ({
	entityId,
	seq,
	kind: payload.type,
	payload,
	recordedAt: new Date(Date.UTC(2026, 11, 15, 12, 0, seq)),
	version: 1,
});

const HISTORY: History = {
	id: ID,
	facts: [
		fact(ID, 1, {
			type: "flow_started",
			flow: "Order.fulfil",
			input: {},
			version: "1",
		}),
		fact(ID, 2, { type: "wait_started", name: "message", kind: "signal" }),
		fact(ID, 3, {
			type: "wait_ended",
			name: "message",
			signal: 1,
			payload: { text: "where is my parcel" },
			from: "user:u-118",
		}),
		fact(ID, 4, {
			type: "wait_ended",
			name: "approve",
			signal: 2,
			payload: { yes: true },
			from: "user:u-118",
		}),
		fact(ID, 5, {
			type: "wait_ended",
			name: "message",
			signal: 3,
			payload: {},
			from: "agent:a-1",
		}),
		fact(ID, 6, { type: "wait_ended", name: "pause", timedOut: true }),
		fact("Customer:c-1", 1, { type: "created" }),
	],
};
const TEXT = historyText(HISTORY);

let scratch: string;
let root: string;
let outside: string;
let view: ViewServer;
const said: string[] = [];
let told = 0;
let row: RowSeen | null = { state: "waiting", head: 6, flow: "Order.fulfil" };
let during: () => void = () => {};
const recorded = (history: History): CaseHistory => {
	const shown = historyShown(history);
	return shown === null ? null : { history, shown };
};
let current: CaseHistory = recorded(HISTORY);

beforeAll(async () => {
	scratch = mkdtempSync(join(tmpdir(), "psytogen-case-act-"));
	root = join(scratch, "diagrams");
	outside = join(scratch, "outside");
	mkdirSync(outside);
	cpSync(join(REPO, "packages/mapper/fixtures/diagrams"), root, {
		recursive: true,
		filter: (from) => !from.includes(".psytogen"),
	});
	view = await serveView({
		key: "diagrams",
		page: "/nonexistent",
		reads: {},
		acts: caseAct({
			root,
			seen: async () => row,
			history: async () => {
				during();
				return current;
			},
			declared: () => [FULFIL],
			said: (line) => said.push(line),
			told: () => {
				told += 1;
			},
		}),
		port: 0,
		token: TOKEN,
	});
});

afterAll(async () => {
	await view.close();
	rmSync(scratch, { recursive: true, force: true });
});

beforeEach(() => {
	row = { state: "waiting", head: 6, flow: "Order.fulfil" };
	during = () => {};
	current = recorded(HISTORY);
});

const tree = (dir: string): string[] =>
	readdirSync(dir, { recursive: true, encoding: "utf8" }).sort();

const ask = (
	body: string,
	headers: Record<string, string> = {},
): Promise<{ status: number; line: string }> =>
	new Promise((done, failed) => {
		const req = request(
			{
				host: "127.0.0.1",
				port: view.port,
				path: "/api/diagrams/act/case",
				method: "POST",
				headers: {
					host: `127.0.0.1:${view.port}`,
					cookie: `psytogen-view-${view.port}=${TOKEN}`,
					origin: `http://127.0.0.1:${view.port}`,
					"sec-fetch-site": "same-origin",
					"content-type": "application/json",
					...headers,
				},
			},
			(res) => {
				heard = true;
				const chunks: Buffer[] = [];
				res.on("data", (chunk: Buffer) => chunks.push(chunk));
				res.on("end", () => {
					const text = Buffer.concat(chunks).toString("utf8");
					let line = text;
					try {
						line = String((JSON.parse(text) as { line: unknown }).line);
					} catch {}
					done({ status: res.statusCode ?? 0, line });
				});
			},
		);
		let heard = false;
		req.on("socket", (socket) => socket.on("error", () => {}));
		req.on("error", (error) => {
			if (!heard) failed(error);
		});
		req.end(body);
	});

const asked = (fields: Record<string, string>) =>
	ask(
		JSON.stringify({
			eval: "Order.fulfil",
			id: ID,
			head: "6",
			...fields,
		}),
	);

const cases = () => join(root, DIR, "cases");

describe("the case act", () => {
	test("adds the history its read gave and its outcome, whole, and says neither the outcome's words nor more than two files", async () => {
		const before = tree(scratch);
		const told0 = told;
		const answer = await asked({
			name: "late-parcel",
			outcome: "  Paid once.\nNo second charge.  ",
		});
		expect(answer).toEqual({
			status: 200,
			line: "added cases/late-parcel.history.json and its outcome to Order.fulfil; nothing committed",
		});
		expect(
			readFileSync(join(cases(), "late-parcel.history.json"), "utf8"),
		).toBe(TEXT);
		expect(readFileSync(join(cases(), "late-parcel.outcome.md"), "utf8")).toBe(
			"Paid once.\nNo second charge.\n",
		);
		expect(tree(scratch).filter((p) => !before.includes(p))).toEqual([
			`diagrams/${DIR}/cases/late-parcel.history.json`,
			`diagrams/${DIR}/cases/late-parcel.outcome.md`,
		]);
		expect(told).toBe(told0 + 1);
		expect(said.join("\n")).not.toContain("Paid once");
		expect(answer.line).not.toContain("Paid once");
	});

	test("refuses each name the case's rule refuses, an undeclared eval, a bad head and an outcome past its bound or holding a control character, 400, writing nothing", async () => {
		const before = tree(scratch);
		for (const name of [
			"..",
			"../escape",
			"a/b",
			"a\\b",
			"a\u0000b",
			"/abs",
			"case.",
			"Upper",
			"a".repeat(65),
			"-lead",
			"-",
			"\u0430bc",
			"ok\n",
			"",
		]) {
			const answer = await asked({ name });
			expect(answer.status, name).toBe(400);
			expect(answer.line).toBe(
				"case takes name, a case's name: a-z, 0-9 and -, a letter first, at most 64",
			);
		}
		expect((await asked({ name: "ok", eval: "Order.ship" })).status).toBe(400);
		expect((await asked({ name: "ok", head: "6a" })).status).toBe(400);
		const OUTCOME_REFUSED =
			"the outcome takes plain words of at most 4,096 bytes, as Evals shows them whole: no control character but a line break or a tab, and no direction override";
		expect((await asked({ name: "ok", outcome: "é".repeat(2049) })).line).toBe(
			OUTCOME_REFUSED,
		);
		expect((await asked({ name: "ok", outcome: "a\u0007b" })).line).toBe(
			OUTCOME_REFUSED,
		);
		expect((await asked({ name: "ok", outcome: "a\rb" })).status).toBe(400);
		expect(
			(await asked({ name: "ok", outcome: "pay \u202eevil" })).status,
		).toBe(400);
		expect((await asked({ name: "ok", more: "x" })).status).toBe(400);
		expect(tree(scratch)).toEqual(before);
	});

	test("an outcome of the bound whole is taken under the act's own body bound", async () => {
		const answer = await asked({ name: "wide", outcome: "é".repeat(2048) });
		expect(answer.status).toBe(200);
		expect(CASE_BODY_MOST).toBe(4096 + 2 * 4096);
	});

	test("refuses a name the eval holds, a history whose head is not the dialog's, one past its bound, another flow's instance and no row, 409, writing nothing", async () => {
		const before = tree(scratch);
		expect(await asked({ name: "recorded" })).toEqual({
			status: 409,
			line: "Order.fulfil holds a case recorded already; nothing written, name another",
		});
		current = recorded({
			id: ID,
			facts: [...HISTORY.facts, fact(ID, 7, { type: "wait_started" })],
		});
		expect((await asked({ name: "moved" })).line).toBe(
			`${ID} moved since the page read it at seq 6: it is at seq 7; nothing written, read it again`,
		);
		current = {
			refused: `${ID} holds more than ${HISTORY_MOST} facts with the entities its steps name; psytogen history writes it whole`,
		};
		expect((await asked({ name: "long" })).status).toBe(409);
		current = null;
		expect((await asked({ name: "unstarted" })).line).toBe(
			`no flow was started at ${ID}; nothing written`,
		);
		current = recorded(HISTORY);
		row = { state: "waiting", head: 6, flow: "Order.ship" };
		expect((await asked({ name: "other" })).status).toBe(409);
		row = null;
		expect((await asked({ name: "none" })).line).toBe(
			`no instance is recorded at ${ID}`,
		);
		expect(tree(scratch)).toEqual(before);
	});

	test("refuses a cases/ or an eval's directory that is a link out of the root, writing nothing there", async () => {
		const real = join(root, DIR, "cases.real");
		renameSync(cases(), real);
		symlinkSync(outside, cases());
		try {
			const answer = await asked({ name: "linked" });
			expect(answer).toEqual({
				status: 409,
				line: `eval: ${DIR}/cases is no directory of its own, as an eval's cases is; next: make it a directory holding each <case>.history.json`,
			});
			expect(readdirSync(outside)).toEqual([]);
		} finally {
			rmSync(cases());
			renameSync(real, cases());
		}
		const evalDir = join(root, DIR);
		renameSync(evalDir, join(outside, "fulfil"));
		symlinkSync(join(outside, "fulfil"), evalDir);
		try {
			const answer = await asked({ name: "linked" });
			expect(answer.line).toBe(
				`${DIR} is a link or leads out of the project; nothing written`,
			);
			expect(
				existsSync(join(outside, "fulfil/cases/linked.history.json")),
			).toBe(false);
		} finally {
			rmSync(evalDir);
			renameSync(join(outside, "fulfil"), evalDir);
		}
	});

	test("a case written while its history is read is never overwritten, and an outcome that cannot be written takes the history back", async () => {
		during = () => writeFileSync(join(cases(), "racy.history.json"), "theirs");
		expect(await asked({ name: "racy" })).toEqual({
			status: 409,
			line: "Order.fulfil holds a case racy already; nothing written, name another",
		});
		expect(readFileSync(join(cases(), "racy.history.json"), "utf8")).toBe(
			"theirs",
		);
		during = () => writeFileSync(join(cases(), "half.outcome.md"), "theirs");
		expect((await asked({ name: "half", outcome: "mine" })).status).toBe(409);
		expect(existsSync(join(cases(), "half.history.json"))).toBe(false);
		expect(readFileSync(join(cases(), "half.outcome.md"), "utf8")).toBe(
			"theirs",
		);
		rmSync(join(cases(), "racy.history.json"));
		rmSync(join(cases(), "half.outcome.md"));
		during = () => {};
		const stuck = join(cases(), `torn.outcome.md.${process.pid}.tmp`);
		mkdirSync(stuck);
		expect(await asked({ name: "torn", outcome: "mine" })).toEqual({
			status: 409,
			line: `${DIR}/cases/torn.outcome.md cannot be written (ERR_FS_EISDIR): the history written is removed, no half case`,
		});
		expect(existsSync(join(cases(), "torn.history.json"))).toBe(false);
		rmSync(stuck, { recursive: true });
		expect(readdirSync(cases()).filter((f) => f.endsWith(".tmp"))).toEqual([]);
	});

	test("makes cases/ where it is absent, and keeps one made meanwhile with what it holds", async () => {
		const kept = join(root, DIR, "cases.kept");
		renameSync(cases(), kept);
		try {
			const stuck = join(cases(), `bare.outcome.md.${process.pid}.tmp`);
			during = () => mkdirSync(stuck, { recursive: true });
			expect((await asked({ name: "bare", outcome: "mine" })).status).toBe(409);
			expect(readdirSync(cases())).toEqual([
				`bare.outcome.md.${process.pid}.tmp`,
			]);
			rmSync(cases(), { recursive: true });
			during = () => {};
			expect((await asked({ name: "first" })).status).toBe(200);
			expect(readdirSync(cases())).toEqual(["first.history.json"]);
		} finally {
			rmSync(cases(), { recursive: true, force: true });
			renameSync(kept, cases());
		}
	});

	test("writeNew never replaces a file or a link there, and leaves no temporary file", () => {
		const at = join(scratch, "new");
		mkdirSync(at);
		writeFileSync(join(at, "taken"), "theirs");
		symlinkSync(join(at, "nowhere"), join(at, "dangling"));
		for (const name of ["taken", "dangling"])
			expect(() => writeNew(join(at, name), "mine")).toThrow(
				expect.objectContaining({ code: "EEXIST" }),
			);
		expect(readFileSync(join(at, "taken"), "utf8")).toBe("theirs");
		expect(existsSync(join(at, "nowhere"))).toBe(false);
		writeNew(join(at, "made"), "mine");
		expect(readFileSync(join(at, "made"), "utf8")).toBe("mine");
		expect(readdirSync(at).sort()).toEqual(["dangling", "made", "taken"]);
		rmSync(at, { recursive: true });
	});

	test("behind the acts' one door: another origin, another site, a rebinding host and a body of 1 MB are refused before anything is written", async () => {
		const before = tree(scratch);
		const body = JSON.stringify({
			eval: "Order.fulfil",
			id: ID,
			head: "6",
			name: "door",
		});
		expect(
			(await ask(body, { origin: `http://127.0.0.1:${view.port + 1}` })).status,
		).toBe(403);
		expect((await ask(body, { "sec-fetch-site": "same-site" })).status).toBe(
			403,
		);
		expect(
			(await ask(body, { host: `rebound.example:${view.port}` })).status,
		).toBe(421);
		const huge = await ask(
			JSON.stringify({
				eval: "Order.fulfil",
				id: ID,
				head: "6",
				name: "huge",
				outcome: "x".repeat(1024 * 1024),
			}),
		);
		expect(huge.status).toBe(413);
		expect(tree(scratch)).toEqual(before);
	});
});

describe("what the dialog says it copies", () => {
	test("a history is read to its bound, each entity's highest seq read before it is loaded, none loaded past it", async () => {
		const highest: Record<string, number> = { [ID]: 3, "Customer:c-1": 20_000 };
		const loaded: string[] = [];
		const store = {
			highest: (entity: string) => Effect.succeed(highest[entity] ?? 0),
			load: (entity: string) => {
				loaded.push(entity);
				return Effect.succeed(
					entity === ID
						? [
								HISTORY.facts[0] as Fact,
								fact(ID, 2, {
									type: "step_completed",
									step: "s",
									entities: ["Customer:c-1"],
									result: null,
								}),
								fact(ID, 3, { type: "flow_completed", result: null }),
							]
						: [fact(entity, 1, { type: "created" })],
				);
			},
		} as unknown as Store;
		expect(
			await Effect.runPromise(recordHistoryWithin(store, ID, 10_000)),
		).toBe(undefined);
		expect(loaded).toEqual([ID]);
		highest["Customer:c-1"] = 9_997;
		const read = await Effect.runPromise(
			recordHistoryWithin(store, ID, 10_000),
		);
		expect(read?.facts.length).toBe(4);
		highest[ID] = 10_001;
		loaded.length = 0;
		expect(
			await Effect.runPromise(recordHistoryWithin(store, ID, 10_000)),
		).toBe(undefined);
		expect(loaded).toEqual([]);
	});

	test("a person's words by sender, counted from the waits that took their signals", () => {
		expect(wordsIn(HISTORY.facts)).toEqual([
			{ party: "user:u-118", messages: 1, answers: 1 },
		]);
	});

	test("its head, own facts, other entities and the bytes psytogen history writes; none without a start", () => {
		expect(historyShown(HISTORY)).toEqual({
			id: ID,
			head: 6,
			facts: 6,
			entities: 1,
			bytes: Buffer.byteLength(TEXT),
			words: [{ party: "user:u-118", messages: 1, answers: 1 }],
		});
		expect(historyShown({ id: ID, facts: HISTORY.facts.slice(1, 3) })).toBe(
			null,
		);
		expectTypeOf<InstanceHistoryRead>().toEqualTypeOf<HistoryShown>();
	});
});
