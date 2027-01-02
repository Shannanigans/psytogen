import { expect, test } from "vitest";
import type { DiagramNode, FlowDiagram } from "../diagram.js";
import { HOLD_REASONS, RUNNING_STATES } from "../frame.js";
import type { CountedRead, OpenCountsRead } from "../reads.js";
import {
	atOf,
	clockOf,
	countWords,
	deliveryWords,
	dueCountWords,
	dueIn,
	dueLineOf,
	dueWord,
	endedOf,
	FLOW_SIDE,
	factPlace,
	factSays,
	factStep,
	factWords,
	flowSideOf,
	HELD_TURN,
	heldLineOf,
	heldOf,
	hereIn,
	idEnds,
	isStepOf,
	kindWords,
	LABELLED_WORDS,
	markOf,
	messageWords,
	nodesAt,
	OVER_TURN,
	openAdded,
	openCountsOf,
	openOf,
	openOfFlows,
	placeOn,
	pressedOf,
	railOf,
	reachedIn,
	STATE_MARKS,
	STRIP,
	span,
	standingOf,
	stateOf,
	stripOf,
	stripWord,
	summed,
	trackOf,
	WORDED_KINDS,
} from "./instances.js";

const fact = (kind: string, payload: Record<string, unknown>, seq = 2) => ({
	seq,
	kind,
	payload,
	recordedAt: "2026-12-14T10:00:00.000Z",
});

const c = (count: number, more = false) => ({ count, more });

const opens = (
	given: Partial<Record<keyof OpenCountsRead, CountedRead>>,
): OpenCountsRead => ({
	open: c(0),
	running: c(0),
	retrying: c(0),
	waiting: c(0),
	failing: c(0),
	held: c(0),
	...given,
});

test("the strip counts every open state and each open state from flowCounts' every flow's open rows, each to its limit and past it the limit with a +, then the ended: each ended state as the engine counted it, their sum past a limit when any part is, and unread until they are read; and the rail every flow's row, its ended as the strip's, then each flow of the page with its own open rows by mark and its ended rows in the page's order, ○ open drawn only where one is, a flow of ended rows alone among them", () => {
	const every = opens({ waiting: c(2), held: c(1), running: c(1000, true) });
	const capped = {
		completed: { count: 10_000, more: true },
		failed: { count: 22, more: false },
		ended: { count: 3, more: false },
		closed: { count: 118, more: false },
	};
	expect(stripOf(every, capped, summed(capped))).toEqual({
		places: [
			{ chosen: "every", count: "1,003+" },
			{ chosen: "open", count: "0" },
			{ chosen: "running", count: "1,000+" },
			{ chosen: "retrying", count: "0" },
			{ chosen: "waiting", count: "2" },
			{ chosen: "failing", count: "0" },
			{ chosen: "held", count: "1" },
			{ chosen: "over", count: "10,143+" },
		],
		ended: [
			{ chosen: "completed", count: "10,000+" },
			{ chosen: "failed", count: "22" },
			{ chosen: "ended", count: "3" },
			{ chosen: "closed", count: "118" },
		],
	});
	const exact = { ...capped, completed: { count: 8043, more: false } };
	expect(stripOf(opens({}), exact, summed(exact)).places.at(-1)?.count).toBe(
		"8,186",
	);
	expect(stripOf(opens({}), exact, summed(exact)).ended[0]?.count).toBe(
		"8,043",
	);
	expect(stripOf(undefined, exact, summed(exact)).places.slice(0, 2)).toEqual([
		{ chosen: "every", count: "–" },
		{ chosen: "open", count: "–" },
	]);
	expect(stripOf(undefined, undefined, undefined).places.at(-1)?.count).toBe(
		"–",
	);
	expect(
		stripOf(undefined, undefined, undefined).ended.map((e) => e.count),
	).toEqual(["–", "–", "–", "–"]);
	expect(countWords({ count: 0, more: false })).toBe("0");
	const page = {
		every: { open: every },
		flows: [
			{
				flow: "Document.ingest",
				open: opens({ waiting: c(2), held: c(1) }),
				ended: c(4),
			},
			{ flow: "Document.purge", open: opens({}), ended: c(1000, true) },
			{
				flow: "Support.chat",
				open: opens({ running: c(1000, true) }),
				ended: c(0),
			},
		],
		next: null,
	};
	const none = c(0);
	expect(railOf(page, c(10_140, true))).toEqual([
		{
			flow: undefined,
			open: c(1003, true),
			ended: c(10_140, true),
			marks: [
				{ mark: "▷", needs: false, count: c(1000, true) },
				{ mark: "◇", needs: false, count: c(2) },
				{ mark: "▲", needs: true, count: c(1) },
			],
		},
		{
			flow: "Document.ingest",
			open: c(3),
			ended: c(4),
			marks: [
				{ mark: "▷", needs: false, count: none },
				{ mark: "◇", needs: false, count: c(2) },
				{ mark: "▲", needs: true, count: c(1) },
			],
		},
		{
			flow: "Document.purge",
			open: none,
			ended: c(1000, true),
			marks: [
				{ mark: "▷", needs: false, count: none },
				{ mark: "◇", needs: false, count: none },
				{ mark: "▲", needs: true, count: none },
			],
		},
		{
			flow: "Support.chat",
			open: c(1000, true),
			ended: none,
			marks: [
				{ mark: "▷", needs: false, count: c(1000, true) },
				{ mark: "◇", needs: false, count: none },
				{ mark: "▲", needs: true, count: none },
			],
		},
	]);
	expect(railOf(page, undefined)[0]?.ended).toBeUndefined();
	expect(railOf(undefined, c(1))).toEqual([]);
	expect(
		railOf(
			{ every: { open: opens({ open: c(2) }) }, flows: [], next: null },
			undefined,
		)[0]?.marks[0],
	).toEqual({ mark: "○", needs: false, count: c(2) });
});

