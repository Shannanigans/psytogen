import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	actsOn,
	CHILD_COUNT_MOST,
	childCount,
	childPage,
	comingUp,
	completedSteps,
	costOfSteps,
	dueCounts,
	ENDED_COUNT_MOST,
	endedCount,
	endedPage,
	eraseStream,
	FAMILY_MOST,
	type Fact,
	FLOW_COUNT_MOST,
	FLOW_ENDS,
	familyFacts,
	flow,
	flowCounts,
	HELD_COUNT_MOST,
	heldCounts,
	inboxOf,
	latestFacts,
	latestOfKind,
	type NewFact,
	outboxOf,
	type PartyId,
	type PostgresStore,
	postgresStore,
	runFlow,
	SWEEP_INTERVAL,
	segmentsOf,
	statePage,
	step,
	trace,
} from "@psytogen/flow";
import { personal } from "@psytogen/flow/personal";
import {
	dueBounds,
	LABELLED_SPANS,
	THEME_PROPERTIES,
} from "@psytogen/observatory/model";
import { Duration, Effect, Exit, Schema, Scope } from "effect";
import { afterAll, expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import { browse, chromeFound, type Page } from "../../src/chrome.support.js";
import { actsOf } from "../../src/view-acts.js";
import type { ProjectRunner } from "../../src/view-project.js";
import {
	OBSERVATORY_PAGE,
	OBSERVATORY_THEMES,
	startView,
} from "../../src/view-reads.js";
import {
	DUE_LIMIT,
	dueCountsShown,
	dueFirsts,
	flowCountsShown,
	NO_JOURNAL,
	NONE_FOUND,
	readOnly,
	STEPS_MOST,
	shownOf,
	stateBehind,
} from "../../src/view-running.js";
import type { ViewServer } from "../../src/view-server.js";
import {
	messages,
	OUT,
	PERSON,
	REPLY,
	seed,
	started,
	timer,
} from "../running-system.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const DIAGRAMS = mkdtempSync(join(tmpdir(), "psytogen-diagrams-"));
cpSync(join(REPO, "packages/mapper/fixtures/diagrams"), DIAGRAMS, {
	recursive: true,
	filter: (from) => !from.includes(".psytogen"),
});
afterAll(() => rmSync(DIAGRAMS, { recursive: true, force: true }));
const JOURNAL = join(DIAGRAMS, "backend");
const NO_FACTS = join(REPO, "packages/cli/fixtures/clean");
const TOKEN = "fake-token-for-tests";
const SWEEP = Duration.toMillis(SWEEP_INTERVAL);

const viewOf = (root: string, database?: string) =>
	startView({
		root,
		options: {},
		page: OBSERVATORY_PAGE,
		home: join(root, "no-home"),
		psytogen: OBSERVATORY_THEMES,
		properties: THEME_PROPERTIES,
		port: 0,
		token: TOKEN,
		watch: () => ({ close: () => undefined }),
		database,
	});

const ask = (
	view: ViewServer,
	path: string,
): Promise<{ status: number; body: string }> =>
	new Promise((done, failed) => {
		const req = request(
			{
				host: "127.0.0.1",
				port: view.port,
				path,
				headers: {
					host: `127.0.0.1:${view.port}`,
					cookie: `psytogen-view-${view.port}=${TOKEN}`,
				},
			},
			(res) => {
				const chunks: Buffer[] = [];
				res.on("data", (chunk: Buffer) => chunks.push(chunk));
				res.on("end", () =>
					done({
						status: res.statusCode ?? 0,
						body: Buffer.concat(chunks).toString("utf8"),
					}),
				);
			},
		);
		req.on("error", failed);
		req.end();
	});

const read = async (view: ViewServer, path: string): Promise<unknown> => {
	const got = await ask(view, path);
	expect([path, got.status]).toEqual([path, 200]);
	return JSON.parse(got.body);
};

const listen = (view: ViewServer) => {
	const said: string[] = [];
	const req = request({
		host: "127.0.0.1",
		port: view.port,
		path: "/api/diagrams/events",
		headers: {
			host: `127.0.0.1:${view.port}`,
			cookie: `psytogen-view-${view.port}=${TOKEN}`,
		},
	});
	req.on("response", (res) =>
		res.on("data", (chunk: Buffer) => said.push(chunk.toString("utf8"))),
	);
	req.end();
	return {
		journal: () => said.join("").split("event: journal\n").length - 1,
		close: () => req.destroy(),
	};
};

const plain = (value: unknown) =>
	JSON.parse(
		JSON.stringify(value, (_key, v) =>
			v instanceof Map ? Object.fromEntries(v) : v,
		),
	);

const run = <A>(effect: Effect.Effect<A, unknown>) => Effect.runPromise(effect);

const offered = (row: Parameters<typeof actsOf>[0]) =>
	actsOf(row, { "Order.fulfil": "anyone" }, new Set(["Order.fulfil"]));

const said = (error: unknown): string =>
	error instanceof Error
		? `${error.message} ${said(error.cause)}`
		: typeof error === "object" && error !== null && "cause" in error
			? said(error.cause)
			: "";

test("psytogen view on a seeded store: each running read answers what the engine's function answers, a row sent with the step the engine says it is at and a held one with why, statePage walked by next meets each open row once, endedPage walked by next each ended row once, of each ended state and of all, of every flow, of each and of a flow no row holds, newest first, its cursor the row's lifecycle whole, endedCount every ended state counted to the engine's ceiling in one answer, of every flow or of one, statePage of one hold reason and heldCounts the engine's, dueCounts the engine's on the ruler's spans at the instant it names, every row with a due counted once, a refused query 400, the database answering and live, a burst of appends one journal tick, and a write on the URL it opens refused", async () => {
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(Scope.provide(postgresStore(url), scope));
			await run(seed(store, Date.now()));
			const view = await viewOf(JOURNAL, url);
			try {
				await checkReads(view, store);
				await checkLive(view, store);
			} finally {
				await view.close();
			}
			const reader = await run(
				Scope.provide(postgresStore(readOnly(url)), scope),
			);
			const write = await Effect.runPromise(
				Effect.flip(
					reader.append([
						{
							entityId: "Order.fulfil:o9",
							facts: [started("Order.fulfil")],
							after: 0,
						},
					]),
				),
			);
			expect(said(write)).toContain("read-only transaction");
			const rows = await run(
				store.sql<{ n: number }>`SELECT count(*)::int4 AS n FROM instances`,
			);
			expect(rows[0]?.n).toBe(17);
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 30_000);

test("each labelled span's first row is comingUp's after a cursor at the span's start: a row at a bound in the span it opens, a span with none answering none, and a row due a day ahead past the last", async () => {
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(Scope.provide(postgresStore(url), scope));
			await run(store.setup);
			const at = Date.parse("2030-01-01T00:00:00.000Z");
			const MINUTE = 60_000;
			const due: [string, number][] = [
				["b", MINUTE],
				["a", MINUTE],
				["c", MINUTE - 1],
				["d", 4 * MINUTE],
				["e", 20 * MINUTE],
				["f", 4 * 60 * MINUTE],
				["g", 24 * 60 * MINUTE],
			];
			await run(
				store.append(
					due.map(([id, ms]) => ({
						entityId: `Order.fulfil:${id}`,
						facts: [started("Order.fulfil"), timer("pause", at + ms)],
						after: 0,
					})),
				),
			);
			expect(LABELLED_SPANS.length).toBe(5);
			expect((await run(dueFirsts(store, at))).map((row) => row.id)).toEqual([
				"Order.fulfil:a",
				"Order.fulfil:e",
				"Order.fulfil:f",
			]);
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 30_000);

async function checkReads(
	view: ViewServer,
	store: PostgresStore,
): Promise<void> {
	const api = "/api/diagrams";
	const counted = await run(flowCounts(store, { limit: FLOW_COUNT_MOST }));
	expect(await read(view, `${api}/flowCounts`)).toEqual({
		state: "read",
		read: plain(flowCountsShown(counted)),
	});
	expect([
		counted.flows.map((f) => f.flow),
		counted.every.open.held.count,
		Object.keys(counted.every.open),
	]).toEqual([
		["Order.fulfil", "Order.ship"],
		1,
		["open", "running", "retrying", "waiting", "failing", "held"],
	]);
	expect(
		await read(
			view,
			`${api}/flowCounts?after=${encodeURIComponent("Order.fulfil")}`,
		),
	).toEqual({
		state: "read",
		read: plain(
			flowCountsShown(
				await run(
					flowCounts(store, { after: "Order.fulfil", limit: FLOW_COUNT_MOST }),
				),
			),
		),
	});
	const held = await run(statePage(store, { state: "held", limit: 50 }));
	expect(await read(view, `${api}/statePage?state=held`)).toEqual({
		state: "read",
		read: { rows: plain(held.map((row) => shownOf(row, offered))), next: null },
	});
	const failures = await run(
		statePage(store, { state: "held", reason: "failures", limit: 50 }),
	);
	expect([
		failures.map((row) => row.id),
		await read(view, `${api}/statePage?state=held&reason=failures`),
		await read(view, `${api}/statePage?reason=step`),
		await read(view, `${api}/heldCounts`),
		await read(view, `${api}/heldCounts?flow=Order.ship`),
	]).toEqual([
		["Order.fulfil:o4"],
		{
			state: "read",
			read: {
				rows: plain(failures.map((row) => shownOf(row, offered))),
				next: null,
			},
		},
		{ state: "read", read: { rows: [], next: null } },
		{
			state: "read",
			read: plain(await run(heldCounts(store, { limit: HELD_COUNT_MOST }))),
		},
		{
			state: "read",
			read: plain(
				await run(
					heldCounts(store, { flow: "Order.ship", limit: HELD_COUNT_MOST }),
				),
			),
		},
	]);
	const rows = (await read(view, `${api}/statePage`)) as {
		read: { rows: { id: string; stepAt?: string; holdReason?: string }[] };
	};
	expect(
		rows.read.rows
			.filter((r) => ["Order.fulfil:o2", "Order.fulfil:o4"].includes(r.id))
			.map(({ id, stepAt, holdReason }) => ({ id, stepAt, holdReason })),
	).toEqual([
		{ id: "Order.fulfil:o4", holdReason: "failures" },
		{ id: "Order.fulfil:o2", stepAt: "pick" },
	]);
	expect(await read(view, `${api}/comingUp?limit=1`)).toMatchObject({
		state: "read",
		read: {
			rows: plain(
				(await run(comingUp(store, { limit: 1 }))).map((row) =>
					shownOf(row, offered),
				),
			),
		},
	});
	const due = (await read(view, `${api}/dueCounts`)) as {
		state: string;
		read: {
			at: string;
			overdue: { count: number };
			bins: { count: number }[];
			later: { count: number };
		};
	};
	const at = Date.parse(due.read.at);
	expect(due).toEqual({
		state: "read",
		read: dueCountsShown(
			at,
			await run(
				dueCounts(store, {
					bounds: dueBounds(at).map((bound) => new Date(bound)),
					limit: DUE_LIMIT,
				}),
			),
			plain(
				(await run(dueFirsts(store, at))).map((row) => shownOf(row, offered)),
			),
		),
	});
	const spans = [due.read.overdue, ...due.read.bins, due.read.later].reduce(
		(n, span) => n + span.count,
		0,
	);
	expect(spans).toBe((await run(comingUp(store, { limit: 50 }))).length);
	expect(spans).toBeGreaterThan(0);
	const behind = async (facts: ReadonlyArray<Fact>) => {
		const rows = await run(
			store.rows([...new Set(facts.map((fact) => fact.entityId))]),
		);
		return facts.map((fact) => ({
			...fact,
			state: stateBehind(
				fact,
				rows.find((row) => row.id === fact.entityId),
			),
		}));
	};
	const facts = await run(latestFacts(store, { limit: 4 }));
	const latest = (await read(view, `${api}/latestFacts?limit=4`)) as {
		read: { rows: unknown; next: string };
	};
	const stated = await behind(facts);
	expect(latest.read.rows).toEqual(plain(stated));
	expect(stated.map((fact) => fact.state)).toContain(null);
	expect(stated.some((fact) => fact.state !== null)).toBe(true);
	const last = facts.at(-1);
	expect(JSON.parse(latest.read.next)).toEqual({
		entityId: last?.entityId,
		seq: last?.seq,
	});
	expect(
		await read(
			view,
			`${api}/latestFacts?limit=4&before=${encodeURIComponent(latest.read.next)}`,
		),
	).toEqual({
		state: "read",
		read: {
			rows: plain(
				await behind(await run(latestFacts(store, { limit: 4, before: last }))),
			),
			next: expect.any(String),
		},
	});
	const endedBy: Record<string, number[]> = {};
	for (const flow of [undefined, "Order.fulfil", "Order.ship", "Order.none"]) {
		const endings: Record<string, { count: number; more: boolean }> = {};
		for (const state of FLOW_ENDS) {
			endings[state] = await run(
				endedCount(store, { state, flow, limit: ENDED_COUNT_MOST }),
			);
		}
		endedBy[flow ?? "every"] = FLOW_ENDS.map(
			(state) => endings[state]?.count ?? -1,
		);
		const of = flow === undefined ? "" : `flow=${encodeURIComponent(flow)}`;
		expect(await read(view, `${api}/endedCount?${of}`)).toEqual({
			state: "read",
			read: endings,
		});
		for (const state of [undefined, ...FLOW_ENDS]) {
			const rows = await run(endedPage(store, { state, flow, limit: 50 }));
			expect([flow, state, rows.length]).toEqual([
				flow,
				state,
				state === undefined
					? (endedBy[flow ?? "every"] ?? []).reduce((n, c) => n + c, 0)
					: endings[state]?.count,
			]);
			const asked = `${of === "" ? "" : `&${of}`}${state === undefined ? "" : `&state=${state}`}`;
			const ended: string[] = [];
			let after = asked;
			for (let pages = 0; pages < 10; pages += 1) {
				const page = (await read(view, `${api}/endedPage?limit=1${after}`)) as {
					read: {
						rows: { id: string; flow: string; acts: string[] }[];
						next: string | null;
					};
				};
				ended.push(...page.read.rows.map((r) => r.id));
				for (const r of page.read.rows)
					expect(r.acts).toEqual(r.flow === "Order.fulfil" ? ["case"] : []);
				if (page.read.next === null) break;
				after = `${asked}&before=${encodeURIComponent(page.read.next)}`;
			}
			expect([flow, state, ended]).toEqual([
				flow,
				state,
				rows.map((r) => r.id),
			]);
		}
	}
	expect(endedBy).toEqual({
		every: [3, 2, 0, 1],
		"Order.fulfil": [2, 1, 0, 1],
		"Order.ship": [1, 1, 0, 0],
		"Order.none": [0, 0, 0, 0],
	});
	const open = (await run(statePage(store, { limit: 50 }))).map((r) => r.id);
	expect(open).toHaveLength(6);
	const walked: string[] = [];
	let before = "";
	for (let pages = 0; pages < 10; pages += 1) {
		const page = (await read(view, `${api}/statePage?limit=2${before}`)) as {
			read: { rows: { id: string }[]; next: string | null };
		};
		walked.push(...page.read.rows.map((r) => r.id));
		if (page.read.next === null) break;
		before = `&before=${encodeURIComponent(page.read.next)}`;
	}
	expect(walked).toEqual(open);
	for (const [path, line] of [
		[
			`${api}/statePage?state=failed`,
			"state takes one of open, running, retrying, waiting, failing, held",
		],
		[`${api}/comingUp?limit=0`, "limit takes a whole number from 1 to 50"],
		[`${api}/latestFacts?worktree=w1`, "latestFacts takes before, limit"],
		[
			`${api}/endedPage?state=held`,
			"state takes one of completed, failed, ended, closed",
		],
		[`${api}/endedPage?offset=1`, "endedPage takes state, flow, before, limit"],
		[`${api}/endedPage?flow=`, "flow takes a flow's name"],
		[
			`${api}/endedPage?flow=Order.ship&flow=Order.fulfil`,
			"endedPage takes flow once",
		],
		[`${api}/endedPage?limit=51`, "limit takes a whole number from 1 to 50"],
		[
			`${api}/endedPage?before=${encodeURIComponent('{"id":"Order.ship:s2"}')}`,
			"before takes the next the page before answered, whole",
		],
		[`${api}/endedCount?state=completed`, "endedCount takes flow"],
		[`${api}/endedCount?flow=`, "flow takes a flow's name"],
		[`${api}/endedCount?flow=a&flow=a`, "endedCount takes flow once"],
		[`${api}/dueCounts?limit=100`, "dueCounts takes no query"],
		[`${api}/flowCounts?limit=5`, "flowCounts takes after"],
		[
			`${api}/flowCounts?after=`,
			"after takes the last flow of the page before",
		],
		[`${api}/flowCounts?after=a&after=b`, "flowCounts takes after once"],
	] as const) {
		expect([path, await ask(view, path)]).toEqual([
			path,
			{ status: 400, body: `${line}\n` },
		]);
	}
}

async function checkLive(
	view: ViewServer,
	store: PostgresStore,
): Promise<void> {
	const deadline = Date.now() + 5_000;
	let status = (await read(view, "/api/diagrams/database")) as {
		live?: boolean;
	};
	while (status.live !== true && Date.now() < deadline) {
		await new Promise((done) => setTimeout(done, 100));
		status = (await read(view, "/api/diagrams/database")) as { live?: boolean };
	}
	expect(status).toMatchObject({ database: "answering", live: true });
	expect(JSON.stringify(status)).not.toContain("postgres:");
	await new Promise((done) => setTimeout(done, SWEEP + 500));
	const events = listen(view);
	try {
		await new Promise((done) => setTimeout(done, 200));
		for (let i = 0; i < 5; i += 1) {
			await Effect.runPromise(
				store.append([
					{
						entityId: `Order.ship:b${i}`,
						facts: [started("Order.ship")],
						after: 0,
					},
				]),
			);
		}
		await new Promise((done) => setTimeout(done, SWEEP + 800));
		expect(events.journal()).toBe(1);
	} finally {
		events.close();
	}
}

test("psytogen view with no journal, with none found and with a database that does not answer: the map serves, the database read says which, each running read answers its one line, 200, the door still refusing first, and no answer holds the URL's user or password", async () => {
	const none = await viewOf(NO_FACTS);
	try {
		expect(await read(none, "/api/clean/database")).toEqual({
			database: "no journal",
		});
		expect(await read(none, "/api/clean/statePage")).toEqual({
			state: "failed",
			line: NO_JOURNAL,
		});
		expect((await ask(none, "/api/clean/flows")).status).toBe(200);
	} finally {
		await none.close();
	}
	const unfound = await viewOf(JOURNAL);
	try {
		expect(await read(unfound, "/api/diagrams/database")).toEqual({
			database: "none found",
			line: NONE_FOUND,
		});
		expect(await read(unfound, "/api/diagrams/comingUp")).toEqual({
			state: "failed",
			line: NONE_FOUND,
		});
	} finally {
		await unfound.close();
	}
	const away = await viewOf(
		JOURNAL,
		"postgres://rs2-reader:not-this-secret@127.0.0.1:1/nowhere",
	);
	try {
		const status = (await read(away, "/api/diagrams/database")) as {
			state: string;
			line: string;
		};
		expect(status).toMatchObject({
			database: "not answering",
			at: { host: "127.0.0.1", port: "1", name: "nowhere" },
		});
		expect(status.line).toMatch(
			/^cannot read the journal: PgConnection: Failed to connect: connect ECONNREFUSED 127\.0\.0\.1:1$/,
		);
		const answers = [
			JSON.stringify(status),
			(await ask(away, "/api/diagrams/flowCounts")).body,
			(await ask(away, "/api/diagrams/latestFacts")).body,
		];
		for (const body of answers) {
			expect(body).not.toContain("not-this-secret");
			expect(body).not.toContain("rs2-reader");
		}
		expect(JSON.parse(answers[1] ?? "")).toMatchObject({ state: "failed" });
		expect(
			await ask(away, "/api/diagrams/statePage?state=failed"),
		).toMatchObject({ status: 400 });
		expect((await ask(away, "/api/diagrams/flows")).status).toBe(200);
	} finally {
		await away.close();
	}
});

test("one instance's read on a seeded store: its row as the engine's with the step it is at and why it is held, its journal a page at a time and every fact met once walking by next, the page's spans the engine's traceOf draws, equal to psytogen trace's on a journal a page holds, an id with no row null, and an id absent refused 400", async () => {
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(Scope.provide(postgresStore(url), scope));
			await run(seed(store, Date.now()));
			const long: NewFact[] = [];
			for (let i = 1; long.length < 119; i += 1) {
				long.push({ type: "step_started", step: `s${i}`, worker: "w" });
				long.push({
					type: "step_completed",
					step: `s${i}`,
					result: i,
					worker: "w",
				});
			}
			await run(
				store.append([
					{
						entityId: "Order.fulfil:long",
						facts: [started("Order.fulfil"), ...long.slice(0, 119)],
						after: 0,
					},
				]),
			);
			const view = await viewOf(JOURNAL, url);
			try {
				const api = "/api/diagrams/instance";
				const held = "Order.fulfil:o4";
				const [row] = await run(store.rows([held]));
				expect(
					await read(view, `${api}?id=${encodeURIComponent(held)}`),
				).toEqual({
					state: "read",
					read: {
						row: plain(row === undefined ? undefined : shownOf(row, offered)),
						erased: null,
						agent: null,
						facts: plain(await run(store.load(held))),
						spans: plain((await run(trace(store, held)))?.spans),
						next: null,
						segments: [
							{ id: held, segment: 1, state: "held", holdReason: "failures" },
						],
						inbox: [],
						wrote: [],
						delivery: null,
					},
				});
				const met: number[] = [];
				const pages: number[][] = [];
				let before = "";
				for (let walked = 0; walked < 5; walked += 1) {
					const page = (await read(
						view,
						`${api}?id=Order.fulfil%3Along${before}`,
					)) as {
						read: {
							facts: { seq: number }[];
							spans: { kind: string; seq: number }[];
							next: number | null;
						};
					};
					const seqs = page.read.facts.map((f) => f.seq);
					pages.push([seqs[0] ?? 0, seqs.at(-1) ?? 0, seqs.length]);
					met.unshift(...seqs);
					for (const span of page.read.spans) {
						if (span.kind !== "flow") expect(seqs).toContain(span.seq);
					}
					if (page.read.next === null) break;
					before = `&before=${page.read.next}`;
				}
				expect(pages).toEqual([
					[71, 120, 50],
					[21, 70, 50],
					[1, 20, 20],
				]);
				expect(met).toEqual(Array.from({ length: 120 }, (_, i) => i + 1));
				expect(await read(view, `${api}?id=Order.fulfil%3Anone`)).toEqual({
					state: "read",
					read: null,
				});
				expect(await ask(view, `${api}?before=3`)).toEqual({
					status: 400,
					body: "instance takes an instance's id\n",
				});
			} finally {
				await view.close();
			}
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 30_000);

test("an instance's children's read on a seeded store: its children counted as childCount counts them, what it cost alone and with every segment of each child on the first page as costOfSteps of completedSteps answers it, the steps it completed by name, a page of its children newest first each its row as statePage sends one with what its thread cost, walked by next each child once; a grandchild no child, a before no child of it none, an id with no row null, and a query refused 400", async () => {
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(Scope.provide(postgresStore(url), scope));
			await run(seed(store, Date.now()));
			const parent = "Order.fulfil:fam";
			const cost = (model: string, input: number, credits?: number) => ({
				model,
				reason: "answer",
				answered: model,
				input,
				output: input / 10,
				...(credits === undefined ? {} : { credits }),
			});
			const done = (step: string, spent?: object): NewFact => ({
				type: "step_completed",
				step,
				result: null,
				...(spent === undefined ? {} : { cost: spent }),
				worker: "w",
			});
			const child = (n: number) => `Order.fulfil:fam-c${n}`;
			await run(
				store.append([
					{
						entityId: parent,
						facts: [
							{
								...started("Order.fulfil"),
								snapshot: {
									passed: [
										{ kind: "step_completed", at: 1, payload: done("check") },
									],
								},
							},
							done("create", cost("m-a", 100, 0.5)),
							done("ship", cost("m-b", 20)),
						],
						after: 0,
					},
				]),
			);
			for (let n = 1; n <= 51; n += 1) {
				await run(
					store.append([
						{
							entityId: child(n),
							facts: [
								started("Order.fulfil", { parent }),
								...(n % 3 === 0
									? [done("create", cost("m-a", 10 * n, n / 100))]
									: []),
								...(n === 2
									? [{ type: "flow_closed", to: `${child(2)}#2`, worker: "w" }]
									: []),
								...(n % 4 === 0
									? [{ type: "flow_completed", result: null, worker: "w" }]
									: []),
							],
							after: 0,
						},
					]),
				);
			}
			await run(
				store.append([
					{
						entityId: `${child(2)}#2`,
						facts: [
							started("Order.fulfil", { parent }),
							done("create", cost("m-c", 40, 0.125)),
						],
						after: 0,
					},
					{
						entityId: `${child(1)}-g`,
						facts: [
							started("Order.fulfil", { parent: child(1) }),
							done("create", cost("m-a", 1000, 9)),
						],
						after: 0,
					},
				]),
			);
			const view = await viewOf(JOURNAL, url);
			try {
				const api = `/api/diagrams/children?id=${encodeURIComponent(parent)}`;
				const costed = async (ids: readonly string[], more = false) => {
					const read = await run(
						completedSteps(store, { ids, limit: STEPS_MOST }),
					);
					return { ...costOfSteps(read.steps), more: read.more || more };
				};
				const first = await run(childPage(store, { parent, limit: 50 }));
				const alone = await costed([parent]);
				expect(alone).toMatchObject({ calls: 2, unpriced: 1, credits: 0.5 });
				const rowOf = async (row: (typeof first)[number]) => ({
					...shownOf(row, offered),
					cost: await costed(segmentsOf(row.id)),
				});
				const answer = (await read(view, api)) as {
					state: string;
					read: { rows: { id: string }[]; next: string | null };
				};
				expect(answer).toEqual({
					state: "read",
					read: plain({
						count: await run(
							childCount(store, { parent, limit: CHILD_COUNT_MOST }),
						),
						alone,
						withChildren: await costed(
							[parent, ...first.flatMap((row) => segmentsOf(row.id))],
							true,
						),
						done: { steps: ["check", "create", "ship"], more: false },
						rows: await Promise.all(first.map(rowOf)),
						next: JSON.stringify({ id: first.at(-1)?.id }),
					}),
				});
				expect(answer.read.rows.map((r) => r.id)).toContain(`${child(2)}#2`);
				expect(answer.read.rows.map((r) => r.id)).not.toContain(child(2));
				const second = (await read(
					view,
					`${api}&before=${encodeURIComponent(answer.read.next ?? "")}`,
				)) as { read: { rows: { id: string }[]; next: string | null } };
				expect(second.read.next).toBeNull();
				const met = [...answer.read.rows, ...second.read.rows].map((r) => r.id);
				expect(met.toSorted()).toEqual(
					Array.from({ length: 51 }, (_, i) =>
						i === 1 ? `${child(2)}#2` : child(i + 1),
					).toSorted(),
				);
				expect(second.read.rows).toEqual(
					plain(
						await Promise.all(
							(
								await run(
									childPage(store, {
										parent,
										before: { id: first.at(-1)?.id ?? "" },
										limit: 50,
									}),
								)
							).map(rowOf),
						),
					),
				);
				const none = (await read(
					view,
					`${api}&before=${encodeURIComponent(JSON.stringify({ id: `${child(1)}-g` }))}`,
				)) as { read: { rows: unknown[]; next: string | null } };
				expect([none.read.rows, none.read.next]).toEqual([[], null]);
				expect(
					await read(
						view,
						`/api/diagrams/children?id=${encodeURIComponent(child(1))}`,
					),
				).toMatchObject({
					read: {
						count: { count: 1, more: false },
						rows: [{ id: `${child(1)}-g` }],
					},
				});
				expect(
					await read(view, "/api/diagrams/children?id=Order.fulfil%3Anone"),
				).toEqual({
					state: "read",
					read: null,
				});
				for (const [query, line] of [
					[`${api}&limit=1`, "children takes id, before"],
					["/api/diagrams/children", "children takes an instance's id"],
					[
						`${api}&before=fam-c1`,
						"before takes the next the page before answered, whole",
					],
				]) {
					expect([query, await ask(view, query ?? "")]).toEqual([
						query,
						{ status: 400, body: `${line}\n` },
					]);
				}
			} finally {
				await view.close();
			}
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 60_000);

const ROWS = `[...document.querySelectorAll(".run-table button.row")]`;
const IDS = `${ROWS}.map((b) => b.children[1].firstChild.textContent)`;
const STATES = `${ROWS}.map((b) => b.children[3].textContent + " " + b.children[4].textContent)`;
const PICKED = `document.querySelector('.run-table button.row[aria-current="true"]')`;
const SHOWN = `document.querySelector(".run-one .card-id")?.lastChild?.textContent`;
const asked = (read: string) =>
	`performance.getEntriesByType("resource").filter((e) => new URL(e.name).pathname === "/api/diagrams/${read}").length`;

const ids = async (page: Page) => (await page.evaluate(IDS)) as string[];

const MARKS = `${ROWS}.map((b) => b.children[0].textContent + " " + b.children[0].getAttribute("aria-label"))`;

const NOTE = `[...document.querySelectorAll(".run-coming .due-note")].map((t) => t.textContent).join(" · ")`;

test("Instances in Chrome on a seeded store: the sidebar marking Instances current, each row and the rail drawing its state's mark, each flow's row its ended count, a held row first, saying why, Coming up's bars and line drawn from dueCounts with the rows not yet due labelled and gliding, c and j walking them, a fact landing read again with the selected row kept by its id when a new held row takes its place, and space holding the screen still through a journal tick until pressed again", async () => {
	const chrome = chromeFound();
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(Scope.provide(postgresStore(url), scope));
			const at = Date.now();
			await run(seed(store, at));
			const view = await viewOf(JOURNAL, url);
			try {
				const seen = await browse(chrome, view.url, async (page) => {
					await page.until(`document.querySelector("svg.map .n") !== null`);
					await page.evaluate("performance.setResourceTimingBufferSize(10000)");
					await page.press("g");
					await page.press("i");
					await page.until(
						`${ROWS}.length === 6 && ${PICKED} !== null && ${RAIL_ENDED}.length === 3`,
					);
					const first = {
						ids: await ids(page),
						states: (await page.evaluate(STATES)) as string[],
						current: await page.evaluate(
							`document.querySelector('.sidebar a[aria-current="page"]')?.getAttribute("aria-label")`,
						),
						marks: await page.evaluate(
							`${ROWS}.map((b) => b.children[0].textContent + " " + b.children[0].getAttribute("aria-label"))`,
						),
						rail: await page.evaluate(
							`[...document.querySelectorAll(".run-flows .run-flow")].map((f) => f.querySelector(".run-counts").textContent)`,
						),
					};
					await page.until(`${NOTE}.includes(" later")`);
					const coming = (await page.evaluate(
						`[${NOTE}, document.querySelectorAll(".run-coming .due-bin").length > 0, getComputedStyle(document.querySelector(".run-coming g.due-glide")).transitionProperty, [...document.querySelectorAll(".run-coming .due-item title")].map((t) => t.textContent)]`,
					)) as unknown[];
					await page.press("c");
					await page.press("j");
					await page.until(
						`document.querySelector(".run-coming.focused .due-item.cur") !== null`,
					);
					coming.push(
						await page.evaluate(
							`document.querySelector(".run-coming .due-item.cur title").textContent`,
						),
					);
					await page.press("c");
					await page.press("j");
					await page.until(`${SHOWN} === ${IDS}[1]`);
					const picked = String(await page.evaluate(`${IDS}[1]`));
					const head = Number(
						await page.evaluate(`${PICKED}.children[7].textContent`),
					);
					await run(
						store.append([
							{
								entityId: "Order.fulfil:o6",
								facts: [
									started("Order.fulfil"),
									{
										type: "flow_held",
										reason: "failures",
										failures: 5,
										error: "e",
										inbox: 0,
										worker: "w",
									},
								],
								after: 0,
							},
							{
								entityId: picked,
								facts: [
									{
										type: "wait_started",
										name: "nudge",
										kind: "timer",
										until: at + 90_000,
										worker: "w",
									},
								],
								after: head,
							},
						]),
					);
					await page.until(
						`${IDS}.includes("Order.fulfil:o6") && ${PICKED}?.children[7].textContent === "${head + 1}"`,
					);
					const ticked = {
						ids: await ids(page),
						shown: await page.evaluate(SHOWN),
					};
					await page.press(" ");
					await page.until(
						`document.querySelector(".run-table .pane-head .meta")?.textContent.includes("paused")`,
					);
					const heard = Number(await page.evaluate(asked("database")));
					const paged = Number(await page.evaluate(asked("statePage")));
					await run(
						store.append([
							{
								entityId: "Order.ship:s9",
								facts: [started("Order.ship")],
								after: 0,
							},
						]),
					);
					await page.until(`${asked("database")} > ${heard}`);
					await new Promise((done) => setTimeout(done, 500));
					const paused = {
						shown: (await ids(page)).includes("Order.ship:s9"),
						paged: Number(await page.evaluate(asked("statePage"))) - paged,
					};
					await page.press(" ");
					await page.until(`${IDS}.includes("Order.ship:s9")`);
					return { first, coming, picked, ticked, paused };
				});
				expect([seen.first.ids[0], seen.first.states[0]]).toEqual([
					"Order.fulfil:o4",
					"held · failures",
				]);
				expect(seen.first.current).toBe("Instances");
				expect(seen.coming).toEqual([
					"labelled: the next 7, then the first in each span · 3 due now · 0 more within 24h · 0 later",
					true,
					"transform, d, opacity",
					["Order.ship:s1", "Order.fulfil:o3"],
					"Order.fulfil:o3",
				]);
				expect(seen.first.marks).toEqual([
					"▲ held",
					"○ open",
					"▷ running",
					"○ open",
					"◇ waiting",
					"◇ waiting",
				]);
				expect(seen.first.rail).toEqual([
					"○2▷1◇2▲1●6",
					"○1▷1◇1▲1●4",
					"○1▷0◇1▲0●2",
				]);
				expect(seen.picked).not.toBe("Order.fulfil:o4");
				expect(seen.ticked.shown).toBe(seen.picked);
				expect(seen.ticked.ids.slice(0, 2)).toEqual([
					"Order.fulfil:o4",
					"Order.fulfil:o6",
				]);
				expect(seen.paused).toEqual({ shown: false, paged: 0 });
			} finally {
				await view.close();
			}
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 90_000);

const INST = `document.querySelector(".inst-id")?.textContent`;
const STATE = `document.querySelector(".inst-state")?.textContent`;
const FACTS = `[...document.querySelectorAll(".inst-facts button.row")].map((b) => Number(b.children[0].textContent))`;
const CHOSEN = `Number(document.querySelector('.inst-facts button.row[aria-current="true"]')?.children[0].textContent)`;
const PLACE = `(document.querySelector('.run-strip .tally[data-key="7"]')?.textContent ?? "")`;
const META = `(document.querySelector(".run-table .pane-head .meta")?.textContent ?? "")`;
const RAIL_ENDED = `[...document.querySelectorAll(".run-flow .run-counts > :last-child")].map((e) => e.textContent).filter((t) => t.startsWith("●"))`;

test("the Instance screen in Chrome on a seeded store: enter on the held row opens it saying why, with focus on a filter a click left it on; tab from the flows gives the keys to the list; its journal and its steps drawn; a fact landing drawn on the tick with the fact chosen kept by its seq; esc back to Instances with the row it left selected; 7 listing the ended, the strip's ended place their sum and the line beneath each ended state's count, again the completed, each drawn ●, offering no act, enter opening one with focus on a rail flow a click left it on, x the failed, 7 then the closed, one opened likewise; a flow chosen on the rail with every ended state listing its ended alone, the head counting them, the strip every flow's, saying so, and the rail each flow's ● ended count", async () => {
	const chrome = chromeFound();
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(Scope.provide(postgresStore(url), scope));
			const at = Date.now();
			await run(seed(store, at));
			const view = await viewOf(JOURNAL, url);
			try {
				const seen = await browse(chrome, view.url, async (page) => {
					await page.until(`document.querySelector("svg.map .n") !== null`);
					await page.press("g");
					await page.press("i");
					await page.until(`${ROWS}.length === 6 && ${PICKED} !== null`);
					await page.click(".run-strip .tally");
					await page.until(
						`document.activeElement?.matches(".run-strip .tally") === true && ${PICKED} !== null`,
					);
					await page.press("Enter");
					await page.until(
						`${INST} === "Order.fulfil:o4" && ${FACTS}.length === 2`,
					);
					const held = {
						state: await page.evaluate(STATE),
						facts: await page.evaluate(FACTS),
						chosen: await page.evaluate(CHOSEN),
					};
					await page.press("Escape");
					await page.until(`${PICKED} !== null`);
					await page.click(".run-strip .tally");
					await page.press("f");
					await page.until(
						`document.querySelector(".run-flows.focused") !== null && document.activeElement?.matches(".run-strip .tally") === true`,
					);
					await page.press("Tab");
					await page.until(
						`document.querySelector(".run-table.focused") !== null && document.querySelector(".run-flows.focused") === null && !(document.activeElement instanceof HTMLButtonElement)`,
					);
					await page.press("j");
					await page.until(`${SHOWN} === ${IDS}[1]`);
					const picked = String(await page.evaluate(`${IDS}[1]`));
					const head = Number(
						await page.evaluate(`${PICKED}.children[7].textContent`),
					);
					await page.press("Enter");
					await page.until(
						`${INST} === "${picked}" && ${FACTS}.length === ${head}`,
					);
					await page.until(`${CHOSEN} === ${head}`);
					await run(
						store.append([
							{
								entityId: picked,
								facts: [
									{
										type: "wait_started",
										name: "nudge",
										kind: "timer",
										until: at + 90_000,
										worker: "w",
									},
								],
								after: head,
							},
						]),
					);
					await page.until(`${FACTS}.includes(${head + 1})`);
					const ticked = {
						chosen: await page.evaluate(CHOSEN),
						bars: await page.evaluate(
							`[...document.querySelectorAll(".tl-sp > title")].map((t) => t.textContent)`,
						),
					};
					await page.press("Escape");
					await page.until(`${ROWS}.length > 0 && ${SHOWN} === "${picked}"`);
					const back = await page.evaluate(SHOWN);
					await page.press("7");
					await page.until(
						`${ROWS}.length === 6 && ${IDS}.includes("Order.ship:s2") && ${PICKED} !== null && !${PLACE}.endsWith("–")`,
					);
					const ended = {
						place: await page.evaluate(PLACE),
						line: await page.evaluate(
							`document.querySelector(".run-strip .ended-line")?.textContent`,
						),
						head: await page.evaluate(
							`document.querySelector(".run-table .row.head")?.textContent`,
						),
					};
					await page.press("7");
					await page.until(
						`${ROWS}.length === 3 && !${IDS}.includes("Order.ship:s2") && ${PICKED} !== null`,
					);
					const completed = {
						ids: await ids(page),
						marks: await page.evaluate(MARKS),
						offered: await page.evaluate(OFFERED),
						pressed: await page.evaluate(
							`document.querySelector('.ended-line button[aria-pressed="true"]')?.textContent`,
						),
					};
					await page.click(".run-flows .run-flow");
					await page.until(
						`document.activeElement?.matches(".run-flows .run-flow") === true && ${PICKED} !== null`,
					);
					await page.press("Enter");
					await page.until(`${INST} === ${JSON.stringify(completed.ids[0])}`);
					const opened = {
						state: await page.evaluate(STATE),
						mark: await page.evaluate(
							`document.querySelector(".inst-title .mk")?.textContent`,
						),
					};
					await page.press("Escape");
					await page.until(`${ROWS}.length === 3`);
					await page.press("x");
					await page.until(`${ROWS}.length === 2`);
					await page.press("7");
					await page.until(`${ROWS}.length === 0`);
					await page.press("7");
					await page.until(`${ROWS}.length === 1 && ${PICKED} !== null`);
					await page.press("Enter");
					await page.until(`${INST} === "Order.fulfil:o8"`);
					const closed = {
						state: await page.evaluate(STATE),
						mark: await page.evaluate(
							`document.querySelector(".inst-title .mk")?.textContent`,
						),
					};
					await page.press("Escape");
					await page.until(`${ROWS}.length === 1`);
					await page.press("7");
					await page.until(`${ROWS}.length === 6`);
					await page.press("f");
					await page.press("j");
					await page.until(
						`${ROWS}.length === 4 && !${IDS}.includes("Order.ship:s2") && /^4 over/.test(${META}) && ${RAIL_ENDED}.length === 3`,
					);
					const byFlow = {
						ids: await ids(page),
						rail: await page.evaluate(
							`[...document.querySelectorAll(".run-flow .run-counts > :last-child")].map((e) => e.textContent)`,
						),
						place: await page.evaluate(PLACE),
						line: await page.evaluate(
							`document.querySelector(".run-strip .ended-line")?.textContent`,
						),
						of: await page.evaluate(
							`document.querySelector(".run-strip .strip-of")?.textContent`,
						),
						meta: await page.evaluate(META),
						notes: await page.evaluate(
							`[...document.querySelectorAll(".run-flows .note-line, .run-table .note-line")].map((e) => e.textContent)`,
						),
					};
					return {
						held,
						picked,
						head,
						ticked,
						back,
						ended,
						completed,
						opened,
						closed,
						byFlow,
					};
				});
				expect(seen.held).toEqual({
					state: "held · failures · Order.fulfil v1 · e",
					facts: [1, 2],
					chosen: 2,
				});
				expect(seen.picked).not.toBe("Order.fulfil:o4");
				expect(seen.ticked).toEqual({
					chosen: seen.head,
					bars: expect.arrayContaining(["◇ nudge"]),
				});
				expect(seen.back).toBe(seen.picked);
				expect(seen.ended).toEqual({
					place: "7●over6",
					line: "over:●3 completed · x▲2 failed · ○0 ended · ○1 closed",
					head: "idflowstateatbystartedheadinboxover",
				});
				expect(seen.completed).toMatchObject({
					marks: ["● completed", "● completed", "● completed"],
					offered: ["⏎ open", "y copy id"],
					pressed: "●3 completed",
				});
				expect([...seen.completed.ids].sort()).toEqual([
					"Order.fulfil:o7",
					"Order.fulfil:o8#2",
					"Order.ship:s7",
				]);
				expect(seen.opened.state).toMatch(/^completed · /);
				expect(seen.opened.mark).toBe("●");
				expect(seen.closed.state).toMatch(/^closed · /);
				expect(seen.closed.mark).toBe("○");
				expect({ ...seen.byFlow, ids: [...seen.byFlow.ids].sort() }).toEqual({
					ids: [
						"Order.fulfil:o5",
						"Order.fulfil:o7",
						"Order.fulfil:o8",
						"Order.fulfil:o8#2",
					],
					rail: ["●6", "●4", "●2"],
					place: "7●over6",
					line: "over:●3 completed · x▲2 failed · ○0 ended · ○1 closed",
					of: "the counts above are every flow's; Order.fulfil's own are in the flows on the left",
					meta: "4 over · Order.fulfil · newest first",
					notes: [],
				});
			} finally {
				await view.close();
			}
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 90_000);

const RAIL = `[...document.querySelectorAll(".run-flows .run-flow")].map((f) => f.querySelector(".fname .v").textContent + " " + f.querySelector(".run-counts").textContent)`;
const RAIL_CHOSEN = `(document.querySelector('.run-flows .run-flow[aria-current="true"] .fname .v')?.textContent ?? null)`;
const RAIL_EVERY = `(document.querySelector(".run-flows .fsteps.every")?.textContent ?? "")`;
const RAIL_META = `(document.querySelector(".run-flows .pane-head .meta")?.textContent ?? "")`;
const RAIL_NOTES = `[...document.querySelectorAll(".run-flows .note-line")].map((e) => e.textContent)`;
const many = (i: number) => `Many.f${String(i).padStart(2, "0")}`;

test("the rail on 52 flows: flowCounts walked by next meets each flow holding a row once in the engine's order; in Chrome the rail's first page every flow's row and 50 flows with its note, j past the last flow reading the next page and choosing its first, the table's head naming the flow chosen and counting its rows, a flow of ended rows alone listed with its ●, 7 listing its ended, a chosen flow kept when its last open row ends, a tick asking flowCounts, endedCount and heldCounts once each, the head of every ended state reading the rail's figure, and k above every flow's row the page before at its last flow", async () => {
	const chrome = chromeFound();
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(Scope.provide(postgresStore(url), scope));
			await run(store.setup);
			const at = Date.now();
			const waiting = Array.from({ length: 51 }, (_, i) => ({
				entityId: `${many(i + 1)}:a`,
				facts: [started(many(i + 1)), timer("pause", at + 3_600_000)],
				after: 0,
			}));
			await run(store.append(waiting.slice(0, 26)));
			await run(store.append(waiting.slice(26)));
			await run(
				store.append([
					{
						entityId: "Many.zz:a",
						facts: [
							started("Many.zz"),
							{ type: "flow_completed", result: null, worker: "w" },
						],
						after: 0,
					},
				]),
			);
			const view = await viewOf(JOURNAL, url);
			try {
				const walked: string[] = [];
				const pages: number[] = [];
				let after = "";
				for (let k = 0; k < 5; k += 1) {
					const page = (await read(
						view,
						`/api/diagrams/flowCounts${after}`,
					)) as { read: { flows: { flow: string }[]; next: string | null } };
					walked.push(...page.read.flows.map((f) => f.flow));
					pages.push(page.read.flows.length);
					if (page.read.next === null) break;
					after = `?after=${encodeURIComponent(page.read.next)}`;
				}
				const first = await run(flowCounts(store, { limit: FLOW_COUNT_MOST }));
				const second = await run(
					flowCounts(store, {
						after: first.flows.at(-1)?.flow,
						limit: FLOW_COUNT_MOST,
					}),
				);
				expect([pages, new Set(walked).size]).toEqual([[50, 2], 52]);
				expect(walked).toEqual(
					[...first.flows, ...second.flows].map((f) => f.flow),
				);
				const seen = await browse(chrome, view.url, async (page) => {
					await page.until(`document.querySelector("svg.map .n") !== null`);
					await page.evaluate("performance.setResourceTimingBufferSize(10000)");
					await page.press("g");
					await page.press("i");
					await page.until(
						`${RAIL}.length === 51 && ${RAIL_NOTES}.length === 1 && /●1$/.test(${RAIL}[0]) && ${RAIL_EVERY}.includes("instances")`,
					);
					const atRest = {
						rail: ((await page.evaluate(RAIL)) as string[]).filter(
							(_, i, all) => i < 2 || i === all.length - 1,
						),
						every: await page.evaluate(RAIL_EVERY),
						meta: await page.evaluate(RAIL_META),
						notes: await page.evaluate(RAIL_NOTES),
					};
					await page.press("f");
					for (let i = 0; i < 50; i += 1) await page.press("j");
					await page.until(`${RAIL_CHOSEN} === "Many.f50"`);
					await page.press("j");
					await page.until(
						`${RAIL_CHOSEN} === "Many.f51" && ${RAIL}.length === 3 && ${RAIL_EVERY}.includes("instances")`,
					);
					const paged = {
						rail: await page.evaluate(RAIL),
						every: await page.evaluate(RAIL_EVERY),
						meta: await page.evaluate(RAIL_META),
						notes: await page.evaluate(RAIL_NOTES),
						head: await page.evaluate(META),
					};
					await page.press("j");
					await page.until(
						`${RAIL_CHOSEN} === "Many.zz" && document.querySelector(".run-table .note-line")?.textContent === "No instance is not over of Many.zz."`,
					);
					const openHead = await page.evaluate(META);
					await page.press("7");
					await page.until(`${IDS}.length === 1 && /^1 over/.test(${META})`);
					const endedOnly = {
						openHead,
						ids: await ids(page),
						meta: await page.evaluate(META),
					};
					await page.press("k");
					await page.until(
						`${RAIL_CHOSEN} === "Many.f51" && ${META}.includes("Many.f51")`,
					);
					await new Promise((done) => setTimeout(done, 1_000));
					await page.evaluate("performance.clearResourceTimings()");
					await run(
						store.append([
							{
								entityId: `${many(51)}:a`,
								facts: [{ type: "flow_completed", result: null, worker: "w" }],
								after: 2,
							},
						]),
					);
					await page.until(
						`${RAIL}.includes("Many.f51 ▷0◇0▲0●1") && /●2$/.test(${RAIL}[0]) && ${IDS}.length === 1 && ${META} === "1 over · Many.f51 · newest first" && ${asked("flowCounts")} === 1 && ${asked("endedCount")} === 1 && ${asked("heldCounts")} === 1`,
					);
					await new Promise((done) => setTimeout(done, 1_000));
					const ticked = {
						chosen: await page.evaluate(RAIL_CHOSEN),
						rail: await page.evaluate(RAIL),
						meta: await page.evaluate(META),
						flowCounts: await page.evaluate(asked("flowCounts")),
						endedCount: await page.evaluate(asked("endedCount")),
						heldCounts: await page.evaluate(asked("heldCounts")),
					};
					await page.press("k");
					await page.until(`${RAIL_CHOSEN} === "every flow"`);
					await page.press("k");
					await page.until(
						`${RAIL_CHOSEN} === "Many.f50" && ${RAIL}.length === 51`,
					);
					const back = {
						meta: await page.evaluate(RAIL_META),
						notes: await page.evaluate(RAIL_NOTES),
					};
					return { atRest, paged, endedOnly, ticked, back };
				});
				expect(seen.atRest).toEqual({
					rail: [
						"every flow ▷0◇51▲0●1",
						"Many.f01 ▷0◇1▲0●0",
						"Many.f50 ▷0◇1▲0●0",
					],
					every: "50+ flows · 52 instances",
					meta: "f",
					notes: ["more flows on the next page: ↓ past the last flow"],
				});
				expect(seen.paged).toEqual({
					rail: [
						"every flow ▷0◇51▲0●1",
						"Many.f51 ▷0◇1▲0●0",
						"Many.zz ▷0◇0▲0●1",
					],
					every: "52 flows · 52 instances",
					meta: "page 2 f",
					notes: [],
					head: "1 not over · Many.f51 · needs you first, then by due",
				});
				expect(seen.endedOnly).toEqual({
					openHead: "0 not over · Many.zz · needs you first, then by due",
					ids: ["Many.zz:a"],
					meta: "1 over · Many.zz · newest first",
				});
				expect(seen.ticked).toEqual({
					chosen: "Many.f51",
					rail: [
						"every flow ▷0◇50▲0●2",
						"Many.f51 ▷0◇0▲0●1",
						"Many.zz ▷0◇0▲0●1",
					],
					meta: "1 over · Many.f51 · newest first",
					flowCounts: 1,
					endedCount: 1,
					heldCounts: 1,
				});
				expect(seen.back).toEqual({
					meta: "f",
					notes: ["more flows on the next page: ↓ past the last flow"],
				});
			} finally {
				await view.close();
			}
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 90_000);

const DIALOG = `document.querySelector(".canopy.act")`;
const ASKED = `(() => { const d = ${DIALOG}; const t = (s) => d.querySelector(s)?.textContent ?? null; return { title: t(".pane-head .title"), flow: t(".pane-head .meta"), state: t(".act-state"), database: t(".act-database"), refused: t(".act-refused") }; })()`;
const TOAST = `document.querySelector(".toast")?.textContent`;
const OFFERED = `[...document.querySelectorAll(".run-one .card-acts button")].map((b) => b.textContent)`;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

test("the acts in Chrome on a seeded store: R on Instances' selected held row asks first, naming the instance, its flow, its state and the database it writes to, esc writing nothing and enter a retry on its inbox; a held row whose code lists no retry offering no resume; E's enter doing nothing without a reason, then ending it with one; on the Instance screen, an act on a row that moved since the dialog showed it refused in the dialog, nothing written, and the row, no longer held, still offering an end, which lands", async () => {
	const chrome = chromeFound();
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(Scope.provide(postgresStore(url), scope));
			await run(seed(store, Date.now()));
			await run(
				store.append([
					{
						entityId: "Order.ship:s4",
						facts: [
							started("Order.ship"),
							{
								type: "flow_held",
								reason: "failures",
								failures: 5,
								error: "e",
								inbox: 0,
								worker: "w",
							},
						],
						after: 0,
					},
				]),
			);
			const at = new URL(url);
			const named = `${at.hostname}:${at.port || "5432"}${at.pathname}`;
			const HELD = "Order.fulfil:o4";
			const view = await viewOf(JOURNAL, url);
			try {
				const seen = await browse(chrome, view.url, async (page) => {
					await page.until(`document.querySelector("svg.map .n") !== null`);
					await page.press("g");
					await page.press("i");
					await page.until(`${ROWS}.length === 7 && ${SHOWN} === "${HELD}"`);
					const offered = await page.evaluate(OFFERED);
					await page.press("R");
					await page.until(`${DIALOG} !== null`);
					const asked = await page.evaluate(ASKED);
					await page.press("Escape");
					await page.until(`${DIALOG} === null`);
					const cancelled = {
						inbox: await run(store.highest(inboxOf(HELD))),
						head: await run(store.highest(HELD)),
					};
					await page.press("R");
					await page.until(`${DIALOG} !== null`);
					await page.press("Enter");
					await page.until(
						`${DIALOG} === null && ${TOAST}?.startsWith("resumed")`,
					);
					const resumed = await page.evaluate(TOAST);
					await page.press("j");
					await page.until(`${SHOWN} === "Order.ship:s4"`);
					const shipOffered = await page.evaluate(OFFERED);
					await page.press("R");
					await page.until(`${TOAST}?.includes("offers no resume")`);
					const none = {
						said: await page.evaluate(TOAST),
						dialog: await page.evaluate(`${DIALOG} !== null`),
					};
					await page.press("E");
					await page.until(`${DIALOG} !== null`);
					const ending = await page.evaluate(ASKED);
					await page.press("Enter");
					await pause(400);
					const unreasoned = {
						dialog: await page.evaluate(`${DIALOG} !== null`),
						head: await run(store.highest("Order.ship:s4")),
					};
					for (const key of "wrong order") await page.press(key);
					await page.press("Enter");
					await page.until(
						`${DIALOG} === null && ${TOAST}?.startsWith("ended")`,
					);
					const ended = await page.evaluate(TOAST);
					await page.until(`${ROWS}.length === 6`);
					await page.press("k");
					await page.until(`${SHOWN} === "${HELD}"`);
					await page.press("Enter");
					await page.until(`${INST} === "${HELD}" && ${FACTS}.length === 2`);
					await page.press("E");
					await page.until(`${DIALOG} !== null`);
					for (const key of "late") await page.press(key);
					await run(
						store.append([
							{
								entityId: HELD,
								facts: [{ type: "flow_resumed", worker: "w" }],
								after: 2,
							},
						]),
					);
					await page.press("Enter");
					await page.until(`${DIALOG}?.querySelector(".act-refused") != null`);
					const moved = await page.evaluate(ASKED);
					await page.press("Escape");
					await page.until(
						`${DIALOG} === null && document.querySelector(".acts-line")?.textContent.includes("resume") === false`,
					);
					await page.press("E");
					await page.until(`${DIALOG} !== null`);
					const unheld = await page.evaluate(ASKED);
					for (const key of "late") await page.press(key);
					await page.press("Enter");
					await page.until(
						`${DIALOG} === null && ${TOAST}?.startsWith("ended")`,
					);
					const last = await page.evaluate(TOAST);
					return {
						offered,
						asked,
						cancelled,
						resumed,
						shipOffered,
						none,
						ending,
						unreasoned,
						ended,
						moved,
						unheld,
						last,
					};
				});
				expect(seen.offered).toEqual([
					"⏎ open",
					"y copy id",
					"R resume…",
					"E end…",
				]);
				expect(seen.asked).toEqual({
					title: `Resume ${HELD}?`,
					flow: "Order.fulfil",
					state: "held · failures",
					database: named,
					refused: null,
				});
				expect(seen.cancelled).toEqual({ inbox: 0, head: 2 });
				expect(seen.resumed).toBe(`resumed ${HELD}: retry at inbox seq 1`);
				const retry = await run(store.load(inboxOf(HELD)));
				expect(retry.map((f) => f.payload)).toEqual([
					expect.objectContaining({
						type: "message_received",
						name: "retry",
						payload: {},
					}),
				]);
				expect(seen.shipOffered).toEqual(["⏎ open", "y copy id", "E end…"]);
				expect(seen.none).toEqual({
					said: "Order.ship:s4 offers no resume: Order.ship's code lists no retry",
					dialog: false,
				});
				expect(seen.ending).toMatchObject({
					title: "End Order.ship:s4?",
					flow: "Order.ship",
					database: named,
				});
				expect(seen.unreasoned).toEqual({ dialog: true, head: 2 });
				expect(seen.ended).toBe("ended Order.ship:s4 at seq 3: wrong order");
				const [end] = await run(store.load("Order.ship:s4", { after: 2 }));
				expect(end?.payload).toEqual(
					expect.objectContaining({
						type: "flow_failed",
						error: "ended: wrong order",
					}),
				);
				expect(seen.moved).toMatchObject({
					title: `End ${HELD}?`,
					refused: expect.stringMatching(
						new RegExp(
							`^refused: ${HELD} moved since the page read it held at seq 2: it is \\w+ at seq 3; nothing written, read it again$`,
						),
					),
				});
				expect(seen.unheld).toMatchObject({
					title: `End ${HELD}?`,
					state: "open",
					refused: null,
				});
				expect(seen.last).toBe(`ended ${HELD} at seq 4: late`);
			} finally {
				await view.close();
			}
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 120_000);

test("messages and deliveries on a seeded store: a party's inbox newest first and walked by next each message once, an outside party's delivery as outboxOf answers it, the parties an instance's steps wrote to read from their step_completed, its inbox and its own delivery; every party's newest messages with no party named, by latestOfKind, each with its party and whether it is a signal, walked by next each once, and the door's refusals 400; and in Chrome, Latest's facts in words with no brace, m showing every party's messages, the signal marked, and / a person's, r, j and enter on Related open Instances at the outside party held at its message, and the delivery's Instance says so with its inbox, i and j walking it in Fact", async () => {
	const chrome = chromeFound();
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(Scope.provide(postgresStore(url), scope));
			await run(messages(store));
			const view = await viewOf(JOURNAL, url);
			try {
				const api = "/api/diagrams";
				const person = (await read(
					view,
					`${api}/inbox?party=${encodeURIComponent(PERSON)}`,
				)) as { read: Record<string, unknown> };
				const stored = plain(await run(store.load(`${PERSON}/inbox`)));
				expect(person.read).toEqual({
					party: PERSON,
					head: 2,
					messages: [...(stored as object[])]
						.reverse()
						.map((m) => ({ ...m, party: PERSON, signal: false })),
					next: null,
					delivery: null,
				});
				const newest = plain(
					await run(
						latestOfKind(store, { kind: "message_received", limit: 50 }),
					),
				) as { entityId: string; seq: number }[];
				const every: {
					entityId: string;
					seq: number;
					party: string | null;
					signal: boolean;
				}[] = [];
				let after = "";
				for (let pages = 0; pages < 4; pages += 1) {
					const page = (await read(view, `${api}/inbox?limit=2${after}`)) as {
						read: { rows: typeof every; next: string | null };
					};
					expect(page.read.rows.length).toBeLessThanOrEqual(2);
					every.push(...page.read.rows);
					if (page.read.next === null) break;
					after = `&before=${encodeURIComponent(page.read.next)}`;
				}
				expect(every.map((m) => [m.entityId, m.seq])).toEqual(
					newest.map((m) => [m.entityId, m.seq]),
				);
				expect(
					every.map((m) => [m.party, m.signal, m.entityId]).sort(),
				).toEqual(
					[
						[OUT, false, `${OUT}/inbox`],
						[OUT, false, `${OUT}/inbox`],
						[`flow:${REPLY}`, true, `${REPLY}/inbox`],
						[PERSON, false, `${PERSON}/inbox`],
						[PERSON, false, `${PERSON}/inbox`],
					].sort(),
				);
				for (const [query, line] of [
					["party=", /^party takes a party's id, or is left out/],
					["limit=0", /^limit takes a whole number from 1 to 50\n$/],
					["limit=51", /^limit takes a whole number from 1 to 50\n$/],
					["offset=2", /^inbox takes party, before, limit\n$/],
					["before=2", /^before takes the next the page before answered/],
				] as const) {
					const answered = await ask(view, `${api}/inbox?${query}`);
					expect([query, answered.status, answered.body]).toEqual([
						query,
						400,
						expect.stringMatching(line),
					]);
				}
				expect(
					(person.read.messages as { payload: { from: string } }[]).map(
						(m) => m.payload.from,
					),
				).toEqual([`flow:${REPLY}`, `flow:${REPLY}`]);
				const outbox = await run(outboxOf(store, OUT));
				expect([outbox.instance?.id, outbox.next]).toEqual([
					OUT,
					{ seq: 1, state: "held" },
				]);
				const walked: number[] = [];
				let before = "";
				for (let pages = 0; pages < 3; pages += 1) {
					const page = (await read(
						view,
						`${api}/inbox?party=${encodeURIComponent(OUT)}&limit=1${before}`,
					)) as {
						read: {
							messages: { seq: number }[];
							next: number | null;
							delivery: unknown;
						};
					};
					walked.push(...page.read.messages.map((m) => m.seq));
					expect(page.read.delivery).toEqual({
						instance: OUT,
						next: {
							seq: 1,
							state: "held",
							message: plain(
								(await run(store.load(`${OUT}/inbox`, { upTo: 1 })))[0],
							),
						},
					});
					if (page.read.next === null) break;
					before = `&before=${page.read.next}`;
				}
				expect(walked).toEqual([2, 1]);
				const reply = (await read(
					view,
					`${api}/instance?id=${encodeURIComponent(REPLY)}`,
				)) as {
					read: {
						wrote: { party: string; delivery: { next: unknown } | null }[];
						inbox: unknown[];
						delivery: unknown;
					};
				};
				expect(
					reply.read.wrote.map((w) => [w.party, w.delivery?.next ?? null]),
				).toEqual([
					[PERSON, null],
					[OUT, expect.objectContaining({ seq: 1, state: "held" })],
				]);
				expect([reply.read.inbox, reply.read.delivery]).toEqual([
					[
						expect.objectContaining({
							kind: "message_received",
							payload: expect.objectContaining({ name: "more" }),
						}),
					],
					null,
				]);
				const held = (await read(
					view,
					`${api}/instance?id=${encodeURIComponent(OUT)}`,
				)) as {
					read: {
						row: { state: string; stepAt: string };
						inbox: { seq: number }[];
						delivery: { next: { seq: number; state: string } };
					};
				};
				expect([
					held.read.row.state,
					held.read.row.stepAt,
					held.read.inbox.map((m) => m.seq),
					held.read.delivery.next.seq,
					held.read.delivery.next.state,
				]).toEqual(["held", "deliver-1", [2, 1], 1, "held"]);
				const refused = await ask(view, `${api}/inbox?party=u-1`);
				expect([refused.status, refused.body]).toEqual([
					400,
					expect.stringMatching(/^party takes a party with an inbox: /),
				]);

				const LINES = `[...document.querySelectorAll(".run-latest .run-line")].map((l) => l.textContent)`;
				const seen = await browse(chrome, view.url, async (page) => {
					await page.until(`document.querySelector("svg.map .n") !== null`);
					await page.press("g");
					await page.press("i");
					await page.until(`${ROWS}.length === 2 && ${PICKED} !== null`);
					const LATEST = `[...document.querySelectorAll(".run-latest .ev")].map((e) => [e.textContent, e.querySelector(".evs")?.textContent ?? null, e.querySelector(".evd")?.textContent ?? null])`;
					await page.until(`${LATEST}.length > 0`);
					const latest = (await page.evaluate(LATEST)) as [
						string,
						string | null,
						string | null,
					][];
					await page.press("m");
					await page.until(`${LINES}.length === 5`);
					const everyParty = (await page.evaluate(LINES)) as string[];
					const signals = await page.evaluate(
						`[...document.querySelectorAll(".run-latest .run-line.signal .label")].map((l) => [l.textContent, getComputedStyle(l).textTransform])`,
					);
					await page.press("/");
					await page.until(`document.activeElement?.tagName === "INPUT"`);
					for (const key of PERSON) await page.press(key);
					await page.press("Enter");
					await page.until(`${LINES}.length === 3`);
					const named = (await page.evaluate(LINES)) as string[];
					await page.until(`${IDS}.includes("${REPLY}")`);
					while ((await page.evaluate(SHOWN)) !== REPLY) await page.press("j");
					await page.press("Enter");
					await page.until(
						`document.querySelectorAll(".inst-related button.party").length === 3`,
					);
					const related = (await page.evaluate(
						`[...document.querySelectorAll(".inst-related .run-line")].map((l) => l.textContent)`,
					)) as string[];
					await page.press("r");
					await page.press("j");
					await page.until(
						`document.querySelector(".inst-related .run-line.sel button.party")?.textContent === "${OUT}"`,
					);
					await page.press("Enter");
					await page.until(
						`${LINES}[0]?.startsWith("${OUT}") && ${LINES}.length === 3`,
					);
					const outside = (await page.evaluate(LINES)) as string[];
					while ((await page.evaluate(SHOWN)) !== OUT) await page.press("k");
					await page.press("Enter");
					await page.until(
						`document.querySelector(".inst-delivery") !== null && document.querySelectorAll(".inst-inbox button.row").length === 2`,
					);
					const FACT = `document.querySelector(".inst-fact .meta")?.textContent`;
					const chosen: string[] = [];
					for (const key of ["i", "j", "i"]) {
						const was = await page.evaluate(FACT);
						await page.press(key);
						await page.until(`${FACT} !== ${JSON.stringify(was)}`);
						chosen.push((await page.evaluate(FACT)) as string);
					}
					return {
						latest,
						everyParty,
						signals,
						chosen,
						named,
						related,
						outside,
						delivery: await page.evaluate(
							`document.querySelector(".inst-delivery").textContent`,
						),
						arrivals: await page.evaluate(
							`document.querySelectorAll(".tl-sig").length`,
						),
					};
				});
				expect(seen.latest.filter(([line]) => /[{}]/.test(line))).toEqual([]);
				expect(seen.latest).toContainEqual([
					expect.stringMatching(/^\d\d:\d\d:\d\d▲held/),
					"deliver-1",
					"deliver-1 · step · 550 no mailbox",
				]);
				expect(
					seen.latest.some(([line]) => /^\d\d:\d\d:\d\d·[a-z_]+/.test(line)),
				).toBe(true);
				const to = (party: string) =>
					seen.everyParty.filter((line) => line.includes(` → ${party} · `));
				expect([
					to(PERSON).length,
					to(OUT).length,
					to(`flow:${REPLY}`),
				]).toEqual([
					2,
					2,
					[
						expect.stringMatching(
							new RegExp(
								`^\\d\\d:\\d\\d:\\d\\d user:admin-1 → flow:${REPLY} · signal more #1$`,
							),
						),
					],
				]);
				expect(seen.signals).toEqual([["signal ", "uppercase"]]);
				expect(seen.named).toEqual([
					`${PERSON} · its inbox to #2`,
					expect.stringMatching(
						new RegExp(
							`^\\d\\d:\\d\\d:\\d\\d flow:${REPLY} → ${PERSON} · message #2$`,
						),
					),
					expect.stringMatching(/ message #1$/),
				]);
				expect(seen.related).toEqual([
					"no parent",
					`wrote to ${PERSON}`,
					`wrote to ${OUT} · delivery held at #1`,
					`▲${OUT}held · step`,
				]);
				expect(seen.outside).toEqual([
					`${OUT} · its inbox to #2 · delivery held at #1`,
					expect.stringMatching(/ message #2$/),
					expect.stringMatching(/ message #1 held$/),
				]);
				expect(seen.chosen).toEqual([
					"inbox · seq 2",
					"inbox · seq 1",
					expect.stringMatching(/^journal · seq \d+$/),
				]);
				expect(seen.delivery).toBe('delivery held at #1 · {"text":"invoice"}');
				expect(seen.arrivals).toBeGreaterThan(0);
			} finally {
				await view.close();
			}
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 90_000);

const KIN = `[...document.querySelectorAll(".inst-facts button.row")].map((b) => b.children[1].textContent + " " + b.children[0].textContent)`;
const FACTS_HEAD = `(document.querySelector(".inst-facts .pane-head .meta")?.textContent ?? "")`;
const ACTS = `[...document.querySelectorAll(".inst-acts button.row")].map((b) => [...b.children].map((c) => c.textContent).join(" | "))`;
const FACT_HEAD = `document.querySelector(".inst-fact .pane-head .meta")?.textContent`;
const READS_ASKED = `Object.fromEntries(["instance", "children", "familyFacts", "actsOn"].map((read) => [read, performance.getEntriesByType("resource").filter((e) => new URL(e.name).pathname === "/api/diagrams/" + read).length]))`;

test("an instance's facts with its children's and its acts on a seeded store: the familyFacts door the engine's familyFacts walked by next, a family past the engine's most answered tooLarge with no fact, the actsOn door the engine's actsOn walked by next, each refusing a query 400; and in Chrome, Facts with children, a child's fact by its key, enter on it opening it, c the instance's own facts alone and no familyFacts read while hidden, the family too large said in words over its own facts, Acts' rows by who each records and nobody recorded, a and j an act whole in Fact, and a journal tick asking instance, children, familyFacts and actsOn as measured", async () => {
	const chrome = chromeFound();
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(Scope.provide(postgresStore(url), scope));
			await run(store.setup);
			const parent = "Order.fulfil:fam";
			const child = (n: number) => `${parent}-c${n}`;
			const big = "Order.fulfil:big";
			const step = (name: string): NewFact => ({
				type: "step_started",
				step: name,
				worker: "w",
			});
			const hold = (failures: number): NewFact => ({
				type: "flow_held",
				reason: "step",
				step: "create",
				failures,
				error: "e",
				inbox: failures,
				worker: "w",
			});
			const write = async (entityId: string, facts: NewFact[]) => {
				const after = await run(store.highest(entityId));
				await run(store.append([{ entityId, facts, after }]));
			};
			await write(parent, [started("Order.fulfil"), step("create")]);
			await write(child(1), [
				started("Order.fulfil", { parent }),
				step("create"),
			]);
			await write(parent, [hold(1)]);
			await write(child(2), [
				started("Order.fulfil", { parent }),
				{ type: "flow_closed", to: `${child(2)}#2`, worker: "w" },
			]);
			await write(`${child(2)}#2`, [
				started("Order.fulfil", { parent }),
				step("create"),
			]);
			await write(parent, [
				{ type: "flow_resumed", signal: 1, by: "user:admin-1", worker: "w" },
				step("create"),
				hold(2),
				{ type: "flow_resumed", signal: 2, worker: "w" },
				step("create"),
			]);
			await write(child(1), [step("ship")]);
			await write(big, [started("Order.fulfil"), step("create")]);
			await run(
				store.append(
					Array.from({ length: FAMILY_MOST }, (_, i) => ({
						entityId: `${big}-c${i}`,
						facts: [started("Order.fulfil", { parent: big })],
						after: 0,
					})),
				),
			);
			const view = await viewOf(JOURNAL, url);
			try {
				const walk = async (door: string, id: string) => {
					const met: unknown[] = [];
					let before: string | null = null;
					do {
						const got = (await read(
							view,
							`/api/diagrams/${door}?id=${encodeURIComponent(id)}&limit=3${before === null ? "" : `&before=${encodeURIComponent(before)}`}`,
						)) as { read: { rows: unknown[]; next: string | null } };
						met.push(...got.read.rows);
						before = got.read.next;
					} while (before !== null);
					return met;
				};
				const family = await run(familyFacts(store, { id: parent, limit: 50 }));
				expect(family.length).toBe(15);
				expect(await walk("familyFacts", parent)).toEqual(plain(family));
				expect(await walk("actsOn", parent)).toEqual(
					plain(await run(actsOn(store, { id: parent, limit: 50 }))),
				);
				expect(
					await read(
						view,
						`/api/diagrams/familyFacts?id=${encodeURIComponent(big)}`,
					),
				).toEqual({ state: "read", read: { tooLarge: FAMILY_MOST } });
				for (const [query, line] of [
					["familyFacts?id=", "familyFacts takes an instance's id"],
					["actsOn?id=a&limit=0", "limit takes a whole number from 1 to 50"],
					["actsOn?id=a&state=held", "actsOn takes id, before, limit"],
					[
						"familyFacts?id=a&before=7",
						"before takes the next the page before answered, whole",
					],
				]) {
					expect([query, await ask(view, `/api/diagrams/${query}`)]).toEqual([
						query,
						{ status: 400, body: `${line}\n` },
					]);
				}
				const seen = await browse(chrome, view.url, async (page) => {
					await page.until(`document.querySelector("svg.map .n") !== null`);
					await page.evaluate("performance.setResourceTimingBufferSize(10000)");
					const open = async (id: string) => {
						await page.evaluate(
							`history.pushState(null, "", "/diagrams/instances/${encodeURIComponent(id)}"); dispatchEvent(new PopStateEvent("popstate"))`,
						);
						await page.until(`${INST} === ${JSON.stringify(id)}`);
					};
					await open(parent);
					await page.until(
						`${FACTS_HEAD}.startsWith("15 facts · with children") && document.querySelectorAll(".inst-acts button.row").length === 2`,
					);
					const withKin = {
						head: await page.evaluate(FACTS_HEAD),
						rows: (await page.evaluate(KIN)) as string[],
						acts: await page.evaluate(ACTS),
					};
					const settled = async () => {
						await page.evaluate("window.settledFrom = Date.now()");
						await page.until("Date.now() - window.settledFrom > 2500");
						return (await page.evaluate(READS_ASKED)) as Record<string, number>;
					};
					const tick = async (facts: NewFact[]) => {
						const before = await settled();
						const head = await run(store.highest(parent));
						await write(parent, facts);
						await page.until(
							`${FACTS_HEAD}.includes("${head + 1}") || ${KIN}.includes("journal ${head + 1}")`,
						);
						const after = await settled();
						return Object.fromEntries(
							Object.entries(after).map(([k, n]) => [k, n - (before[k] ?? 0)]),
						);
					};
					const shown = await tick([step("pack")]);
					await page.press("a");
					await page.until(
						`document.querySelector(".inst-acts.focused") !== null`,
					);
					const firstAct = await page.evaluate(FACT_HEAD);
					await page.press("j");
					await page.until(`${FACT_HEAD} !== ${JSON.stringify(firstAct)}`);
					const acted = {
						first: firstAct,
						second: await page.evaluate(FACT_HEAD),
						kind: await page.evaluate(
							`document.querySelector(".inst-fact .fact-kind")?.textContent`,
						),
					};
					await page.press("a");
					const onKin = `document.querySelector('.inst-facts button.row[aria-current="true"]')?.classList.contains("kin") === true`;
					for (let up = 0; up < 15 && !(await page.evaluate(onKin)); up += 1)
						await page.press("k");
					const kinChosen = await page.evaluate(FACT_HEAD);
					await page.press("Enter");
					await page.until(
						`${INST}?.startsWith(${JSON.stringify(`${parent}-c`)})`,
					);
					const opened = await page.evaluate(INST);
					await open(parent);
					await page.until(`${FACTS_HEAD}.includes("with children")`);
					await page.press("c");
					await page.until(`${FACTS_HEAD}.includes("· this instance")`);
					const own = {
						head: await page.evaluate(FACTS_HEAD),
						rows: (await page.evaluate(KIN)) as string[],
					};
					const hidden = await tick([step("label")]);
					await page.press("c");
					await open(big);
					await page.until(
						`${FACTS_HEAD}.includes("alone") && document.querySelector(".inst-too-large") !== null`,
					);
					return {
						withKin,
						shown,
						acted,
						kinChosen,
						opened,
						own,
						hidden,
						big: await page.evaluate(
							`${FACTS_HEAD} + " | " + document.querySelector(".inst-too-large")?.textContent`,
						),
					};
				});
				const where = (row: string) => row.split(" ")[0];
				expect(seen.withKin.head).toBe("15 facts · with children · c children");
				expect(new Set(seen.withKin.rows.map(where))).toEqual(
					new Set(["journal", "fam-c1", "fam-c2", "fam-c2#2"]),
				);
				expect(seen.withKin.rows).toEqual(
					[...family]
						.reverse()
						.map(
							(f) =>
								`${f.entityId === parent ? "journal" : f.entityId.slice("Order.fulfil:".length)} ${f.seq}`,
						),
				);
				expect(seen.withKin.acts).toEqual([
					expect.stringMatching(
						/^\d+ \| resumed \| \d\d:\d\d:\d\d \| nobody recorded$/,
					),
					expect.stringMatching(
						/^\d+ \| resumed \| \d\d:\d\d:\d\d \| by user:admin-1$/,
					),
				]);
				expect(seen.acted).toMatchObject({
					first: expect.stringMatching(/^act · seq \d+$/),
					second: expect.stringMatching(/^act · seq \d+$/),
					kind: "resumed",
				});
				expect(seen.kinChosen).toMatch(/^fam-c\d(#2)? · seq \d+$/);
				expect(seen.opened).toMatch(/^Order\.fulfil:fam-c\d(#2)?$/);
				expect(seen.own.head).toMatch(
					/^\d+ facts · seq 1–\d+ of \d+ · this instance · c children$/,
				);
				expect(new Set(seen.own.rows.map(where))).toEqual(new Set(["journal"]));
				expect(seen.big).toBe(
					`2 facts · seq 1–2 of 2 · this instance alone · c children | With its children's segments it is more than 1,000 journals: each child's facts are on its own screen, r Related.`,
				);
				expect({ shown: seen.shown, hidden: seen.hidden }).toEqual({
					shown: { instance: 3, children: 1, familyFacts: 1, actsOn: 1 },
					hidden: { instance: 1, children: 1, familyFacts: 0, actsOn: 1 },
				});
			} finally {
				await view.close();
			}
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 120_000);

test("Users in Chrome on a seeded store, read through the project's own auth.users as --by's person: g u lists the page it answers newest joined first, the top bar says whom it was read as, the chosen user's pane their role, join and inbox, j past the page's last asking the page after by its cursor, m their messages on Instances; a cursor refused 400 and nothing run, and the project's refusal said in its words; then g a lists the agents agent.list answers through the same door, never a persona, the chosen agent's pane with no flow at its id, and one whose instance started at a version the code no longer states drawn there and on Instances at its own; and flowsAt refuses 51 parties", async () => {
	const chrome = chromeFound();
	const dir = mkdtempSync(join(tmpdir(), "psytogen-users-"));
	const root = join(dir, "diagrams");
	cpSync(join(JOURNAL, ".."), root, {
		recursive: true,
		filter: (from) => !from.includes(".psytogen"),
	});
	mkdirSync(join(root, "backend/src/modules/Order/commands"));
	writeFileSync(
		join(root, "backend/src/modules/Order/commands/index.ts"),
		'export const COMMANDS = [{ name: "auth.users", run: () => 0 }, { name: "agent.list", run: () => 0 }];\n',
	);
	const asked: (readonly string[])[] = [];
	let refusing = false;
	const runner: ProjectRunner = async (argv) => {
		asked.push(argv);
		if (refusing)
			return {
				code: 1,
				out: "",
				err: "users: listing the users is for an admin; ask an admin\n",
			};
		if (argv[0] === "agent.list")
			return {
				code: 0,
				err: "",
				out: JSON.stringify({
					items: [
						{
							id: "support",
							standing: "usable",
							model: "fast",
							role: "support",
							tools: ["lookup"],
							delegates: [],
							callers: ["role:support"],
							by: "admin-1",
							seq: 2,
							persona: "a persona never shown",
						},
						{
							id: "triage",
							standing: "usable",
							model: "fast",
							role: "support",
							tools: [],
							delegates: [],
							callers: ["role:support"],
							by: "admin-1",
							seq: 2,
						},
					],
				}),
			};
		const page = JSON.parse(argv.at(-1) ?? "{}") as { before?: string };
		return {
			code: 0,
			err: "",
			out: JSON.stringify(
				page.before === undefined
					? {
							items: [
								{
									id: "u-1",
									role: "support",
									joined: "2026-12-02T09:00:00.000Z",
									email: "u-1@example.com",
								},
								{ id: "u-0", role: null, joined: "2026-12-01T09:00:00.000Z" },
							],
							next: "u-0",
						}
					: {
							items: [
								{
									id: "admin-1",
									role: "admin",
									joined: "2026-11-30T09:00:00.000Z",
								},
							],
						},
			),
		};
	};
	try {
		await withTestDatabase(async (url) => {
			const scope = await run(Scope.make());
			try {
				const store = await run(Scope.provide(postgresStore(url), scope));
				await run(messages(store));
				await run(
					store.append([
						{
							entityId: "agent:triage",
							facts: [started("Order.fulfil", { version: "0" })],
							after: 0,
						},
					]),
				);
				const view = await startView({
					root: join(root, "backend"),
					options: {},
					page: OBSERVATORY_PAGE,
					home: join(dir, "no-home"),
					psytogen: OBSERVATORY_THEMES,
					properties: THEME_PROPERTIES,
					port: 0,
					token: TOKEN,
					watch: () => ({ close: () => undefined }),
					database: url,
					by: "user:admin-1",
					runner,
				});
				try {
					const api = "/api/diagrams";
					expect(await read(view, `${api}/users`)).toEqual({
						state: "read",
						read: {
							rows: [
								{
									id: "u-1",
									role: "support",
									joined: "2026-12-02T09:00:00.000Z",
								},
								{ id: "u-0", role: null, joined: "2026-12-01T09:00:00.000Z" },
							],
							next: "u-0",
							as: "user:admin-1",
						},
					});
					expect(asked.at(-1)?.slice(0, 3)).toEqual([
						"auth.users",
						"--as",
						"admin-1",
					]);
					const before = asked.length;
					const refused = await ask(
						view,
						`${api}/users?before=${"x".repeat(2677)}`,
					);
					expect(refused.status).toBe(400);
					expect(asked).toHaveLength(before);
					const ROWS_U = `[...document.querySelectorAll(".users-screen .party-list button.row")].map((b) => b.textContent)`;
					const seen = await browse(chrome, view.url, async (page) => {
						await page.until(`document.querySelector("svg.map .n") !== null`);
						await page.press("g");
						await page.press("u");
						await page.until(`${ROWS_U}.length === 2`);
						const first = await page.evaluate(ROWS_U);
						await page.until(
							`document.querySelector(".run-one .kv-grid")?.textContent.includes("2 messages")`,
						);
						const pane = await page.evaluate(
							`document.querySelector(".run-one").textContent`,
						);
						const readAs = await page.evaluate(
							`[...document.querySelectorAll("header.top .ro")].map((r) => r.textContent).find((t) => t.startsWith("Read as"))`,
						);
						await page.press("j");
						await page.until(
							`document.querySelector('.users-screen .party-list button.row[aria-current="true"]')?.textContent.startsWith("u-0")`,
						);
						await page.press("j");
						await page.until(`${ROWS_U}.length === 1`);
						const second = await page.evaluate(ROWS_U);
						await page.press("k");
						await page.until(
							`${ROWS_U}.length === 2 && document.querySelector('.users-screen .party-list button.row[aria-current="true"]')?.textContent.startsWith("u-0")`,
						);
						await page.press("k");
						await page.until(
							`document.querySelector('.users-screen .party-list button.row[aria-current="true"]')?.textContent.startsWith("u-1")`,
						);
						await page.press("m");
						await page.until(
							`document.querySelectorAll(".run-latest .run-line").length > 0`,
						);
						const party = await page.evaluate(
							`document.querySelector(".run-latest .pane-head")?.textContent ?? ""`,
						);
						await page.press("g");
						await page.press("a");
						await page.until(
							`document.querySelector(".agents-screen .run-one")?.textContent.includes("agent:support") && document.querySelector(".agent-offered .note-line") !== null`,
						);
						const ROWS_A = `[...document.querySelectorAll(".agents-screen .party-list button.row")].map((b) => b.textContent)`;
						await page.until(
							`${ROWS_A}.some((row) => row.includes("Order.fulfil"))`,
						);
						const agents = await page.evaluate(ROWS_A);
						const agent = await page.evaluate(
							`document.querySelector(".agents-screen").textContent`,
						);
						await page.press("j");
						await page.until(
							`document.querySelector(".agents-screen .run-one .card-sub")?.textContent.includes("Order.fulfil")`,
						);
						const older = [
							await page.evaluate(
								`document.querySelector(".agents-screen .run-one .card-sub").textContent`,
							),
						];
						await page.press("g");
						await page.press("i");
						await page.until(`${IDS}.includes("agent:triage")`);
						await page.evaluate(
							`${ROWS}.find((b) => b.children[1].firstChild.textContent === "agent:triage").click()`,
						);
						await page.until(`${SHOWN} === "agent:triage"`);
						older.push(
							await page.evaluate(
								`document.querySelector(".run-one .card-sub").textContent`,
							),
						);
						return { first, pane, readAs, second, party, agents, agent, older };
					});
					expect(seen.first).toEqual([
						"u-1support2026-12-02",
						"u-0none2026-12-01",
					]);
					expect(seen.pane).toContain("user:u-1");
					expect(seen.pane).toContain("2 messages to user:u-1");
					expect(seen.pane).not.toContain("example.com");
					expect(seen.readAs).toBe("Read asuser:admin-1");
					expect(seen.second).toEqual(["admin-1admin2026-11-30"]);
					expect(
						asked.some(
							(argv) =>
								argv.at(-1) === JSON.stringify({ before: "u-0", limit: 50 }),
						),
					).toBe(true);
					expect(seen.party).toContain("newest first");
					expect(seen.agents).toEqual([
						"support––supportusable––",
						"○triageOrder.fulfil–supportusableopen0",
					]);
					expect(seen.older).toEqual([
						expect.stringContaining("Order.fulfil v0"),
						expect.stringContaining("Order.fulfil v0"),
					]);
					expect(seen.agent).toContain("model fast");
					expect(seen.agent).toContain("none at agent:support");
					expect(seen.agent).not.toContain("never shown");
					expect(
						(
							await ask(
								view,
								`${api}/flowsAt?parties=${encodeURIComponent(JSON.stringify(Array.from({ length: 51 }, (_, i) => `agent:a-${i}`)))}`,
							)
						).status,
					).toBe(400);
					refusing = true;
					expect(await read(view, `${api}/users`)).toEqual({
						state: "failed",
						line: "auth.users as user:admin-1, exit 1: users: listing the users is for an admin; ask an admin",
					});
				} finally {
					await view.close();
				}
			} finally {
				await run(Scope.close(scope, Exit.void));
			}
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 120_000);

const Told = Schema.Struct({ text: personal(Schema.String) });
const talking = flow(
	"Order.fulfil",
	(input, { waitFor }) =>
		Effect.gen(function* () {
			const { text } = yield* waitFor("say");
			yield* step(
				"reply",
				Effect.succeed({ result: { said: `on ${text}` }, whose: "user:ada" }),
			);
			if (input.breaks)
				yield* step("break", Effect.fail(new Error("no label")), {
					attempts: 1,
					final: true,
				});
		}),
	{
		version: "1",
		input: Schema.Struct({ breaks: Schema.Boolean }),
		waits: { say: { answer: "anyone", payload: Told } },
	},
);

test("an erased instance's reads say what was taken, of whom and by whom, and its page draws it: each fact, its row in the list, and a failed one whose unread message alone was erased; a message typed empty is not said erased, and C refuses in the eval's words", async () => {
	const chrome = chromeFound();
	await withTestDatabase(async (url) => {
		const scope = await run(Scope.make());
		try {
			const store = await run(
				Scope.provide(postgresStore(url, { flows: [talking] }), scope),
			);
			await run(store.setup);
			const gone = "Order.fulfil:gone";
			const unread = "Order.fulfil:unread";
			const tell = (id: string, text: string) =>
				run(
					store.append([
						{
							entityId: inboxOf(id),
							facts: [
								{
									type: "message_received",
									name: "say",
									payload: { text },
									from: "user:ada",
								},
							],
						},
					]),
				);
			const ended = async (id: string, by: PartyId, text: string) => {
				await tell(id, text);
				await run(
					Effect.exit(
						runFlow(talking, {
							store,
							id,
							worker: "w",
							input: { breaks: id === unread },
							by,
						}),
					),
				);
			};
			const erase = (id: string) =>
				run(eraseStream(store, id, { person: "ada", by: "user:admin" }));
			await ended(gone, "user:ada", "a secret");
			await erase(gone);
			await erase(inboxOf(gone));
			await ended(unread, "user:bob", "");
			await tell(unread, "not read yet");
			const view = await viewOf(JOURNAL, url);
			try {
				type Said = {
					seq: number;
					kind: string;
					erased?: { words: string };
				};
				const said = (rows: readonly Said[]) =>
					rows
						.filter((row) => row.erased !== undefined)
						.map(({ kind, erased }) => [kind, erased?.words]);
				const WORDS = expect.stringMatching(
					/^erased \S+Z, the text of ada, by user:admin$/,
				);
				const at = async (id: string, more = "") =>
					(
						(await read(
							view,
							`/api/diagrams/instance?id=${encodeURIComponent(id)}${more}`,
						)) as {
							read: { facts: Said[]; inbox: Said[]; erased: unknown };
						}
					).read;
				expect((await at(unread)).erased).toBeNull();
				await erase(inboxOf(unread));
				const whole = await at(gone);
				expect(said(whole.facts)).toEqual([
					["wait_ended", WORDS],
					["step_completed", WORDS],
				]);
				expect(said(whole.inbox)).toEqual([["message_received", WORDS]]);
				expect(whole.erased).toEqual({
					at: expect.stringMatching(/Z$/),
					person: "ada",
					by: "user:admin",
					words: WORDS,
				});
				const wait = whole.facts.find(({ kind }) => kind === "wait_ended");
				expect(
					said((await at(gone, `&before=${(wait?.seq ?? 0) + 1}`)).facts),
				).toEqual([["wait_ended", WORDS]]);
				const failed = await at(unread);
				expect(said(failed.facts)).toEqual([]);
				expect(failed.erased).toMatchObject({ words: WORDS });
				for (const door of [
					"latestFacts",
					"inbox",
					`familyFacts?id=${encodeURIComponent(gone)}`,
				]) {
					const { rows } = (
						(await read(view, `/api/diagrams/${door}`)) as {
							read: { rows: Said[] };
						}
					).read;
					const words = said(rows);
					expect([door, words.length > 0]).toEqual([door, true]);
					expect(words).toEqual(words.map(([kind]) => [kind, WORDS]));
				}
				const refusal =
					/holds wait_ended at \d+ of Order\.fulfil:gone, erased \S+Z, the text of ada, by user:admin: no eval runs on what is left/;
				expect(
					await read(
						view,
						`/api/diagrams/history?id=${encodeURIComponent(gone)}`,
					),
				).toMatchObject({
					state: "failed",
					line: expect.stringMatching(refusal),
				});

				const seen = await browse(chrome, view.url, async (page) => {
					await page.until(`document.querySelector("svg.map .n") !== null`);
					const open = async (path: string) => {
						await page.evaluate(
							`history.pushState(null, "", "/diagrams/${path}"); dispatchEvent(new PopStateEvent("popstate"))`,
						);
					};
					const erased = async (id: string) => {
						await open(`instances/${encodeURIComponent(id)}`);
						await page.until(
							`${INST} === ${JSON.stringify(id)} && document.querySelector(".inst-erased") !== null`,
						);
						return page.evaluate(
							`[document.querySelector(".inst-erased").textContent, ...[...document.querySelectorAll(".inst-facts button.row")].filter((b) => b.lastChild.textContent.includes("erased")).map((b) => b.children[4].textContent)]`,
						);
					};
					const shown = {
						unread: await erased(unread),
						gone: await erased(gone),
					};
					await page.press("C");
					await page.until(
						`document.querySelector(".canopy.act")?.textContent.includes("no eval runs") === true`,
					);
					const dialog = await page.evaluate(
						`document.querySelector(".canopy.act").textContent`,
					);
					await page.press("Escape");
					await open("instances");
					await page.until(`${ROWS}.length >= 0 && ${PLACE} !== ""`);
					await page.press("7");
					await page.until(
						`document.querySelector(".run-one .card-erased") !== null`,
					);
					const cards: unknown[] = [];
					for (const key of ["j", "k"]) {
						await page.press(key);
						await page.until(
							`document.querySelector(".run-one .card-erased") !== null && ${SHOWN}.trim() === ${PICKED}.children[1].firstChild.textContent`,
						);
						cards.push(
							await page.evaluate(
								`document.querySelector(".run-one .card-erased").textContent`,
							),
						);
					}
					return { shown, dialog, cards };
				});
				expect(seen.shown).toEqual({
					unread: [WORDS],
					gone: [WORDS, "wait over", "step completed"],
				});
				expect(seen.dialog).toMatch(refusal);
				expect(seen.cards).toEqual([WORDS, WORDS]);
			} finally {
				await view.close();
			}
		} finally {
			await run(Scope.close(scope, Exit.void));
		}
	});
}, 120_000);
