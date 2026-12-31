import { expect, test } from "vitest";
import {
	BadFlowId,
	childOf,
	entityOf,
	type FlowId,
	flowIdOf,
	flowIdProblem,
	flowOn,
	inboxOf,
	nextSegment,
	requestAt,
	requestFlow,
	requestName,
	segmentOf,
	segmentsOf,
	shownIn,
	startIdProblem,
	storableText,
	threadOf,
	unstorable,
	unstorableIn,
} from "./id.js";

const PIECES = [
	"a",
	"Order:",
	"#",
	"#1",
	"#2",
	"#02",
	"#17",
	"~",
	"/",
	"/inbox",
	"/thread",
	" ",
	"é",
	"�",
	"😀",
	"\u0000",
	"\ud800",
	"\udbff",
	"\udc00",
	"\udfff",
];

const texts = (seed: number, count: number): ReadonlyArray<string> => {
	let state = seed >>> 0;
	const next = (bound: number): number => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) % bound;
	};
	return Array.from({ length: count }, () =>
		Array.from(
			{ length: next(7) },
			() => PIECES[next(PIECES.length)] as string,
		).join(""),
	);
};

const SAMPLE = texts(1, 20_000);

test("unstorable names the first U+0000 or unpaired surrogate, exactly the text that does not survive UTF-8 as given; storableText leaves none and changes nothing else", () => {
	for (const text of SAMPLE) {
		const held = unstorable(text);
		const survives =
			!text.includes("\u0000") &&
			Buffer.from(text, "utf8").toString("utf8") === text;
		expect(held === undefined, JSON.stringify(text)).toBe(survives);
		expect(held === undefined).toBe(
			!text.includes("\u0000") && text.isWellFormed(),
		);
		const stored = storableText(text);
		expect(unstorable(stored)).toBeUndefined();
		expect(stored.length).toBe(text.length);
		if (held === undefined) expect(stored).toBe(text);
	}
	expect(unstorable("a\ud800\u0000")).toBe("U+0000");
	expect(unstorable("a\udc00b\ud800")).toBe("U+DC00");
	expect(unstorable("😀�")).toBeUndefined();
});

test("flowIdOf takes a text as it is or refuses it naming why, and the grammar built on a flow's id parses back: a segment its first and n, an inbox and a thread refused as a flow's, a child a flow's but never a start's, and an instance's address told by its flow's prefix", () => {
	let taken = 0;
	for (const text of SAMPLE) {
		const id = flowIdOf(text);
		if (id instanceof BadFlowId) {
			expect(id.id).toBe(text);
			expect(flowIdProblem(text)).toBe(id.reason);
			expect(id.message).toContain(id.reason);
			continue;
		}
		taken++;
		expect(id).toBe(text);
		expect(unstorable(id)).toBeUndefined();
		expect(entityOf(flowOn("Shop.order", id), "Shop.order")).toBe(id);
		expect(entityOf(flowOn("Shop.orders", id), "Shop.order")).toBeUndefined();
		const { first, n } = segmentOf(id);
		const following = nextSegment(id);
		expect(segmentOf(following)).toEqual({ first, n: n + 1 });
		expect(segmentsOf(following)).toEqual([...segmentsOf(id), following]);
		expect(segmentsOf(id)).toHaveLength(n);
		expect(segmentsOf(id)[0]).toBe(first);
		expect(flowIdOf(following)).toBe(following);
		expect(flowIdProblem(following)).toBe(
			`it ends #${n + 1}, a segment of a longer conversation`,
		);
		expect((flowIdOf(inboxOf(id)) as BadFlowId).reason).toBe(
			"it ends /inbox, a flow's inbox",
		);
		expect((flowIdOf(threadOf(first)) as BadFlowId).reason).toBe(
			"it ends /thread, a flow's thread",
		);
		const child = childOf(id, 3);
		expect(flowIdOf(child)).toBe(child);
		expect(startIdProblem(child)).toBe(
			flowIdProblem(child) ??
				"it holds ~, which only a step's started child and a fork take",
		);
	}
	expect(taken).toBeGreaterThan(SAMPLE.length / 4);
	expect(taken).toBeLessThan(SAMPLE.length);
});

test("a start from outside takes an id of at most 1,024 UTF-8 bytes; a flow's id, a child's and a segment's, is not bounded here", () => {
	expect(startIdProblem("x".repeat(1024))).toBeUndefined();
	expect(startIdProblem("x".repeat(1025))).toBe(
		"it is 1025 bytes long, and a flow started from outside takes an id of at most 1024",
	);
	expect(startIdProblem("é".repeat(513))).toBe(
		"it is 1026 bytes long, and a flow started from outside takes an id of at most 1024",
	);
	const long = "x".repeat(1024) as FlowId;
	expect(flowIdOf(childOf(nextSegment(long), 12))).toBe(`${long}#2~12`);
});

