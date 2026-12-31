import type { ConversationWait, FollowEvent } from "@psytogen/runtime";
import { expect, test } from "vitest";
import {
	answered,
	answering,
	type ChatState,
	type ChatView,
	chatView,
	ENDINGS,
	erasedOn,
	keyFor,
	movedTo,
	navigations,
	STOPPED,
	sentAt,
	sizeOf,
	startedAlready,
	waitsAfter,
	withFrom,
} from "./chat.ts";

const SHIP = "Order.ship:o-1";

const started = (seq: number, flow = SHIP): FollowEvent => ({
	type: "started",
	flow,
	seq,
});
const step = (
	seq: number,
	name: string,
	state: Extract<FollowEvent, { type: "step" }>["state"],
	flow = SHIP,
): FollowEvent => ({ type: "step", flow, seq, step: name, state });
const said = (
	seq: number,
	name: string,
	text: string,
	flow = SHIP,
): FollowEvent => ({ type: "said", flow, seq, step: name, text });
const message = (seq: number, text: string, flow = SHIP): FollowEvent => ({
	type: "message",
	flow,
	seq,
	text,
});
const tool = (seq: number, name: string, done = true): FollowEvent => ({
	type: "tool",
	flow: SHIP,
	seq,
	name,
	done,
});
const state = (
	seq: number,
	at: ChatState,
	more: { resume?: true; word?: string; end?: ChatView["end"] } = {},
	flow = SHIP,
): FollowEvent => ({
	type: "state",
	flow,
	seq,
	state: at,
	...(more.resume === undefined ? {} : { resume: { name: "retry" } }),
	...(more.word === undefined ? {} : { word: more.word }),
	...(more.end === undefined ? {} : { end: more.end }),
});
const wait = (
	seq: number,
	name: string,
	kind: ConversationWait["kind"] = "signal",
	flow = SHIP,
	reason?: string,
): FollowEvent => ({
	type: "state",
	flow,
	seq,
	state: "waiting",
	wait: { name, kind, ...(reason === undefined ? {} : { reason }), seq },
});
const piece = (name: string, text: string, flow = SHIP): FollowEvent => ({
	type: "progress",
	flow,
	step: name,
	text,
});

test("the answer form answers what the flow waits for that a person answers, a held flow's resume among it; never a message, which the box sends, a request, which its answer from what waits sends, a timer or a flow that has ended", () => {
	const named = (...events: FollowEvent[]) => answering(chatView(events));
	expect(named(started(1), wait(2, "approve"))).toBe("approve");
	expect(named(started(1), wait(2, "limit", "guard"))).toBe("limit");
	expect(named(started(1), state(2, "held", { resume: true }))).toBe("retry");
	expect(named(started(1), wait(2, "message"))).toBeUndefined();
	expect(named(started(1), wait(2, "request"))).toBeUndefined();
	expect(named(started(1), wait(2, "pause", "timer"))).toBeUndefined();
	expect(
		named(started(1), state(2, "completed", { end: "completed" })),
	).toBeUndefined();
	expect(named()).toBeUndefined();
});

test("keyFor answers the open wait's key for its own name and none for another name or no wait", () => {
	const pause: ConversationWait = {
		name: "approve",
		kind: "guard",
		key: "f@4",
	};
	expect(keyFor(pause, "approve")).toBe("f@4");
	expect(keyFor(pause, "message")).toBeUndefined();
	expect(
		keyFor({ name: "message", kind: "signal" }, "message"),
	).toBeUndefined();
	expect(keyFor(undefined, "approve")).toBeUndefined();
});

test("startedAlready: Start refused CONFLICT once the follow has yielded the flow's started says nothing more; before it, or refused otherwise, it is said", () => {
	const conflict = { data: { code: "CONFLICT" } };
	expect(startedAlready([started(1)], conflict)).toBe(true);
	expect(startedAlready([], conflict)).toBe(false);
	expect(startedAlready([started(1)], { data: { code: "FORBIDDEN" } })).toBe(
		false,
	);
	expect(startedAlready([started(1)], new Error("CONFLICT"))).toBe(false);
});

