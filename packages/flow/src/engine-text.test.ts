import { readdirSync, readFileSync } from "node:fs";
import { Schema, SchemaGetter } from "effect";
import { expect, test } from "vitest";
import {
	ENGINE_TEXT,
	engineEmptied,
	type MarkedFlow,
	placeOf,
	readByMarks,
	turnAfter,
} from "./engine-text.js";
import { personOf } from "./people.js";
import { person, personal } from "./personal.js";
import { ENDS } from "./states.js";
import type { NewFact } from "./store.js";

const NO_FACTS = [
	"ask_refused",
	"inbox_passed",
	"model_answered",
	"psytogen_facts",
	"tool_called",
	"tool_chosen",
	"tool_refused",
	"tool_requested",
	"tool_unavailable",
	"tools_called",
	"tools_chosen",
];

test("every kind of fact the engine writes is on the one list of what holds a person's text", () => {
	const written = readdirSync(import.meta.dirname, { encoding: "utf8" })
		.filter((file) => file.endsWith(".ts") && !file.includes("test."))
		.flatMap((file) => [
			...readFileSync(`${import.meta.dirname}/${file}`, "utf8").matchAll(
				/(?:\btype: |export const [A-Z_]+ = )"([a-z]+_[a-z_]+|delivered|fed|rewound)"/g,
			),
		])
		.map(([, kind]) => kind as string);
	const kinds = new Set([...written, ...Object.keys(ENDS)]);
	expect(kinds.size).toBeGreaterThan(25);
	expect(
		[...kinds]
			.filter(
				(kind) => !NO_FACTS.includes(kind) && !Object.hasOwn(ENGINE_TEXT, kind),
			)
			.sort(),
	).toEqual([]);
});

const { Struct, String: Text } = Schema;
const FLOW: MarkedFlow = {
	name: "Chat.talk",
	input: Struct({ topic: personal(Text), lang: Text }),
	waits: {
		say: { answer: "anyone", payload: Struct({ text: personal(Text) }) },
		file: {
			answer: "anyone",
			payload: Struct({ of: person(Text), name: personal(Text) }),
		},
		plain: { answer: "anyone", payload: Struct({ text: Text }) },
	},
};
const EVA = { flow: "Chat.other", by: "user:eva" };
const at = {
	...placeOf(
		"Chat.main:1",
		FLOW,
		"user:ada",
		new Map([["Chat.other:1", EVA] as const]),
	),
	for: "user:eva",
};
const without = (fact: NewFact, who: string) =>
	engineEmptied(fact, at, (owner) => personOf(owner) === who);

test("each field on the list is emptied for the person whose it is, and for nobody else", () => {
	const mine: ReadonlyArray<readonly [NewFact, object]> = [
		[
			{ type: "flow_started", input: { topic: "T", lang: "en" } },
			{ input: { topic: "", lang: "en" } },
		],
		[
			{ type: "step_completed", refused: { reason: "T", next: "n" } },
			{ refused: { reason: "", next: "" } },
		],
		[{ type: "flow_completed", result: { said: "T" } }, { result: null }],
		[
			{ type: "flow_failed", error: "T", reason: "T", by: "user:bob" },
			{ error: "", reason: "" },
		],
		[
			{ type: "flow_held", reason: "step", error: "T" },
			{ reason: "step", error: "" },
		],
		[{ type: "run_failed", error: "T" }, { error: "" }],
		[{ type: "step_attempted", error: "T" }, { error: "" }],
		[{ type: "step_failed", error: "T" }, { error: "" }],
		[
			{ type: "step_failed", error: "T", failure: { _tag: "T" } },
			{ error: "", failure: null },
		],
		[{ type: "guard_refused", name: "g", reason: "T" }, { reason: "" }],
		[{ type: "cost_corrected", of: 3, reason: "T" }, { reason: "" }],
	];
	const bobs: ReadonlyArray<readonly [NewFact, object]> = [
		[
			{
				type: "message_received",
				name: "say",
				payload: { text: "T" },
				key: "k",
			},
			{ payload: { text: "" }, key: "k" },
		],
		[
			{ type: "wait_ended", name: "x", took: "say", payload: { text: "T" } },
			{ payload: { text: "" } },
		],
		[
			{ type: "step_completed", result: "T", whose: "user:bob" },
			{ result: null },
		],
	];
	const evas: ReadonlyArray<readonly [NewFact, object]> = [
		[
			{
				type: "message_received",
				name: "file",
				payload: { of: "eva", name: "T" },
			},
			{ payload: { of: "eva", name: "" } },
		],
		[
			{
				type: "wait_ended",
				name: "ended:Chat.other:1",
				payload: { ended: "completed", result: "T" },
			},
			{ payload: { ended: "completed", result: null } },
		],
		[
			{
				type: "message_received",
				name: "ended:Chat.other:1",
				payload: { ended: "failed", error: "T" },
			},
			{ payload: { ended: "failed", error: "" } },
		],
	];
	const people = { ada: mine, bob: bobs, eva: evas };
	for (const [who, cases] of Object.entries(people)) {
		for (const [said, expected] of cases) {
			const fact: NewFact = { from: "user:bob", ...said };
			expect(without(fact, who)).toEqual({ ...fact, ...expected });
			for (const other of Object.keys(people)) {
				if (other !== who) expect(without(fact, other)).toBe(fact);
			}
		}
	}
	const opened = {
		call: { name: "refund", input: { note: "T" } },
		for: "user:eva",
		may: ["user:bob"],
		why: "T",
	};
	const unavailable = { type: "tool_unavailable", name: "find", id: "1" };
	const shared: ReadonlyArray<readonly [NewFact, object, ...string[]]> = [
		[
			{
				type: "step_completed",
				result: { ...unavailable, reason: "T", next: "T" },
				whose: "user:bob",
			},
			{ result: { ...unavailable, reason: "", next: "" } },
			"ada",
			"bob",
		],
		[
			{
				type: "step_completed",
				result: { type: "ask_refused", reason: "budget", next: "n" },
				whose: "user:bob",
			},
			{},
		],
		[
			{ type: "request_opened", opened },
			{
				opened: {
					...opened,
					call: { name: "refund", input: null },
					why: "",
				},
			},
			"eva",
		],
		[
			{ type: "request_declined", by: "user:bob", reason: "T" },
			{ reason: "" },
			"eva",
			"bob",
		],
		[
			{ type: "request_withdrawn", by: "user:bob", reason: "T" },
			{ reason: "" },
			"eva",
			"bob",
		],
		[
			{
				type: "service_ran",
				input: "a digest",
				by: "user:bob",
				for: "user:eva",
				result: "T",
			},
			{ result: null },
			"eva",
			"bob",
		],
	];
	for (const [fact, expected, ...whose] of shared) {
		for (const who of ["ada", "bob", "eva"]) {
			expect(without(fact, who)).toEqual(
				whose.includes(who) ? { ...fact, ...expected } : fact,
			);
		}
	}
	const proved = [...Object.values(people).flat(), ...shared];
	expect(new Set(proved.map(([{ type }]) => type))).toEqual(
		new Set(
			Object.keys(ENGINE_TEXT).filter(
				(kind) => typeof ENGINE_TEXT[kind] === "object",
			),
		),
	);
	for (const fact of [
		{ type: "step_completed", result: "T" },
		{
			type: "wait_ended",
			name: "plain",
			payload: { text: "T" },
			from: "user:ada",
		},
	]) {
		expect(without(fact, "ada")).toBe(fact);
	}
});

