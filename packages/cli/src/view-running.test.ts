import {
	FLOW_ENDS,
	FLOWS_A_PAGE,
	type FlowCounts,
	HOLD_REASONS,
	INSTANCE_STATES,
	OPEN_STATES,
} from "@psytogen/flow";
import {
	ENDED_STATES,
	HOLD_REASONS as PAGE_HOLD_REASONS,
	RUNNING_STATES,
} from "@psytogen/observatory/model";
import { expect, test } from "vitest";
import { redact } from "./text.js";
import {
	DUE_LIMIT,
	door as doorOf,
	dueCountsShown,
	flowCountsShown,
	PAGE_MOST,
	type RunningRead,
	readOnly,
	stateBehind,
	WROTE_MOST,
	wroteTo,
} from "./view-running.js";

const door = (read: RunningRead, query: string) =>
	doorOf(read, new URLSearchParams(query));

const DUE = "2026-12-14T10:00:00.000Z";
const END = { seq: 7, kind: "flow_failed", payload: {}, recordedAt: DUE };
const ENDED = { state: "ended", how: "failed", end: END, failures: 0 };
const cursor = (value: unknown) =>
	`before=${encodeURIComponent(JSON.stringify(value))}`;

test("the door refuses, before any read, a key a read does not take or takes once, a page size that is no whole number from 1 to 50, a state that is not open or not ended where the read lists those, an empty flow or after and a before that is not the read's cursor whole", () => {
	const refusals: [RunningRead, string, string][] = [
		["flowCounts", "limit=5", "flowCounts takes after"],
		["flowCounts", "after=", "after takes the last flow of the page before"],
		["flowCounts", "after=a&after=b", "flowCounts takes after once"],
		["database", "worktree=w1", "database takes no query"],
		[
			"statePage",
			"worktree=w1",
			"statePage takes state, reason, flow, before, limit",
		],
		...["none", "Step", "", "held", "failures,step"].map(
			(reason): [RunningRead, string, string] => [
				"statePage",
				`state=held&reason=${encodeURIComponent(reason)}`,
				"reason takes one of failures, definition, body, step, budget",
			],
		),
		...["waiting", "running", "open"].map(
			(state): [RunningRead, string, string] => [
				"statePage",
				`reason=step&state=${state}`,
				"reason narrows the held rows alone: state takes held with it",
			],
		),
		["statePage", "reason=step&reason=body", "statePage takes reason once"],
		["heldCounts", "reason=step", "heldCounts takes flow"],
		["heldCounts", "flow=", "flow takes a flow's name"],
		["comingUp", "state=held", "comingUp takes before, limit"],
		["statePage", "limit=5&limit=6", "statePage takes limit once"],
		...[
			"0",
			"51",
			"-1",
			"1.5",
			"5e1",
			"05",
			" 5",
			"",
			"NaN",
			"9007199254740993",
		].map((limit): [RunningRead, string, string] => [
			"latestFacts",
			`limit=${encodeURIComponent(limit)}`,
			"limit takes a whole number from 1 to 50",
		]),
		...["failed", "completed", "closed", "Held", ""].map(
			(state): [RunningRead, string, string] => [
				"statePage",
				`state=${state}`,
				"state takes one of open, running, retrying, waiting, failing, held",
			],
		),
		["statePage", "flow=", "flow takes a flow's name"],
		...[
			"not json",
			cursor({ id: "a", state: "failed", due: null }),
			cursor({ id: "a", state: "held" }),
			cursor({ id: "a", state: "held", due: null, more: 1 }),
			cursor({ id: "", state: "held", due: null }),
			cursor({ id: "a", state: "held", due: "2026-12-14" }),
			cursor([DUE]),
		].map((before): [RunningRead, string, string] => [
			"statePage",
			before.startsWith("before=") ? before : `before=${before}`,
			"before takes the next the page before answered, whole",
		]),
		[
			"comingUp",
			cursor({ id: "a", due: null }),
			"before takes the next the page before answered, whole",
		],
		["endedCount", "state=failed", "endedCount takes flow"],
		["endedCount", "flow=", "flow takes a flow's name"],
		["endedCount", "flow=a&flow=b", "endedCount takes flow once"],
		["dueCounts", "limit=100", "dueCounts takes no query"],
		["dueCounts", "bounds=1,2", "dueCounts takes no query"],
		["endedPage", "state=failed&state=closed", "endedPage takes state once"],
		["endedPage", "flow=", "flow takes a flow's name"],
		["endedPage", "flow=a&flow=a", "endedPage takes flow once"],
		["endedPage", "offset=50", "endedPage takes state, flow, before, limit"],
		["endedPage", "limit=51", "limit takes a whole number from 1 to 50"],
		["endedPage", "limit=0", "limit takes a whole number from 1 to 50"],
		...["held", "open", "Completed", "", "every"].map(
			(state): [RunningRead, string, string] => [
				"endedPage",
				`state=${state}`,
				"state takes one of completed, failed, ended, closed",
			],
		),
		...[
			cursor({ id: "a", life: { ...ENDED, state: "held" } }),
			cursor({ id: "a", life: { ...ENDED, how: "gone" } }),
			cursor({ id: "a", life: { ...ENDED, failures: -1 } }),
			cursor({ id: "a", life: { ...ENDED, more: 1 } }),
			cursor({ id: "a", life: { ...ENDED, end: { ...END, recordedAt: 0 } } }),
			cursor({ id: "a", life: { ...ENDED, step: null } }),
			cursor({ id: "a", life: { ...ENDED, wait: { ...END, seq: 0 } } }),
			cursor({ id: "a", life: { state: "ended", how: "failed", end: END } }),
			cursor({ id: "a" }),
		].map((before): [RunningRead, string, string] => [
			"endedPage",
			before,
			"before takes the next the page before answered, whole",
		]),
		...[0, 1.5, "3", Number.MAX_SAFE_INTEGER + 2].map(
			(seq): [RunningRead, string, string] => [
				"latestFacts",
				cursor({ entityId: "Order:1", seq }),
				"before takes the next the page before answered, whole",
			],
		),
		...(["familyFacts", "actsOn"] as const).flatMap(
			(read): [RunningRead, string, string][] => [
				[read, "", `${read} takes an instance's id`],
				[read, "id=", `${read} takes an instance's id`],
				[read, "id=a&id=b", `${read} takes id once`],
				[read, "id=a&flow=Order.fulfil", `${read} takes id, before, limit`],
				[read, "id=a&limit=51", "limit takes a whole number from 1 to 50"],
				[
					read,
					`id=a&${cursor({ entityId: "a" })}`,
					"before takes the next the page before answered, whole",
				],
				[
					read,
					`id=a&${cursor({ entityId: "a", seq: 3, id: 9 })}`,
					"before takes the next the page before answered, whole",
				],
				[
					read,
					"id=a&before=3",
					"before takes the next the page before answered, whole",
				],
			],
		),
	];
	for (const [read, query, line] of refusals) {
		expect([read, query, door(read, query)]).toEqual([read, query, line]);
	}
});