test("why a flow stopped or ended: STOPPED's sentence for failing, failed and held, a held flow's its follower may resume or not; ENDINGS's for each word it lists, and its end's for one ended from outside; none for another word, a flow running or none", () => {
	const why = (event: FollowEvent) => chatView([started(1), event]).why;
	expect(why(state(2, "failing"))).toBe(STOPPED.failing);
	expect(why(state(2, "failed", { end: "failed" }))).toBe(STOPPED.failed);
	expect(why(state(2, "ended", { end: "ended" }))).toBe(ENDINGS.end);
	expect(why(state(2, "held"))).toBe(STOPPED.held);
	expect(why(state(2, "held", { resume: true }))).toBe(STOPPED.resumable);
	expect(why(wait(2, "message"))).toBeUndefined();
	expect(why(state(2, "completed", { end: "completed" }))).toBeUndefined();
	for (const [word, sentence] of Object.entries(ENDINGS)) {
		const view = chatView([
			started(1),
			state(2, "completed", { word, end: "completed" }),
		]);
		expect(view.state).toBe("completed");
		expect(view.why).toBe(sentence);
	}
	expect(
		chatView([started(1), state(2, "completed", { word: "constructor" })]).why,
	).toBeUndefined();
	expect(chatView([started(1)]).why).toBeUndefined();
});

test("withFrom: an object payload gains where the person is, in place of a from it held; any other payload is sent as written", () => {
	const from = { page: "/chat/:id", entity: "c-1" };
	expect(withFrom({ text: "Hi" }, from)).toEqual({ text: "Hi", from });
	expect(
		withFrom({ text: "Hi", from: { page: "/elsewhere", tools: ["x"] } }, from),
	).toEqual({ text: "Hi", from });
	expect(withFrom({}, from)).toEqual({ from });
	for (const payload of ["Hi", 1, null, [1, 2], true]) {
		expect(withFrom(payload, from)).toEqual(payload);
	}
});

const went = (seq: number, path: unknown, flow = SHIP): FollowEvent =>
	({ type: "navigation", flow, seq, path }) as FollowEvent;

const WAITING: FollowEvent[] = [
	started(1),
	step(2, "configure", "completed"),
	wait(3, "message"),
];

test("a navigation the server read off a fact recorded after the person sent moves the page there; one read off a fact recorded before, or yielded with nothing sent, a reload's history, moves nothing", () => {
	const sent = sentAt(WAITING);
	expect(sent).toEqual({ flows: [SHIP], seq: 3 });
	expect(movedTo(sent, went(6, "/orders/o-1"))).toBe("/orders/o-1");
	expect(movedTo(undefined, went(6, "/orders/o-1"))).toBeUndefined();
	expect(movedTo(sent, went(2, "/orders/o-1"))).toBeUndefined();
	expect(movedTo(sent, went(3, "/orders/o-1"))).toBeUndefined();
	expect(movedTo(sent, went(1, "/x", "Order.ship:o-1#2"))).toBe("/x");
	expect(
		movedTo(
			{ flows: ["Order.ship:o-1#0", SHIP], seq: 3 },
			went(9, "/x", "Order.ship:o-1#0"),
		),
	).toBeUndefined();
});

test("nothing moves while the chat's form has no signal to send, an open wait's or a held flow's resume, since what was recorded may still be arriving; no event but a navigation moves the page, whatever tool it names or words it holds, nor a piece; a navigation to an address not the application's own moves nothing", () => {
	expect(sentAt([])).toBeUndefined();
	expect(sentAt(WAITING.slice(0, 2))).toBeUndefined();
	expect(sentAt([...WAITING, state(4, "failing")])).toBeUndefined();
	expect(sentAt([...WAITING, state(4, "held", { resume: true })])).toEqual({
		flows: [SHIP],
		seq: 4,
	});
	const sent = sentAt(WAITING);
	for (const name of ["get", "open", "/x"]) {
		expect(movedTo(sent, tool(6, name))).toBeUndefined();
	}
	expect(movedTo(sent, said(6, "turn-1-1", "/x"))).toBeUndefined();
	expect(movedTo(sent, message(6, "/x"))).toBeUndefined();
	expect(movedTo(sent, piece("turn-1-1", "/orders/o-1"))).toBeUndefined();
	for (const path of [
		"//evil.example",
		"/\\evil.example",
		"/\t/evil.example",
		"/\n/evil.example",
		"/\r\\evil.example",
		"https://evil.example/",
		"javascript:alert(1)",
		"orders/o-1",
		"",
	]) {
		expect(movedTo(sent, went(6, path))).toBeUndefined();
	}
});