test("where an instance stands is the step the engine says it is at, never one the page reads from its facts, then the wait, the attempt and the failures since it last moved; a held row's place leads with why it is held; its flow's chain marks that step by the diagram's one match, an each's and an ask's among them, else the wait open", () => {
	expect(standingOf({ life: { state: "open", failures: 0 } })).toBe("");
	expect(
		standingOf({
			stepAt: "split",
			life: {
				state: "retrying",
				failures: 2,
				step: fact("step_started", { step: "split" }),
				attempt: fact("step_attempted", { step: "split", attempt: 2 }),
			},
		}),
	).toBe("split · attempt 2 · 2 failed runs");
	const held = {
		stepAt: "a",
		holdReason: "step",
		life: {
			state: "held",
			failures: 1,
			step: fact("step_started", { step: "b" }),
			hold: fact("flow_held", { reason: "step", step: "a", inbox: 3 }),
		},
	};
	expect([standingOf(held), atOf(held)]).toEqual([
		"a · 1 failed run",
		"step · a · 1 failed run",
	]);
	const chain = (...names: string[]) =>
		names.map((name) => ({ name, ask: name === "triage" }));
	expect(trackOf(chain("b", "a"), held).map((t) => t.at)).toEqual([
		false,
		true,
	]);
	for (const [stepAt, marked] of [
		["charge-3", [true, false]],
		["triage-2/lookup#1", [false, true]],
		["triage/lookup", [false, true]],
		["charge", [false, false]],
	] as const) {
		expect([
			stepAt,
			trackOf(chain("charge-*", "triage"), { ...held, stepAt }).map(
				(t) => t.at,
			),
		]).toEqual([stepAt, marked]);
	}
	const waiting = {
		life: {
			state: "waiting",
			failures: 0,
			wait: fact("wait_started", { name: "pause", kind: "timer" }),
		},
	};
	expect(standingOf(waiting)).toBe("wait pause");
	expect(trackOf(chain("create", "pause"), waiting)).toEqual([
		{ name: "create", at: false },
		{ name: "pause", at: true },
	]);
	const node = (
		id: string,
		kind: DiagramNode["kind"],
		label: string,
		step?: string,
	): DiagramNode => ({
		id,
		kind,
		label,
		lines: [],
		box: { x: 0, y: 0, w: 1, h: 1 },
		...(step === undefined ? {} : { step }),
	});
	const diagram: FlowDiagram = {
		flow: "Order.fulfil",
		bounds: { x: 0, y: 0, w: 1, h: 1 },
		nodes: [
			node("n0", "start", "a"),
			node("n1", "step", "a", "0"),
			node("n2", "wait", "wait pause", "1"),
			node("n3", "step", "pause", "2"),
			node("n4", "held", "held"),
		],
		edges: [],
		labels: [],
	};
	expect([...hereIn(diagram, held)]).toEqual(["n1"]);
	expect([...hereIn(diagram, waiting)]).toEqual(["n2"]);
	expect([
		...hereIn(diagram, { life: { state: "open", failures: 0 } }),
	]).toEqual([]);
	expect([
		span(43_000),
		span(205_000),
		span(7_800_000),
		span(273_600_000),
	]).toEqual(["43s", "3m 25s", "2h 10m", "3d 04h"]);
	const now = Date.parse("2026-12-14T10:00:00.000Z");
	expect([
		dueIn(undefined, now),
		dueIn("1970-01-01T00:00:00.000Z", now),
		dueIn("2026-12-14T10:00:43.000Z", now),
	]).toEqual(["–", "now", "43s"]);
});

