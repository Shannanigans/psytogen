import { expect, test } from "vitest";
import type { FactRead, SpanRead } from "../reads.js";
import {
	actWords,
	arrivalsOf,
	barOf,
	barsOf,
	factKey,
	failuresIn,
	GAP,
	listedOf,
	NARROWEST,
	scaleOf,
	stepFrom,
	timelineOf,
	wiresOf,
} from "./instance.js";
import { costLines, creditsWords, spendWords } from "./instances.js";

const at = (s: number) =>
	new Date(Date.UTC(2026, 11, 14, 10, 0, 0) + s * 1000).toISOString();

const fact = (seq: number, s: number): FactRead => ({
	entityId: "Order.fulfil:o1",
	seq,
	kind: "step_started",
	payload: {},
	recordedAt: at(s),
	version: 1,
});

const span = (
	seq: number,
	kind: SpanRead["kind"],
	name: string,
	start: number,
	end?: number,
	error?: string,
	events: SpanRead["events"] = [],
): SpanRead => ({
	id: `s${seq}`,
	seq,
	name: `${kind} ${name}`,
	kind,
	start: at(start),
	...(end === undefined ? {} : { end: at(end) }),
	...(error === undefined ? {} : { status: { error } }),
	attributes: {},
	events,
});

const tried = (seq: number, s: number, attempt: number, error: string) => ({
	name: "step_attempted",
	seq,
	time: at(s),
	attributes: { "psytogen.attempt": attempt, "psytogen.error": error },
});

const FACTS = [fact(10, 0), fact(11, 1), fact(12, 2), fact(13, 3)];

const SPANS = [
	span(1, "flow", "Order.fulfil", -500),
	span(13, "wait", "paid", 3),
	span(10, "step", "pick", -0.4, 1),
	span(11, "step", "pack", 1, 2, "boom"),
	span(12, "step", "ship", 1.5, 2.5),
];

test("an open wait carries the deadline its span records as the engine writes it, an instant in ISO form", () => {
	const paid = {
		...span(13, "wait", "paid", 3),
		attributes: { "psytogen.wait.until": at(60) },
	};
	expect(timelineOf([paid], FACTS)?.bars[0]?.until).toBe(Date.parse(at(60)));
});

test("the page's spans laid out over its first fact to its last by the scale, facts a second apart evenly: the flow's own span the lane, never a bar; a span begun before the page cut at its left; an open one running to the right; one overlapping another in time on a row of its own; none narrower than the narrowest; no more than four rows", () => {
	const line = timelineOf(SPANS, FACTS);
	expect(line?.from).toBe(at(0));
	expect(line?.to).toBe(at(3));
	expect(
		line?.bars.map(
			({ seq, name, kind, attempt, left, width, row, open, cut, error }) => [
				seq,
				name,
				kind,
				attempt,
				Number(left.toFixed(3)),
				Number(width.toFixed(3)),
				row,
				open,
				cut,
				error,
			],
		),
	).toEqual([
		[10, "pick", "step", 1, 0, 0.333, 0, false, true, undefined],
		[11, "pack", "step", 1, 0.333, 0.333, 0, false, false, "boom"],
		[12, "ship", "step", 1, 0.5, 0.333, 1, false, false, undefined],
		[13, "paid", "wait", 1, 0.988, NARROWEST, 0, true, false, undefined],
	]);
	expect(line?.rows).toBe(2);
	expect(line?.ticks.map((t) => [t.seq, Number(t.left.toFixed(3))])).toEqual([
		[10, 0],
		[11, 0.333],
		[12, 0.667],
		[13, 1],
	]);
	expect(line?.breaks).toEqual([]);
	expect(
		timelineOf(
			[
				span(1, "step", "a", 0, 0),
				span(2, "step", "b", 0.03, 0.03),
				span(3, "step", "c", 0.09, 0.09),
			],
			[fact(1, 0), fact(2, 1)],
		)?.bars.map((b) => [b.name, b.row]),
	).toEqual([
		["a", 0],
		["b", 0],
		["c", 0],
	]);
	expect(
		timelineOf(
			Array.from({ length: 6 }, (_, i) => span(i + 1, "step", `b${i}`, 0, 0)),
			[fact(1, 0), fact(2, 100)],
		)?.bars.map((b) => b.row),
	).toEqual([0, 1, 2, 3, 0, 0]);
	expect(timelineOf(SPANS, [])).toBeUndefined();
	expect(timelineOf([], [fact(1, 0)])?.bars).toEqual([]);
});