test("a page asked well is the engine's query: fifty when no size is given, a cursor read back as the engine's before", () => {
	expect(PAGE_MOST).toBe(50);
	expect(door("flowCounts", "")).toEqual({});
	expect(door("flowCounts", "after=Order.fulfil")).toEqual({
		after: "Order.fulfil",
	});
	expect(door("database", "")).toEqual({});
	expect(door("dueCounts", "")).toEqual({});
	expect(door("statePage", "")).toEqual({ limit: 50 });
	expect(
		door(
			"statePage",
			`state=held&flow=Order.fulfil&limit=3&${cursor({ id: "Order:1", state: "failing", due: DUE })}`,
		),
	).toEqual({
		limit: 3,
		state: "held",
		flow: "Order.fulfil",
		before: { id: "Order:1", state: "failing", due: new Date(DUE) },
	});
	expect(
		door("statePage", cursor({ id: "a", state: "waiting", due: null })),
	).toEqual({
		limit: 50,
		before: { id: "a", state: "waiting", due: undefined },
	});
	expect(door("comingUp", `limit=20&${cursor({ id: "a", due: DUE })}`)).toEqual(
		{
			limit: 20,
			before: { id: "a", due: new Date(DUE) },
		},
	);
	expect(door("latestFacts", cursor({ entityId: "Order:1", seq: 7 }))).toEqual({
		limit: 50,
		before: { entityId: "Order:1", seq: 7 },
	});
	for (const read of ["familyFacts", "actsOn"] as const) {
		expect(door(read, "id=Order.fulfil%3Ao1")).toEqual({
			id: "Order.fulfil:o1",
			limit: 50,
		});
		expect(
			door(
				read,
				`id=Order.fulfil%3Ao1&limit=7&${cursor({ entityId: "Order.fulfil:o1-c1", seq: 4 })}`,
			),
		).toEqual({
			id: "Order.fulfil:o1",
			limit: 7,
			before: { entityId: "Order.fulfil:o1-c1", seq: 4 },
		});
	}
	expect(
		door(
			"statePage",
			`reason=budget&state=held&${cursor({ id: "a", state: "held", due: null })}`,
		),
	).toEqual({
		limit: 50,
		state: "held",
		reason: "budget",
		before: { id: "a", state: "held", due: undefined },
	});
	expect(door("statePage", "reason=definition")).toEqual({
		limit: 50,
		reason: "definition",
	});
	expect(door("heldCounts", "")).toEqual({});
	expect(door("heldCounts", "flow=Order.fulfil")).toEqual({
		flow: "Order.fulfil",
	});
	expect(door("endedCount", "")).toEqual({});
	expect(door("endedCount", "flow=Order.fulfil")).toEqual({
		flow: "Order.fulfil",
	});
	expect(door("endedPage", "")).toEqual({ limit: 50 });
	expect(door("endedPage", "state=closed&limit=1")).toEqual({
		state: "closed",
		limit: 1,
	});
	expect(door("endedPage", "flow=Order.ship&limit=2")).toEqual({
		flow: "Order.ship",
		limit: 2,
	});
	const failed = {
		seq: 6,
		kind: "run_failed",
		payload: { step: "pick" },
		recordedAt: DUE,
	};
	expect(
		door(
			"endedPage",
			`limit=2&state=completed&${cursor({ id: "Order:1", life: { ...ENDED, failures: 1, failed } })}`,
		),
	).toEqual({
		limit: 2,
		state: "completed",
		before: {
			id: "Order:1",
			life: {
				...ENDED,
				end: { ...END, recordedAt: new Date(DUE) },
				failures: 1,
				failed: { ...failed, recordedAt: new Date(DUE) },
				wait: undefined,
				step: undefined,
				attempt: undefined,
				attempted: undefined,
			},
		},
	});
});