const deep = (depth: number, bottom: unknown): unknown => {
	let value = bottom;
	for (let at = 0; at < depth; at += 1) value = [value];
	return value;
};

const cyclic = () => {
	let visits = 0;
	const value = {
		text: "t",
		get self(): unknown {
			visits += 1;
			return visits > 3 ? "ended" : value;
		},
	};
	return { value, visits: () => visits };
};

const STORED_AS_GIVEN: ReadonlyArray<readonly [string, unknown]> = [
	["a pair, an emoji", { text: "😀" }],
	["a backslash and u0000, as JSON writes U+0000", { text: "\\u0000" }],
	["U+FFFD itself", "a\ufffdb"],
	["bytes holding 0", { file: new Uint8Array([0, 0xd8]) }],
	["numbers, booleans, null and nothing", [1, true, null, undefined]],
];

const HELD: ReadonlyArray<
	readonly [string, unknown, { readonly at: string; readonly held: string }]
> = [
	["the value itself", "a\u0000b", { at: "", held: "U+0000" }],
	["a field", { text: "x\ud800" }, { at: "text", held: "U+D800" }],
	[
		"an item of a list, the first in order",
		{ rows: [{ id: "ok" }, { id: "a\udc00" }, { id: "\u0000" }] },
		{ at: "rows.1.id", held: "U+DC00" },
	],
	["a key", { "k\u0000": 1 }, { at: "(a key)", held: "U+0000" }],
	[
		"a key under a field",
		{ payload: { "\ud800": "v" } },
		{ at: "payload.(a key)", held: "U+D800" },
	],
	["a map's value", new Map([["k", "v\u0000"]]), { at: "k", held: "U+0000" }],
	["a map's key", new Map([["\udfff", 1]]), { at: "(a key)", held: "U+DFFF" }],
	[
		"a map's key, an object",
		new Map([[{ name: "\u0000" }, 1]]),
		{ at: "(a key).name", held: "U+0000" },
	],
	["a set's member", new Set(["a", "\u0000"]), { at: "1", held: "U+0000" }],
	[
		"100,000 lists deep",
		deep(100_000, "\u0000"),
		{ at: `${"0.".repeat(60)}…`, held: "U+0000" },
	],
];

test("unstorableIn passes what the store holds as given, walking an object met again once, and names where a value holds a character it cannot, a key, a map's, a set's and one 100,000 lists deep among them, a path past 120 characters cut", () => {
	for (const [label, value] of STORED_AS_GIVEN) {
		expect(unstorableIn(value), label).toBeUndefined();
	}
	const holding = cyclic();
	expect(unstorableIn(holding.value), "a value holding itself").toBeUndefined();
	expect(holding.visits(), "a value holding itself").toBe(1);
	for (const [label, value, found] of HELD) {
		expect(unstorableIn(value), label).toEqual(found);
	}
});

test("a request's id holds its flow and its name, the name's % and / written %25 and %2F, so each reads one way", () => {
	for (const [flow, name] of [
		["a/b", "c/d"],
		["Doc.review:Doc:a%2F/x", "turn-1-1/access#2"],
		["f:1", "50%/%2F"],
	] as const) {
		const id = requestAt(flow, name);
		expect(id.slice(id.lastIndexOf("/") + 1)).not.toContain("/");
		expect(requestFlow(id)).toBe(flow);
		expect(requestName(id, flow)).toBe(name);
	}
	expect(requestAt("a/b", "c/d")).toBe("request:a/b/c%2Fd");
	expect(requestName(requestAt("a/b", "c/d"), "a")).toBeUndefined();
	expect(requestFlow("request:a")).toBeUndefined();
	expect(requestFlow("request:a/")).toBeUndefined();
	expect(requestFlow("Order:a/b")).toBeUndefined();
});

test("shownIn cuts each string a value holds that a text names, a key and one JSON escaped among them, the longest first, and leaves every other word", () => {
	const long = "$&x".repeat(1_000);
	const cut = `${long.slice(0, 120)}…`;
	const quoted = `"${"y".repeat(200)}`;
	const own = "w".repeat(200);
	expect(
		shownIn(
			{ id: long, inner: [{ [`${long}!`]: 1 }], quoted, short: "one" },
			`Order ${long}, ${long}!, one, ${JSON.stringify(quoted)}, ${own}`,
		),
	).toBe(
		`Order ${cut}, ${cut}, one, "${JSON.stringify(quoted).slice(1, 121)}…", ${own}`,
	);
	expect(shownIn({ id: "z".repeat(120) }, `Order ${"z".repeat(120)}`)).toBe(
		`Order ${"z".repeat(120)}`,
	);
});