test("a step's span cut at each attempt its trace records, each failed attempt with its error, none after the last when the step failed, the attempt after them when it completed; the facts the trace marks failures, by an event carrying an error", () => {
	const facts = [0, 1, 2, 3].map((s) => fact(s + 4, s));
	const failed = span(4, "step", "embed", 0, 3, "503", [
		tried(5, 1, 1, "503 a"),
		tried(6, 2, 2, "503 b"),
		tried(7, 3, 3, "503 c"),
	]);
	expect(
		timelineOf([failed], facts)?.bars.map((b) => [
			b.seq,
			b.name,
			b.attempt,
			Number(b.left.toFixed(3)),
			Number(b.width.toFixed(3)),
			b.error,
		]),
	).toEqual([
		[4, "embed", 1, 0, 0.333, "503 a"],
		[5, "embed", 2, 0.333, 0.333, "503 b"],
		[6, "embed", 3, 0.667, 0.333, "503 c"],
	]);
	expect(
		timelineOf(
			[span(4, "step", "embed", 0, 2, undefined, [tried(5, 1, 1, "503")])],
			facts,
		)?.bars.map((b) => [b.seq, b.attempt, b.error]),
	).toEqual([
		[4, 1, "503"],
		[5, 2, undefined],
	]);
	const flow = {
		...span(1, "flow", "Doc.ingest", 0),
		events: [
			{
				name: "run_failed",
				seq: 8,
				time: at(3),
				attributes: { "psytogen.error": "503" },
			},
			{
				name: "flow_resumed",
				seq: 9,
				time: at(3),
				attributes: { "psytogen.signal": 1 },
			},
		],
	};
	expect([...failuresIn([flow, failed])].sort((a, b) => a - b)).toEqual([
		5, 6, 7, 8,
	]);
});

test("] and [ move to the next step or wait on the page and the last before, by the spans' first facts, the flow's span never one, and nothing past either end", () => {
	expect(stepFrom(SPANS, 10, 1)).toBe(11);
	expect(stepFrom(SPANS, 11, -1)).toBe(10);
	expect(stepFrom(SPANS, 12, 1)).toBe(13);
	expect(stepFrom(SPANS, 13, 1)).toBeUndefined();
	expect(stepFrom(SPANS, 10, -1)).toBeUndefined();
});

test("the fact chosen marks the bar of the step or wait it is of, as factPlace names it: the attempt begun at or before it, a step's closing fact its last attempt, a wait's end its wait, a fact of neither none", () => {
	const facts = [0, 1, 2, 3, 4, 5].map((s) => fact(s + 4, s));
	const bars =
		timelineOf(
			[
				span(4, "step", "embed", 0, 3, undefined, [tried(5, 1, 1, "503")]),
				span(7, "wait", "paid", 3, 4),
				span(9, "wait", "paid", 5),
			],
			facts,
		)?.bars ?? [];
	const of = (seq: number, kind: string, payload: Record<string, unknown>) =>
		barOf(bars, { seq, kind, payload });
	expect([
		of(4, "step_started", { step: "embed" }),
		of(5, "step_attempted", { step: "embed" }),
		of(6, "step_completed", { step: "embed" }),
		of(8, "wait_ended", { name: "paid" }),
		of(9, "wait_started", { name: "paid" }),
		of(10, "flow_completed", {}),
	]).toEqual([4, 5, 5, 7, 9, undefined]);
});

test("the inbox on the lane: the lane runs on to a message later than the page's last fact, each message that reached it in the lane's time drawn at its share with its sender, oldest first on two rows in turn, one before the lane not drawn", () => {
	const message = (seq: number, s: number, from?: string): FactRead => ({
		entityId: "Order.fulfil:o1/inbox",
		seq,
		kind: "message_received",
		payload: {
			name: "message",
			payload: {},
			...(from === undefined ? {} : { from }),
		},
		recordedAt: at(s),
		version: 1,
	});
	const inbox = [
		message(9, 4, "user:u-1"),
		message(8, 1.5),
		message(7, 0, "outside:Mail.receive/support"),
		message(6, -0.1, "user:u-2"),
	];
	expect(timelineOf(SPANS, FACTS, at(2))?.to).toBe(at(3));
	const line = timelineOf(SPANS, FACTS, inbox[0]?.recordedAt, inbox);
	if (line === undefined) throw new Error("no lane");
	expect([line.from, line.to]).toEqual([at(0), at(4)]);
	expect(line.bars.find((b) => b.name === "paid")?.open).toBe(true);
	expect(
		arrivalsOf(line, inbox).map((a) => ({
			...a,
			left: Number(a.left.toFixed(3)),
		})),
	).toEqual([
		{
			seq: 7,
			left: 0,
			from: "outside:Mail.receive/support",
			name: "message",
			row: 0,
			end: false,
		},
		{
			seq: 8,
			left: 0.392,
			from: undefined,
			name: "message",
			row: 1,
			end: false,
		},
		{ seq: 9, left: 1, from: "user:u-1", name: "message", row: 0, end: true },
	]);
});

test("the scale: gaps up to GAP drawn to scale, a longer one drawn short on a log of its length and, past twice GAP, broken with its length; moments at one time one place", () => {
	const even = scaleOf([0, 1000, 2000, 2000]);
	expect([0, 500, 1000, 2000].map(even.share)).toEqual([0, 0.25, 0.5, 1]);
	expect(even.breaks).toEqual([]);
	const long = scaleOf([0, GAP, GAP + 60_000]);
	const short = long.share(GAP);
	expect(1 - short).toBeLessThan(15 * short);
	expect(long.breaks).toEqual([{ from: short, to: 1, ms: 60_000 }]);
	expect(scaleOf([0, 2 * GAP]).breaks).toEqual([]);
	expect(scaleOf([0, 2 * GAP + 1]).breaks).toHaveLength(1);
	expect(scaleOf([5]).share(5)).toBe(0);
	expect(scaleOf([0, 1000]).share(-1)).toBe(0);
	expect(scaleOf([0, 1000]).share(2000)).toBe(1);
});