test("one instance's read takes its id once and whole, a before that is a seq of at least 2 and a limit from 1 to 50, and refuses every other query before any read", () => {
	const refused: [string, string][] = [
		["", "instance takes an instance's id"],
		["id=", "instance takes an instance's id"],
		["before=5", "instance takes an instance's id"],
		["id=a&id=b", "instance takes id once"],
		["id=a&state=held", "instance takes id, before, limit"],
		["id=a&limit=51", "limit takes a whole number from 1 to 50"],
		...["0", "1", "-3", "2.5", "07", "", "x", "99999999999999999"].map(
			(before): [string, string] => [
				`id=a&before=${before}`,
				"before takes the seq the page before answered as next, at least 2",
			],
		),
	];
	for (const [query, line] of refused) {
		expect([query, door("instance", query)]).toEqual([query, line]);
	}
	expect(door("instance", "id=Support.chat%3Aagent%3Aada%2314")).toEqual({
		id: "Support.chat:agent:ada#14",
		limit: 50,
	});
	expect(door("instance", "id=o1&before=2&limit=1")).toEqual({
		id: "o1",
		before: 2,
		limit: 1,
	});
});

test("an instance's children's read takes its id once and whole and a before that is the page before's next whole, never a limit, and refuses every other query before any read", () => {
	const refused: [string, string][] = [
		["", "children takes an instance's id"],
		["id=", "children takes an instance's id"],
		[cursor({ id: "c1" }), "children takes an instance's id"],
		["id=a&id=b", "children takes id once"],
		["id=a&limit=50", "children takes id, before"],
		["id=a&state=held", "children takes id, before"],
		[
			`id=a&${cursor({ id: "c1" })}&${cursor({ id: "c2" })}`,
			"children takes before once",
		],
		...[
			"before=c1",
			"before=",
			cursor({ id: "" }),
			cursor({ id: 7 }),
			cursor({ id: "c1", started: DUE }),
			cursor({}),
			cursor(["c1"]),
			cursor(null),
		].map((before): [string, string] => [
			`id=a&${before}`,
			"before takes the next the page before answered, whole",
		]),
	];
	for (const [query, line] of refused) {
		expect([query, door("children", query)]).toEqual([query, line]);
	}
	expect(door("children", "id=Support.chat%3Aagent%3Aada%2314")).toEqual({
		id: "Support.chat:agent:ada#14",
	});
	expect(door("children", `id=o1&${cursor({ id: "o1-d1#2" })}`)).toEqual({
		id: "o1",
		before: { id: "o1-d1#2" },
	});
});