test("a fact chosen marks the step or wait it is of, as it names it, by the one match a place has on the diagram; a fact of neither marks none, and a place the map does not draw is kept to be said", () => {
	const box = { x: 0, y: 0, w: 1, h: 1 };
	const diagram: FlowDiagram = {
		flow: "Order.fulfil",
		bounds: box,
		nodes: [
			{ id: "n1", kind: "step", label: "create", lines: [], box, step: "0" },
			{
				id: "n2",
				kind: "wait",
				label: "wait pause",
				lines: [],
				box,
				step: "1",
			},
		],
		edges: [],
		labels: [],
	};
	const marked = (kind: string, payload: Record<string, unknown>) => [
		...nodesAt(diagram, factPlace({ kind, payload })),
	];
	expect(marked("step_started", { step: "create" })).toEqual(["n1"]);
	expect(marked("step_completed", { step: "create", result: {} })).toEqual([
		"n1",
	]);
	expect(marked("wait_ended", { name: "pause" })).toEqual(["n2"]);
	expect(marked("flow_started", { flow: "Order.fulfil" })).toEqual([]);
	expect(marked("step_started", { step: "pick" })).toEqual([]);
	expect(
		placeOn(diagram, {
			stepAt: "pick",
			life: { state: "running", failures: 0 },
		}),
	).toEqual({ drawn: "off", place: { name: "pick", wait: false } });
});

test("a step the code builds is the map's node of it: each * the map reads for a template's hole any text, an ask's turns <name>-<turn> and its tools' runs <name>/<tool> or <name>-<turn>/<tool>; a step's name otherwise its own, so the place, the fact chosen and done reach an each's and an ask's steps", () => {
	const box = { x: 0, y: 0, w: 1, h: 1 };
	const node = (
		id: string,
		kind: DiagramNode["kind"],
		label: string,
	): DiagramNode => ({ id, kind, label, lines: [], box, step: id });
	const diagram: FlowDiagram = {
		flow: "Support.agent",
		bounds: box,
		nodes: [
			node("each", "step", "charge-*"),
			node("ask", "ask", "triage"),
			node("turn", "ask", "turn-*"),
			node("plain", "step", "triage"),
			node("dots", "step", "a.b"),
		],
		edges: [],
		labels: [],
	};
	const at = (name: string) => [...nodesAt(diagram, { name, wait: false })];
	expect(at("charge-3")).toEqual(["each"]);
	expect(at("charge-")).toEqual(["each"]);
	expect(at("charge")).toEqual([]);
	expect(at("triage")).toEqual(["ask", "plain"]);
	expect(at("triage-2")).toEqual(["ask"]);
	expect(at("triage-2/lookup#1")).toEqual(["ask"]);
	expect(at("triage/lookup")).toEqual(["ask"]);
	expect(at("triagex-2")).toEqual([]);
	expect(at("triage-x")).toEqual([]);
	expect(at("turn-3-1")).toEqual(["turn"]);
	expect(at("turn-3-1/lookup")).toEqual(["turn"]);
	expect(at("a.b")).toEqual(["dots"]);
	expect(at("axb")).toEqual([]);
	expect(isStepOf("charge-*", "charge-x\ny", false)).toBe(true);
	expect(isStepOf("triage", "triage-2", false)).toBe(false);
	expect(
		placeOn(diagram, {
			stepAt: "turn-3-1",
			life: { state: "running", failures: 0 },
		}),
	).toEqual({ drawn: "here", nodes: new Set(["turn"]) });
	const reached = reachedIn(
		diagram,
		{ steps: ["charge-1", "triage-1/lookup#2"], more: false },
		new Set(["turn"]),
	);
	expect([[...reached.done], [...reached.unreached]]).toEqual([
		["each", "ask"],
		["plain", "dots"],
	]);
});