test("in an always-on agent's journal a refusal is the text of whose turn it is, never the starter's, an ask's instructions that of whom its segment carries, and an answer that names nobody anyone's", () => {
	const place = placeOf("agent:support#2", FLOW, "user:ada", new Map());
	const refused = {
		type: "step_completed",
		refused: { reason: "T", next: "n" },
		instructions: "T",
	};
	const of = (who: string, fact: NewFact) =>
		engineEmptied(
			refused,
			{ ...place, turn: turnAfter(undefined, fact), carried: ["user:eva"] },
			(owner) => personOf(owner) === who,
		);
	const message = { type: "wait_ended", name: "say", payload: { text: "T" } };
	const taken = { ...message, from: "user:bob" };
	expect(of("bob", taken)).toEqual({
		...refused,
		refused: { reason: "", next: "" },
	});
	expect(of("eva", taken)).toEqual({ ...refused, instructions: "" });
	expect(of("ada", taken)).toBe(refused);
	expect(of("ada", message)).toBe(refused);
	const summed = (whose?: string) => ({
		type: "step_completed",
		result: { type: "model_answered", text: "T" },
		...(whose === undefined ? {} : { whose }),
	});
	const forBob = (fact: NewFact, shared: boolean) =>
		engineEmptied(
			fact,
			{ ...place, shared, person: "bob" },
			(owner) => personOf(owner) === "bob",
		);
	expect(forBob(summed(), true)).toEqual({ ...summed(), result: null });
	expect(forBob(summed(), false)).toEqual(summed());
	expect(forBob(summed("user:eva"), true)).toEqual(summed("user:eva"));
	const carrying = {
		type: "flow_started",
		snapshot: { passed: [{ payload: taken }, { payload: refused }] },
	};
	expect(of("bob", carrying)).toEqual(of("bob", taken));
});

test("a message holding nothing, as a retry is, needs no marks read, so a command that sends one leaves no flow due", () => {
	const sent = { type: "message_received", name: "retry" };
	expect(readByMarks({ ...sent, payload: {} })).toBe(false);
	expect(readByMarks({ ...sent, payload: { text: "" } })).toBe(true);
});

test("a payload its wait's schema reads and cannot write back, and does not state whole, is taken whole", () => {
	const oneWay = Text.pipe(
		Schema.decodeTo(Text, {
			decode: SchemaGetter.passthrough(),
			encode: SchemaGetter.forbidden(() => "read only"),
		}),
	);
	const say = { answer: "anyone", payload: Struct({ text: oneWay }) } as const;
	const flow: MarkedFlow = { ...FLOW, waits: { say } };
	const sent = {
		type: "message_received",
		name: "say",
		payload: { text: "T", dropped: "T" },
		from: "user:ada",
	};
	expect(
		engineEmptied(
			sent,
			placeOf("Chat.main:1", flow, "user:bob", new Map()),
			(owner) => personOf(owner) === "ada",
		),
	).toEqual({ ...sent, payload: null });
});