test("a party's inbox read takes a party with an inbox of its own, once and whole, a before that is a seq of at least 2 and a limit from 1 to 50; with no party, every party's, a before that is the page before's next whole; and refuses every other query before any read", () => {
	const BEFORE = "before takes the next the page before answered, whole";
	const refused: [string, string][] = [
		["party=", "party takes a party's id, or is left out for every party's"],
		["limit=51", "limit takes a whole number from 1 to 50"],
		["limit=1.5", "limit takes a whole number from 1 to 50"],
		["limit=1&limit=2", "inbox takes limit once"],
		["before=7", BEFORE],
		[`before=${encodeURIComponent('{"entityId":"a"}')}`, BEFORE],
		[`before=${encodeURIComponent('{"entityId":"a","seq":0}')}`, BEFORE],
		["offset=20", "inbox takes party, before, limit"],
		["party=user%3Au-1&party=user%3Au-2", "inbox takes party once"],
		["party=user%3Au-1&id=a", "inbox takes party, before, limit"],
		["party=user%3Au-1&limit=0", "limit takes a whole number from 1 to 50"],
		[
			"party=user%3Au-1&before=1",
			"before takes the seq the page before answered as next, at least 2",
		],
	];
	for (const [query, line] of refused) {
		expect([query, door("inbox", query)]).toEqual([query, line]);
	}
	for (const party of [
		"u-1",
		"outside:Mail.mail",
		"flow:agent:ada",
		"agent:ada#2",
	]) {
		expect([
			party,
			door("inbox", `party=${encodeURIComponent(party)}`),
		]).toEqual([
			party,
			expect.stringMatching(/^party takes a party with an inbox: /),
		]);
	}
	expect(
		door("inbox", "party=outside%3AMail.mail%2Fops-desk&before=9&limit=20"),
	).toEqual({
		party: "outside:Mail.mail/ops-desk",
		before: 9,
		limit: 20,
	});
	expect(door("inbox", "")).toEqual({ every: true, limit: 50 });
	expect(
		door(
			"inbox",
			`limit=1&before=${encodeURIComponent('{"entityId":"agent:ada/inbox","seq":3}')}`,
		),
	).toEqual({
		every: true,
		limit: 1,
		before: { entityId: "agent:ada/inbox", seq: 3 },
	});
});

test("the parties a page's steps wrote to are the inboxes their entities name, in order, once each, a reading's mark or an entity of the project not a party's inbox, and at most ten", () => {
	const completed = (entities: string[]) => ({
		entityId: "agent:ada",
		seq: 1,
		kind: "step_completed",
		payload: {
			type: "step_completed",
			step: "reply",
			result: null,
			worker: "w",
			entities,
		},
		recordedAt: new Date(DUE),
		version: 1,
	});
	expect(
		wroteTo([
			completed(["user:u-1/inbox", "Order:o-1", "user:u-1/delivery"]),
			{
				...completed(["outside:Mail.mail/ops-desk/inbox"]),
				kind: "step_started",
			},
			completed([
				"outside:Mail.mail/ops-desk",
				"outside:Mail.mail/ops-desk/inbox",
				"user:u-1/inbox",
				"Order:o-2",
				"agent:bo/inbox",
			]),
		]),
	).toEqual(["user:u-1", "outside:Mail.mail/ops-desk", "agent:bo"]);
	const many = Array.from(
		{ length: WROTE_MOST + 3 },
		(_, n) => `user:u-${n}/inbox`,
	);
	expect(wroteTo([completed(many)])).toEqual(
		many
			.slice(0, WROTE_MOST)
			.map((entity) => entity.slice(0, -"/inbox".length)),
	);
});

