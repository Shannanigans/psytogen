import { expect, test } from "vitest";
import {
	type ConversationStep,
	type ConversationWait,
	conversationOf,
	lastSaidOf,
} from "./conversation.js";
import type { FollowEvent, FollowState } from "./follow.js";

const SHIP = "Order.ship:o-1";

const started = (seq: number, flow = SHIP): FollowEvent => ({
	type: "started",
	flow,
	seq,
});
const step = (
	seq: number,
	name: string,
	state: ConversationStep["state"],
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
	at: FollowState["state"],
	more: { resume?: true; word?: string; end?: FollowState["end"] } = {},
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

const FOLLOW: FollowEvent[] = [
	started(1),
	piece("say", "Ship"),
	piece("say", "ped:"),
	piece("say", " tod"),
	piece("say", "ay."),
	step(2, "create", "running"),
	step(3, "create", "completed"),
	step(4, "say", "running"),
	said(5, "say", "Shipped: today."),
	wait(6, "pause", "timer"),
	state(7, "running"),
	state(8, "completed", { end: "completed" }),
];
const viewOf = (events: readonly FollowEvent[]) => {
	const { state, ...shown } = conversationOf(events);
	return { ...shown, state: state?.state, end: state?.end };
};
const after = (n: number) => viewOf(FOLLOW.slice(0, n));

const agent = (text: string, done = true) => ({ from: "agent", text, done });

test("an agent's words show as their pieces arrive, before any event of their step, and are its words once they land", () => {
	expect(after(3).lines).toEqual([
		{ key: `${SHIP} say …`, flow: SHIP, ...agent("Shipped:", false) },
	]);
	expect(after(5).lines.map(({ text, done }) => [text, done])).toEqual([
		["Shipped: today.", false],
	]);
	expect(after(8).lines.map(({ text, done }) => [text, done])).toEqual([
		["Shipped: today.", false],
	]);
	expect(after(9).lines).toEqual([
		{ key: `${SHIP} 5`, flow: SHIP, ...agent("Shipped: today.") },
	]);
});

test("a flow's steps in the order each first ran, each in the state its last event says: running, done or failed", () => {
	expect(after(6).steps).toEqual([
		{ flow: SHIP, step: "create", state: "running" },
	]);
	expect(after(8).steps.map((s) => [s.step, s.state])).toEqual([
		["create", "completed"],
		["say", "running"],
	]);
	const failing = viewOf([
		started(1),
		step(2, "create", "running"),
		step(3, "create", "completed"),
		step(4, "ship", "running"),
		step(5, "ship", "failed"),
	]);
	expect(failing.steps.map((s) => [s.step, s.state])).toEqual([
		["create", "completed"],
		["ship", "failed"],
	]);
	expect(failing.lines).toEqual([]);
});

test("a wait open until it ends; the end", () => {
	expect(after(10).wait).toEqual({ name: "pause", kind: "timer" });
	expect(after(11).wait).toBeUndefined();
	expect(after(11).state).toBe("running");
	expect(after(12).state).toBe("completed");
});

test("a wait for a signal shows its name until it ends; an event yielded twice is shown once", () => {
	const events = [started(1), wait(2, "message")];
	expect(viewOf(events).wait).toEqual({ name: "message", kind: "signal" });
	const answered = [...events, message(3, "hello"), state(3, "running")];
	const again = [...answered, ...answered];
	expect(viewOf(again).wait).toBeUndefined();
	expect(viewOf(again).lines).toEqual([
		{
			key: `${SHIP} 3`,
			flow: SHIP,
			from: "person",
			text: "hello",
			done: true,
		},
	]);
});

test("each state the server sends, shown once: its wait for waiting, and for failing while the wait is still open, the signal the form sends, its end; a held flow its follower may resume or not; no state or end worked out from any other event", () => {
	const shown = (event: FollowEvent) => {
		const view = viewOf([started(1), event]);
		return [view.state, view.wait?.name, view.answers, view.end];
	};
	expect(shown(step(2, "ship", "failed"))).toEqual([
		undefined,
		undefined,
		undefined,
		undefined,
	]);
	expect(shown(wait(2, "message"))).toEqual([
		"waiting",
		"message",
		"message",
		undefined,
	]);
	expect(shown(state(2, "failing"))).toEqual([
		"failing",
		undefined,
		undefined,
		undefined,
	]);
	expect(
		shown({ ...wait(2, "message"), state: "failing" } as FollowEvent),
	).toEqual(["failing", "message", "message", undefined]);
	expect(shown(state(2, "held"))).toEqual([
		"held",
		undefined,
		undefined,
		undefined,
	]);
	expect(shown(state(2, "held", { resume: true }))).toEqual([
		"held",
		undefined,
		"retry",
		undefined,
	]);
	expect(shown(state(2, "failed", { end: "failed" }))).toEqual([
		"failed",
		undefined,
		undefined,
		"failed",
	]);
	expect(shown(state(2, "completed", { end: "completed" }))).toEqual([
		"completed",
		undefined,
		undefined,
		"completed",
	]);
});

test("a conversation shows its lines in seq order: what the person sent, what the agent said, each tool and whether it ran", () => {
	const view = viewOf([
		started(1),
		step(2, "configure", "completed"),
		wait(3, "message"),
		message(4, "Where is my order?"),
		state(4, "running"),
		said(6, "turn-1-1", "Let me look that up."),
		tool(8, "lookup"),
		piece("turn-1-2", "Let me "),
		piece("turn-1-2", "open it."),
		said(10, "turn-1-2", "Let me open it."),
		tool(10, "open", false),
		said(12, "turn-1-3", "It ships today."),
		wait(13, "message"),
	]);
	expect(view.lines.map(({ from, text, done }) => [from, text, done])).toEqual([
		["person", "Where is my order?", true],
		["agent", "Let me look that up.", true],
		["tool", "lookup", true],
		["agent", "Let me open it.", true],
		["tool", "open", false],
		["agent", "It ships today.", true],
	]);
	expect(new Set(view.lines.map((line) => line.key)).size).toBe(
		view.lines.length,
	);
	expect(view.wait).toEqual({ name: "message", kind: "signal" });
});

test("a thread across two segments shows each line once, by flow and seq; the open wait and the end the last segment's", () => {
	const next = `${SHIP}#2`;
	const first: FollowEvent[] = [
		started(1),
		wait(2, "message"),
		message(3, "hi"),
		state(3, "running"),
		piece("reply", "Hello."),
		step(4, "reply", "running"),
		said(5, "reply", "Hello."),
		step(6, "close", "running"),
		step(7, "close", "completed"),
		state(8, "closed", { end: "closed" }),
	];
	const second: FollowEvent[] = [
		started(1, next),
		wait(2, "message", "signal", next),
		message(3, "again", next),
		state(3, "running", {}, next),
		piece("reply", "Hello ", next),
		piece("reply", "again.", next),
		step(4, "reply", "running", next),
	];
	const view = viewOf([...first, ...second, ...second.slice(0, 4)]);
	expect(
		view.lines.map(({ flow, from, text, done }) => [
			flow === SHIP ? 1 : 2,
			from,
			text,
			done,
		]),
	).toEqual([
		[1, "person", "hi", true],
		[1, "agent", "Hello.", true],
		[2, "person", "again", true],
		[2, "agent", "Hello again.", false],
	]);
	expect([view.state, view.end]).toEqual(["running", undefined]);
	expect([viewOf(first).state, viewOf(first).end]).toEqual([
		"closed",
		"closed",
	]);
	const waiting = viewOf([
		...first,
		...second,
		said(5, "reply", "Hello again.", next),
		wait(6, "message", "signal", next),
	]);
	expect(waiting.wait).toEqual({ name: "message", kind: "signal" });
	expect(waiting.lines.at(-1)?.done).toBe(true);
});

test("an agent's pieces of a step that ended in a tool's call and no words are dropped once the step is done", () => {
	const view = viewOf([
		started(1),
		piece("turn-1-1", "thinking"),
		step(2, "turn-1-1", "running"),
		step(3, "turn-1-1", "completed"),
		tool(5, "lookup"),
	]);
	expect(view.lines.map(({ from, text }) => [from, text])).toEqual([
		["tool", "lookup"],
	]);
});

test("a guard's pause carries its reason and a key of its flow and its wait's seq, whatever seq its state was sent at, a second pause of the same guard another key, a segment's pause its own; a wait for a signal and a held flow carry none", () => {
	const messaged = [started(1), wait(2, "message")];
	expect(viewOf(messaged).wait).toEqual({ name: "message", kind: "signal" });
	const paused = [
		...messaged,
		state(3, "running"),
		wait(4, "approve", "guard", SHIP, "delegate to helper: a task"),
	];
	expect(viewOf(paused).wait).toEqual({
		name: "approve",
		kind: "guard",
		reason: "delegate to helper: a task",
		key: `${SHIP}@4`,
	});
	const again = [
		...paused,
		state(5, "running"),
		wait(6, "approve", "guard", SHIP, "b"),
	];
	expect(viewOf(again).wait?.key).toBe(`${SHIP}@6`);
	const later: FollowEvent = {
		type: "state",
		flow: SHIP,
		seq: 9,
		state: "waiting",
		wait: { name: "approve", kind: "guard", reason: "b", seq: 6 },
	};
	expect(viewOf([...again, later]).wait?.key).toBe(`${SHIP}@6`);
	const next = "Order.ship:o-1#2";
	const segment = [
		...again,
		started(1, next),
		wait(4, "approve", "guard", next),
	];
	expect(viewOf(segment).wait?.key).toBe(`${next}@4`);
	expect(
		viewOf([...segment, state(5, "held", { resume: true }, next)]).wait,
	).toBeUndefined();
});

const went = (seq: number, path: string, flow = SHIP): FollowEvent => ({
	type: "navigation",
	flow,
	seq,
	path,
});

const WAITING: FollowEvent[] = [
	started(1),
	step(2, "configure", "completed"),
	wait(3, "message"),
];

test("a navigation shows nothing: the view of a follow is the same with it or without it", () => {
	expect(viewOf([...WAITING, went(4, "/orders/o-1")])).toEqual(viewOf(WAITING));
});

test("a person's message shows the files it names by kind and size, never a name; a file a later step sent erased shows erased", () => {
	const png = { sha256: "a".repeat(64), mediaType: "image/png", size: 4 };
	const pdf = { sha256: "b".repeat(64), mediaType: "application/pdf", size: 9 };
	const view = conversationOf([
		{ type: "message", flow: SHIP, seq: 2, text: "See?", files: [png, pdf] },
		{ type: "erased", flow: SHIP, seq: 3, files: [pdf.sha256] },
		{ type: "message", flow: SHIP, seq: 4, text: "And?" },
	]);
	expect(view.lines.map(({ text, files }) => ({ text, files }))).toEqual([
		{
			text: "See?",
			files: [
				{ ...png, erased: false },
				{ ...pdf, erased: true },
			],
		},
		{ text: "And?", files: undefined },
	]);
});

test("an erased message is a line in its place, and the last words said; an erased answer is said on its step alone", () => {
	const erased = "erased 2026-01-31T09:00:00.000Z";
	const events: FollowEvent[] = [
		started(1),
		{ type: "message", flow: SHIP, seq: 2, text: "", erased },
		{
			type: "step",
			flow: SHIP,
			seq: 3,
			step: "turn-1",
			state: "completed",
			erased,
		},
	];
	const { lines, steps } = conversationOf(events);
	expect(lines).toMatchObject([{ from: "person", text: "", erased }]);
	expect(steps).toMatchObject([{ step: "turn-1", state: "completed", erased }]);
	expect(lastSaidOf(events)).toEqual({ from: "person", text: "", erased });
	expect(
		conversationOf([started(1), message(2, "")]).lines[0],
	).not.toHaveProperty("erased");
});