test("a delivery is said as the engine's outboxOf answered it, the message's state its word as given, and a message by its name and number", () => {
	const message = {
		entityId: "outside:Mail.mail/ops-desk/inbox",
		seq: 7,
		kind: "message_received",
		payload: { name: "message", payload: { text: "t" }, from: "agent:ada" },
		recordedAt: "2026-12-14T10:00:00.000Z",
		version: 1,
	};
	expect(
		[
			{ instance: null, next: null },
			{ instance: "outside:Mail.mail/ops-desk", next: null },
			...["waiting", "sending", "held"].map((state) => ({
				instance: "outside:Mail.mail/ops-desk",
				next: { seq: 7, state, message },
			})),
		].map(deliveryWords),
	).toEqual([
		"no delivery started",
		"delivery outside:Mail.mail/ops-desk: nothing left to deliver",
		"delivery waiting at #7",
		"delivery sending at #7",
		"delivery held at #7",
	]);
	expect(messageWords(message)).toBe("message #7");
	expect(messageWords({ ...message, payload: {} })).toBe("#7");
});

test("every kind of fact the engine writes is said in words from its payload alone, never its JSON; a kind with nothing to say and one the engine does not write have none; a deadline to come is counted down, one past is its clock; no fact is marked by its kind", () => {
	const now = Date.parse("2026-12-14T10:00:00.000Z");
	const W = { worker: "w" };
	const table: [string, Record<string, unknown>, string | undefined][] = [
		[
			"flow_started",
			{
				flow: "Order.fulfil",
				input: { id: "o1" },
				version: "1",
				by: "user:u-1",
			},
			"v1 · by user:u-1",
		],
		[
			"flow_started",
			{
				flow: "Order.pack",
				input: {},
				version: "2",
				parent: "Order.fulfil:o1",
			},
			"v2 · child of Order.fulfil:o1",
		],
		["step_started", { step: "create", ...W }, "create"],
		[
			"step_completed",
			{ step: "create", result: { id: "o1" }, entities: [], ...W },
			"create",
		],
		[
			"step_completed",
			{
				step: "turn-1",
				result: null,
				entities: [],
				cost: { model: "m-1", input: 1200, output: 34, credits: 3 },
				...W,
			},
			"turn-1 · m-1 1,200 in / 34 out · 3.00 cr",
		],
		[
			"step_completed",
			{
				step: "pay",
				result: null,
				entities: [],
				refused: { reason: "no card", next: "ask for one" },
				...W,
			},
			"pay · refused: no card",
		],
		[
			"answer_misfit",
			{
				step: "triage",
				cost: { model: "m-1", input: 1000, output: 1000, credits: 0.002 },
			},
			"triage · m-1 1,000 in / 1,000 out · 0.0020 cr",
		],
		[
			"answer_lost",
			{
				step: "triage",
				cost: { model: "m-1", input: 1000, output: 1000, credits: 0.002 },
			},
			"triage · m-1 1,000 in / 1,000 out · 0.0020 cr",
		],
		[
			"model_called",
			{
				service: "search",
				by: "user:ada",
				source: "trpc",
				cost: { model: "m-1", input: 1000, output: 1000, credits: 0.002 },
			},
			"search · by user:ada · m-1 1,000 in / 1,000 out · 0.0020 cr",
		],
		[
			"cost_corrected",
			{ of: 4, step: "triage", credits: 3, reason: "the price moved" },
			"triage · call #4 · 3.00 cr · the price moved",
		],
		[
			"cost_corrected",
			{
				of: 4,
				step: "triage",
				credits: 3,
				reason: "from the invoice",
				byHand: true,
				by: "user:ada",
				from: "agent:ada",
				handed: { spent: 3 },
			},
			"triage · call #4 of agent:ada · 3.00 cr · by hand · by user:ada · from the invoice",
		],
		[
			"step_attempted",
			{ step: "split", attempt: 2, error: "timed out\nat line 3" },
			"split · attempt 2 · timed out",
		],
		[
			"step_failed",
			{ step: "embed", attempts: 3, error: "503" },
			"embed · used its 3 attempts · 503",
		],
		[
			"step_conflicted",
			{ step: "create", entityId: "Order:o1", seq: 4, ...W },
			"create · Order:o1 at #4",
		],
		[
			"run_failed",
			{ error: "the model answered 503", ...W },
			"the model answered 503",
		],
		[
			"flow_held",
			{
				reason: "step",
				step: "embed",
				failures: 1,
				error: "503",
				inbox: 0,
				...W,
			},
			"embed · step · 503",
		],
		[
			"flow_resumed",
			{ signal: 2, by: "user:admin-1", ...W },
			"by user:admin-1 · its retry #2",
		],
		[
			"wait_started",
			{ name: "pause", until: now + 56 * 60_000, ...W },
			"wait pause · timer ends in 56m 00s",
		],
		[
			"wait_started",
			{ name: "pause", kind: "timer", until: now - 1000, ...W },
			`wait pause · timer ends at ${clockOf(new Date(now - 1000).toISOString())}`,
		],
		[
			"wait_started",
			{ name: "message", kind: "signal", until: now + 90_000_000, ...W },
			"wait message · deadline in 1d 01h",
		],
		[
			"wait_started",
			{
				name: "paid",
				kind: "signal",
				or: ["cancel"],
				from: "Order.pay:o1",
				...W,
			},
			"wait paid · or cancel · from Order.pay:o1",
		],
		[
			"wait_started",
			{ name: "approved", kind: "guard", reason: "an admin approves", ...W },
			"wait approved · an admin approves",
		],
		[
			"wait_ended",
			{
				name: "message",
				signal: 3,
				payload: { text: "hi" },
				from: "user:u-1",
				...W,
			},
			"wait message · took #3 from user:u-1",
		],
		[
			"wait_ended",
			{ name: "next", signal: 4, took: "cancel", ...W },
			"wait next · took #4 cancel",
		],
		[
			"wait_ended",
			{ name: "message", timedOut: true, ...W },
			"wait message · timed out",
		],
		["wait_ended", { name: "pause", ...W }, "wait pause"],
		[
			"guard_refused",
			{ name: "approved", reason: "not yet", timedOut: true },
			"wait approved · not yet · timed out",
		],
		["flow_completed", { result: null, ...W }, undefined],
		["flow_completed", { result: "sent", ...W }, "result sent"],
		[
			"flow_completed",
			{ result: { id: "o1", total: 3, lines: [], paid: true, at: 1 }, ...W },
			"result id, total, lines, paid, …",
		],
		["flow_completed", { result: [1, 2], ...W }, "result 2 items"],
		[
			"flow_failed",
			{
				error: "ended by user:admin-1: duplicate",
				by: "user:admin-1",
				reason: "duplicate",
			},
			"ended by user:admin-1: duplicate",
		],
		["flow_closed", { to: "agent:ada#2", ...W }, "continues as agent:ada#2"],
		[
			"flow_closed",
			{ to: "Order.fulfil:o1#2", by: "user:ada", reason: "migrated" },
			"continues as Order.fulfil:o1#2 · by user:ada · migrated",
		],
		[
			"message_received",
			{
				name: "message",
				payload: { text: "hi" },
				from: "user:u-1",
				key: "k-1",
			},
			"message from user:u-1 · key k-1",
		],
		["message_received", { name: "retry", payload: null }, "retry"],
		["thread_held", { flow: "agent:ada#3" }, "held by agent:ada#3"],
		[
			"service_ran",
			{
				service: "Order.create",
				input: "ab12",
				by: "user:u-1",
				source: "trpc",
			},
			"Order.create · by user:u-1",
		],
		["rewound", { to: 3 }, "to #3"],
		...["opened", "notified", "granted", "declined", "withdrawn", "ran"].map(
			(move): [string, Record<string, unknown>, undefined] => [
				`request_${move}`,
				{ by: "user:u-1" },
				undefined,
			],
		),
		[
			"person_erased",
			{ person: "ada", by: "user:admin" },
			"of ada, by user:admin",
		],
		["order_noted", { text: "a domain fact" }, undefined],
		["inbox_passed", { type: "inbox_passed" }, undefined],
	];
	for (const [kind, payload, words] of table) {
		expect([kind, factSays(fact(kind, payload), now)]).toEqual([kind, words]);
		expect(factSays(fact(kind, payload), now) ?? "").not.toMatch(/[{}"]/);
	}
	expect([...WORDED_KINDS].sort()).toEqual(
		[
			...new Set(
				table
					.map(([kind]) => kind)
					.filter((kind) => !["order_noted", "inbox_passed"].includes(kind)),
			),
		].sort(),
	);
	expect(factWords(fact("constructor", {}))).toBeUndefined();
});

test("a fact's kind is said in words, an end from outside `ended`, as it is written where the engine does not write it; its step, or a wait's name, is a column of its own that its words never repeat", () => {
	expect(
		[
			"step_started",
			"wait_started",
			"flow_closed",
			"request_withdrawn",
			"order_noted",
			"constructor",
			"flow_failed",
		].map((kind) => kindWords(fact(kind, {}))),
	).toEqual([
		"step started",
		"waiting",
		"closed into next segment",
		"request withdrawn",
		"order_noted",
		"constructor",
		"failed",
	]);
	expect(kindWords(fact("flow_failed", { reason: "x" }))).toBe("ended");
	const rows: [string, Record<string, unknown>, string | undefined][] = [
		["step_started", { step: "create" }, undefined],
		["step_completed", { step: "turn-1", result: null }, undefined],
		[
			"step_failed",
			{ step: "embed", attempts: 3, error: "503" },
			"used its 3 attempts · 503",
		],
		[
			"flow_held",
			{ reason: "step", step: "embed", error: "503" },
			"step · 503",
		],
		[
			"wait_started",
			{ name: "paid", kind: "signal", or: ["cancel"] },
			"or cancel",
		],
		["wait_ended", { name: "pause" }, undefined],
		["guard_refused", { name: "approved", reason: "not yet" }, "not yet"],
	];
	expect(rows.map(([kind, payload]) => factStep(fact(kind, payload)))).toEqual([
		"create",
		"turn-1",
		"embed",
		"embed",
		"wait paid",
		"wait pause",
		"wait approved",
	]);
	expect(rows.map(([kind, payload]) => factWords(fact(kind, payload)))).toEqual(
		rows.map(([, , words]) => words),
	);
	expect(factStep(fact("flow_completed", { result: "sent" }))).toBeUndefined();
});

test("an id is cut in two after its last colon, the key that tells it apart its tail; an id with none is its tail alone", () => {
	expect(
		[
			"Order.fulfil:Order-1037",
			"flow:Support.reply:r1/inbox",
			"outside:Mail.mail/ops-desk",
			"Order-1037",
		].map(idEnds),
	).toEqual([
		{ head: "Order.fulfil:", tail: "Order-1037" },
		{ head: "flow:Support.reply:", tail: "r1/inbox" },
		{ head: "outside:", tail: "Mail.mail/ops-desk" },
		{ head: "", tail: "Order-1037" },
	]);
});

test("each state is drawn by one mark: ○ open, ▷ running and retrying, ◇ waiting, ▲ failing, held and failed, ● completed and ○ ended and closed, failing, held and failed needing a person; a word that is no state has none", () => {
	expect(RUNNING_STATES.map((state) => [state, markOf(state)])).toEqual([
		["open", "○"],
		["running", "▷"],
		["retrying", "▷"],
		["waiting", "◇"],
		["failing", "▲"],
		["held", "▲"],
		["completed", "●"],
		["failed", "▲"],
		["ended", "○"],
		["closed", "○"],
	]);
	expect(RUNNING_STATES.filter((state) => STATE_MARKS[state].needs)).toEqual([
		"failing",
		"held",
		"failed",
	]);
	expect(markOf("over")).toBe("");
});

test("the strip's digits choose its eight places, the over place's again completed, failed, ended, closed and every ended state in turn; a choice lists the ended rows of its state, every one, or none", () => {
	expect(STRIP).toEqual([
		"every",
		"open",
		"running",
		"retrying",
		"waiting",
		"failing",
		"held",
		"over",
	]);
	expect(pressedOf(0, "over")).toBe("every");
	expect(pressedOf(5, "closed")).toBe("failing");
	expect(pressedOf(8, "every")).toBeUndefined();
	const turned: string[] = [];
	let chosen = pressedOf(7, "held");
	for (let n = 0; n < 6 && chosen !== undefined; n += 1) {
		turned.push(chosen);
		chosen = pressedOf(7, chosen);
	}
	expect(turned).toEqual([
		"over",
		"completed",
		"failed",
		"ended",
		"closed",
		"over",
	]);
	expect(OVER_TURN).toEqual(["over", "completed", "failed", "ended", "closed"]);
	expect(
		["every", "held", "over", "completed", "failed", "ended", "closed"].map(
			(c) => endedOf(c as Parameters<typeof endedOf>[0]),
		),
	).toEqual([
		undefined,
		undefined,
		"every",
		"completed",
		"failed",
		"ended",
		"closed",
	]);
});

test("the held place's digit chooses again each hold reason in turn and then every held row; a reason lists the held rows of that reason, read as the state held, and the line beside the ended one draws each reason holding a row, the chosen one at none, and counts the rows held for no reason with no choice", () => {
	const turned: string[] = [];
	let chosen = pressedOf(6, "every");
	for (let n = 0; n < 7 && chosen !== undefined; n += 1) {
		turned.push(chosen);
		chosen = pressedOf(6, chosen);
	}
	expect(turned).toEqual([
		"held",
		"held:failures",
		"held:definition",
		"held:body",
		"held:step",
		"held:budget",
		"held",
	]);
	expect(HELD_TURN.slice(1).map(heldOf)).toEqual([...HOLD_REASONS]);
	expect(pressedOf(7, "held:step")).toBe("over");
	expect(pressedOf(2, "held:step")).toBe("running");
	expect([
		stateOf("held:body"),
		stateOf("held"),
		stateOf("every"),
		stateOf("over"),
		stateOf("failed"),
	]).toEqual(["held", "held", undefined, undefined, "failed"]);
	expect([heldOf("held"), heldOf("held:budget"), endedOf("held:step")]).toEqual(
		[undefined, "budget", undefined],
	);
	expect(stripWord("held:step")).toBe("held · step");
	const zero = { count: 0, more: false };
	const counts = {
		reasons: {
			failures: { count: 3, more: false },
			version: zero,
			definition: zero,
			body: zero,
			step: { count: 1000, more: true },
			budget: zero,
		},
		none: { count: 2, more: false },
	};
	expect(heldLineOf(counts, "every")).toEqual({
		reasons: [
			{ chosen: "held:failures", reason: "failures", count: "3" },
			{ chosen: "held:step", reason: "step", count: "1,000+" },
		],
		none: "2",
	});
	expect(
		heldLineOf({ ...counts, none: zero }, "held:budget")?.reasons.map(
			(r) => r.reason,
		),
	).toEqual(["failures", "step", "budget"]);
	expect(heldLineOf({ ...counts, none: zero }, "every")?.none).toBeUndefined();
	expect(heldLineOf(undefined, "every")).toBeUndefined();
});

test("Coming up's ruler: of the page's rows and each span's first, the next seven not yet due within a day and the first of each later span labelled, alone marked; the bars and the rest from the counts alone, each span's count in the bin its middle falls in as time passes, those due by now counted and in the first, a capped count kept capped, the words beneath saying so; what runs said by the row's state and its wait", () => {
	const now = Date.parse("2026-12-14T10:00:00.000Z");
	const row = (
		id: string,
		state: string,
		inMs: number,
		wait?: Record<string, unknown>,
	) => ({
		id,
		flow: "F",
		thread: id,
		segment: 1,
		startedAt: "2026-12-14T09:00:00.000Z",
		version: "1",
		state,
		head: 2,
		inbox: 0,
		due: new Date(now + inMs).toISOString(),
		life: {
			state,
			failures: 0,
			...(wait === undefined ? {} : { wait: fact("wait_started", wait) }),
		},
		bounds: {},
		acts: [],
	});
	const timer = { kind: "timer" };
	const rows = [
		row("late", "running", -5_000),
		...Array.from({ length: 9 }, (_, n) =>
			row(`s${n}`, "waiting", (n + 1) * 1000, timer),
		),
		row("m", "failing", 2 * 60_000),
		row("h", "waiting", 2 * 3_600_000, { kind: "signal" }),
		row("h2", "waiting", 3 * 3_600_000, { kind: "signal" }),
		row("day", "waiting", 86_400_000, timer),
		row("d", "waiting", 2 * 86_400_000, timer),
	];
	const none = { count: 0, more: false };
	const counts = {
		at: new Date(now).toISOString(),
		overdue: { count: 2, more: false },
		bins: Array.from({ length: 48 }, (_, i) =>
			i === 10
				? { count: 100, more: true }
				: i === 20
					? { count: 3, more: false }
					: none,
		),
		later: { count: 1, more: false },
		firsts: [
			row("h", "waiting", 2 * 3_600_000),
			row("x", "failing", 30 * 60_000),
		],
	};
	const line = dueLineOf(rows, counts, now);
	expect(line.marks.map((m) => m.row.id)).toEqual([
		"s0",
		"s1",
		"s2",
		"s3",
		"s4",
		"s5",
		"s6",
		"m",
		"x",
		"h",
	]);
	expect(line.marks[0]?.at).toBeGreaterThan(0);
	const bars = (at: number) =>
		dueLineOf(rows, counts, at).bars.map((b) => [
			Math.round(b.from * 48),
			b.count,
			b.more,
		]);
	expect(bars(now)).toEqual([
		[0, 2, false],
		[10, 100, true],
		[20, 3, false],
	]);
	expect([line.due, line.more, line.later]).toEqual([
		{ count: 2, more: false },
		{ count: 93, more: true },
		{ count: 1, more: false },
	]);
	expect([LABELLED_WORDS, dueCountWords(line)]).toEqual([
		"labelled: the next 7, then the first in each span",
		"2 due now · 93+ more within 24h · 1 later",
	]);
	expect(
		dueLineOf(rows, counts, now + 60_000).marks.map((m) => m.row.id),
	).toEqual(["m", "x", "h", "h2", "day"]);
	expect(bars(now + 60_000)).toEqual([
		[0, 2, false],
		[1, 100, true],
		[19, 3, false],
	]);
	expect(bars(now + 600_000)).toEqual([[0, 105, true]]);
	expect(dueLineOf(rows, counts, now + 600_000).due).toEqual({
		count: 105,
		more: true,
	});
	const unread = dueLineOf(rows, undefined, now);
	expect([unread.marks.length, unread.bars, unread.more]).toEqual([
		9,
		[],
		undefined,
	]);
	const woken = { kind: "signal", until: now + 3_600_000 };
	expect(
		[
			row("a", "failing", 0),
			row("b", "retrying", 0),
			row("c", "waiting", 0, timer),
			row("d", "waiting", 3_600_000, woken),
			row("e", "waiting", 0, woken),
			row("f", "waiting", 0, { kind: "signal" }),
			row("g", "open", 0),
		].map(dueWord),
	).toEqual(["retry", "retry", "timer", "deadline", "woken", "woken", "run"]);
});

test("Flows counts a flow's open instances over every open state from the first page of flowCounts, none where a short page does not name it and unknown past a full one, the top bar the listed flows' added, at least that many with a + where one is unknown, and its side lists running, waiting and failing with held, each always, open and retrying only where one is, failing and held needing a person where either counts one, + past the limit", () => {
	const page = {
		every: { open: opens({}) },
		flows: [
			{
				flow: "Order.fulfil",
				open: opens({
					open: c(1),
					running: c(2),
					waiting: c(124),
					held: c(3),
				}),
				ended: c(0),
			},
			{ flow: "Order.ship", open: opens({ retrying: c(5) }), ended: c(1) },
		],
		next: null,
	};
	const listed = ["Order.fulfil", "Order.ship", "Support.chat"];
	expect(listed.map((flow) => openOf(page, flow))).toEqual([
		c(130),
		c(5),
		c(0),
	]);
	expect(openOfFlows(page, listed)).toEqual(c(135));
	expect(openOfFlows(page, ["Order.ship"])).toEqual(c(5));
	const full = { ...page, next: "Order.ship" };
	expect(openCountsOf(full, "Support.chat")).toBeUndefined();
	expect(openOf(full, "Support.chat")).toBeUndefined();
	expect(openOfFlows(full, listed)).toEqual(c(135, true));
	expect(openAdded(page.flows[0]?.open ?? opens({}))).toEqual(c(130));
	expect(flowSideOf(page.flows[0]?.open ?? opens({}))).toEqual([
		{ words: "open", counts: "1", needs: false },
		{ words: "running", counts: "2", needs: false },
		{ words: "waiting", counts: "124", needs: false },
		{ words: "failing · held", counts: "0 · 3", needs: true },
	]);
	expect(flowSideOf(opens({ retrying: c(5) })).map((l) => l.words)).toEqual([
		"running",
		"retrying",
		"waiting",
		"failing · held",
	]);
	expect(flowSideOf(opens({})).map((l) => [l.counts, l.needs])).toEqual([
		["0", false],
		["0", false],
		["0 · 0", false],
	]);
	expect(flowSideOf(opens({ held: c(1000, true) })).at(-1)).toEqual({
		words: "failing · held",
		counts: "0 · 1,000+",
		needs: true,
	});
	expect(FLOW_SIDE.flatMap((line) => line.states)).toEqual(STRIP.slice(1, -1));
});