test("the page's states are the engine's, in its order, its ended states the ways the engine says a flow ends, and its hold reasons the engine's words", () => {
	expect(RUNNING_STATES).toEqual(INSTANCE_STATES);
	expect(ENDED_STATES).toEqual(FLOW_ENDS);
	expect(PAGE_HOLD_REASONS).toEqual(HOLD_REASONS);
});

test("the URL the server opens sets every transaction read-only through the query's options, keeping what options held, and a failure's line holds neither its user nor its password", () => {
	expect(
		redact(
			'PgConnection: Failed to connect: password authentication failed for user "rs2 reader" at p@ss',
			"postgres://rs2%20reader:p%40ss@db:5433/app",
		),
	).toBe(
		'PgConnection: Failed to connect: password authentication failed for user "<user>" at ***',
	);
	expect(
		redact(
			'role "app" does not exist; database "app" does not exist',
			"postgres://app@db/app",
		),
	).toBe('role "<user>" does not exist; database "app" does not exist');
	expect(
		redact(
			"the provided database credentials for `app` are not valid",
			"postgres://app@db/shop",
		),
	).toBe("the provided database credentials for `<user>` are not valid");
	expect(redact("DATABASE_URL is blank", "")).toBe("DATABASE_URL is blank");
	const options = (url: string) =>
		new URL(readOnly(url)).searchParams.get("options");
	expect(options("postgres://u:p%40ss@db:5433/app")).toBe(
		"-c default_transaction_read_only=on",
	);
	expect(
		options("postgres://u@db/app?options=-c%20search_path%3Dx&sslmode=require"),
	).toBe("-c search_path=x -c default_transaction_read_only=on");
	expect(new URL(readOnly("postgres://u:p%40ss@db:5433/app")).password).toBe(
		"p%40ss",
	);
});

test("flowCounts' page is sent as the page reads it: every flow's open rows alone, the page's flows as the engine counted them, and next the last flow of a full page, none on a short one", () => {
	const zero = { count: 0, more: false };
	const open = Object.fromEntries(
		OPEN_STATES.map((state) => [state, zero]),
	) as FlowCounts["open"];
	const flowsOf = (n: number) =>
		Array.from({ length: n }, (_, i) => ({
			flow: `F.${String(i).padStart(2, "0")}`,
			open,
			ended: { count: i, more: false },
		}));
	const every = { open, ended: { count: 9, more: true } };
	expect(flowCountsShown({ every, flows: flowsOf(3) })).toEqual({
		every: { open },
		flows: flowsOf(3),
		next: null,
	});
	expect(flowCountsShown({ every, flows: flowsOf(FLOWS_A_PAGE) }).next).toBe(
		`F.${FLOWS_A_PAGE - 1}`,
	);
	expect(
		flowCountsShown({ every, flows: flowsOf(FLOWS_A_PAGE - 1) }).next,
	).toBeNull();
	expect(flowCountsShown({ every, flows: [] }).next).toBeNull();
});

test("the due counts are the engine's on the ruler's fifty spans, each to a hundred, its ceiling shared among them, sent as those due before the instant they were cut at, each bin's and those past the ruler, with each labelled span's first row", () => {
	expect(DUE_LIMIT).toBe(100);
	const spans = Array.from({ length: 50 }, (_, i) => ({
		count: i,
		more: i === 49,
	}));
	const shown = dueCountsShown(Date.parse(DUE), spans, ["first"]);
	expect([
		shown.at,
		shown.overdue,
		shown.bins.length,
		shown.later,
		shown.firsts,
	]).toEqual([
		DUE,
		{ count: 0, more: false },
		48,
		{ count: 49, more: true },
		["first"],
	]);
	expect(shown.bins.map((bin) => bin.count)).toEqual(
		spans.slice(1, 49).map((span) => span.count),
	);
});

test("a latest fact's state is its instance's, as its row is sent, where it is that instance's newest fact; an older fact's, another entity's and one with no row are none", () => {
	const row = { id: "Order.fulfil:o1", state: "waiting", head: 4 } as const;
	expect([
		stateBehind({ entityId: "Order.fulfil:o1", seq: 4 }, row),
		stateBehind({ entityId: "Order.fulfil:o1", seq: 3 }, row),
		stateBehind({ entityId: "Order.fulfil:o1/inbox", seq: 4 }, row),
		stateBehind({ entityId: "Order.fulfil:o2", seq: 4 }, undefined),
	]).toEqual(["waiting", null, null, null]);
});