test("a send's mark lasts until the flow next waits: a move recorded after that wait answers no send of this page; a navigation, a wait's end and a hold are no wait", () => {
	const sent = sentAt(WAITING);
	expect(waitsAfter(sent, wait(3, "message"))).toBe(false);
	expect(waitsAfter(sent, step(5, "x", "completed"))).toBe(false);
	expect(waitsAfter(sent, went(5, "/x"))).toBe(false);
	expect(waitsAfter(sent, state(5, "running"))).toBe(false);
	expect(waitsAfter(sent, state(5, "held", { resume: true }))).toBe(false);
	expect(waitsAfter(sent, wait(6, "message"))).toBe(true);
	expect(
		waitsAfter(sent, wait(1, "message", "signal", "Order.ship:o-1#2")),
	).toBe(true);
	expect(waitsAfter(undefined, wait(6, "message"))).toBe(false);
});

test("the chat's navigations: nothing yielded as its follow begins moves it, a history holding a navigation among it; a move after the person sends, once; none after the flow waits again; none once the follow begins again; none after a send the server refused, which leaves an earlier mark as it was", () => {
	const navigating = navigations();
	const history = [
		...WAITING,
		tool(4, "open"),
		went(4, "/orders/o-0"),
		wait(5, "message"),
	];
	navigating.began();
	expect(history.map((event) => navigating.saw(event))).toEqual(
		history.map(() => undefined),
	);
	navigating.sending(history);
	expect(navigating.saw(tool(6, "open"))).toBe(undefined);
	expect(navigating.saw(went(6, "/orders/o-1"))).toBe("/orders/o-1");
	expect(navigating.saw(went(7, "/orders/o-2"))).toBeUndefined();
	navigating.sending(history);
	expect(navigating.saw(wait(9, "message"))).toBeUndefined();
	expect(navigating.saw(went(10, "/orders/o-4"))).toBeUndefined();
	navigating.sending(history);
	navigating.began();
	expect(navigating.saw(went(11, "/orders/o-5"))).toBeUndefined();
	navigating.sending(history)();
	expect(navigating.saw(went(12, "/orders/o-6"))).toBeUndefined();
	navigating.sending(history);
	navigating.sending(history)();
	expect(navigating.saw(went(13, "/orders/o-7"))).toBe("/orders/o-7");
});

test("what the chat answers: a message by the flow's send where it has one, as the conversation's starter's message to its party; by its signal where it has none; every other wait by its signal, with its key", async () => {
	const calls: unknown[] = [];
	const flow = {
		signal: { mutate: async (input: unknown) => calls.push(["signal", input]) },
		send: { mutate: async (input: unknown) => calls.push(["send", input]) },
	};
	const text = { text: "Hi" };
	await answered(flow, "o-1", "message", text, undefined);
	await answered({ signal: flow.signal }, "o-1", "message", text, undefined);
	await answered(flow, "o-1", "approve", { pass: true }, "o-1@4");
	expect(calls).toEqual([
		["send", { id: "o-1", payload: text }],
		["signal", { id: "o-1", name: "message", payload: text }],
		[
			"signal",
			{ id: "o-1", name: "approve", payload: { pass: true }, key: "o-1@4" },
		],
	]);
});

test("an erasure reads as a sentence with its day in the reader's locale, never the server's instant", () => {
	const day = new Date(2026, 0, 31, 12);
	expect(erasedOn("This message", `erased ${day.toISOString()}`)).toBe(
		`This message was erased on ${day.toLocaleDateString()}.`,
	);
});

test("a file's size reads in bytes, then KB, then MB", () => {
	expect([512, 12 * 1024 + 300, 3 * 1024 * 1024].map(sizeOf)).toEqual([
		"512 bytes",
		"12.3 KB",
		"3.0 MB",
	]);
});