test("a message on the lane is joined to the fact that names it as the signal that ended a wait; a fact naming a message not on the lane, or none, is joined to nothing", () => {
	const ended = (seq: number, signal?: number): FactRead => ({
		...fact(seq, 1),
		kind: "wait_ended",
		payload: signal === undefined ? { name: "paid" } : { name: "paid", signal },
	});
	const arrival = (seq: number) => ({
		seq,
		left: 0.5,
		from: "user:u-1",
		name: "paid",
		row: 0,
		end: false,
	});
	expect(
		wiresOf([ended(5, 2), ended(6, 9), ended(7)], [arrival(2), arrival(3)]),
	).toEqual([{ message: 2, fact: 5 }]);
});

test("an ask's step carries its cost from its span, on its last piece alone, and the lane says it in two lines: the model and its credits, then its tokens, the cached among them; a step with no model carries none", () => {
	const ask = {
		...span(20, "step", "answer", 0, 2),
		attributes: {
			"psytogen.model": "default",
			"psytogen.credits": 0.0007,
			"psytogen.tokens.input": 2210,
			"psytogen.tokens.output": 41,
		},
		events: [tried(21, 1, 1, "the model answered 503")],
	};
	const unpriced = {
		...span(22, "step", "sum", 2, 3),
		attributes: {
			"psytogen.model": "fast",
			"psytogen.tokens.input": 2640,
			"psytogen.tokens.output": 58,
			"psytogen.tokens.cached": 1900,
		},
	};
	const { bars } = barsOf(
		[ask, unpriced, span(23, "step", "plain", 3, 4)],
		(ms) => (ms - Date.parse(at(0))) / 4000,
		Date.parse(at(0)),
	);
	expect(bars.map((b) => [b.name, b.attempt, b.cost])).toEqual([
		["answer", 1, undefined],
		[
			"answer",
			2,
			{ model: "default", credits: 0.0007, input: 2210, output: 41, cached: 0 },
		],
		[
			"sum",
			1,
			{
				model: "fast",
				credits: undefined,
				input: 2640,
				output: 58,
				cached: 1900,
			},
		],
		["plain", 1, undefined],
	]);
	expect(
		bars.flatMap((b) => (b.cost === undefined ? [] : [costLines(b.cost)])),
	).toEqual([
		["default · 0.0007 cr", "2,210 in · 41 out"],
		["fast · unpriced", "2,640 in (1,900 cached) · 58 out"],
	]);
	expect([
		creditsWords(0.0034),
		creditsWords(1.5),
		creditsWords(0.0046, true),
	]).toEqual(["0.0034", "1.50", "0.0046+"]);
	expect(
		spendWords({ credits: 0.0046, input: 13951, output: 339 }, false),
	).toBe("0.0046 cr · 13,951 in · 339 out");
	expect(spendWords({ credits: 0.0046, input: 13951, output: 339 }, true)).toBe(
		"0.0046+ cr · 13,951+ in · 339+ out",
	);
});

test("Facts lists a page as given, each fact keyed by its seq and its journal, the instance's own said journal and a child's by its id cut to its key; an act is said ended where it is the end its lifecycle names and else resumed, never by its kind, who its fact records, none where it records none, and an end's reason", () => {
	const own = fact(3, 0);
	const kid = { ...fact(3, 1), entityId: "Order.fulfil:o1-c2#2" };
	expect(listedOf([own, kid], "Order.fulfil:o1")).toEqual([
		{ fact: own, key: "3:Order.fulfil:o1", own: true, where: "journal" },
		{ fact: kid, key: "3:Order.fulfil:o1-c2#2", own: false, where: "o1-c2#2" },
	]);
	expect(factKey(kid)).not.toBe(factKey(own));
	const act = (seq: number, payload: FactRead["payload"]) => ({
		seq,
		payload,
	});
	expect(
		[
			act(4, { signal: 4, by: "user:u-1" }),
			act(7, { signal: 6 }),
			act(9, {
				error: "ended by user:u-2: duplicate",
				by: "user:u-2",
				reason: "duplicate",
			}),
		].map((a) => actWords(a, 9)),
	).toEqual([
		{ did: "resumed", by: "user:u-1", why: undefined },
		{ did: "resumed", by: undefined, why: undefined },
		{ did: "ended", by: "user:u-2", why: "duplicate" },
	]);
	expect([
		actWords(act(5, { error: "ended: stale", reason: "stale" }), 5),
		actWords(act(5, { signal: 2 }), undefined),
	]).toEqual([
		{ did: "ended", by: undefined, why: "stale" },
		{ did: "resumed", by: undefined, why: undefined },
	]);
});
