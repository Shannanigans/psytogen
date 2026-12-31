import type { Fact, Trace } from "@psytogen/flow";
import { otlpProblems, toOtlp, traceOf, traceProblems } from "@psytogen/flow";
import { describe, expect, test } from "vitest";
import { TRACE_FORMATS, traceText } from "./trace.js";

const T = Date.UTC(2026, 9, 21, 12, 0, 0);
const ID = "Order.fulfil:Order-1";

const fact = (
	seq: number,
	at: number,
	payload: { type: string; [key: string]: unknown },
): Fact => ({
	entityId: ID,
	seq,
	kind: payload.type,
	payload,
	recordedAt: new Date(T + at),
	version: 1,
});

const JOURNAL: ReadonlyArray<Fact> = [
	fact(1, 0, {
		type: "flow_started",
		flow: "Order.fulfil",
		input: {},
		version: "1",
	}),
	fact(2, 3, { type: "step_started", step: "create", worker: "server-1" }),
	fact(3, 9, {
		type: "step_completed",
		step: "create",
		result: null,
		worker: "server-1",
		entities: ["Order-1"],
	}),
	fact(4, 12, { type: "wait_started", name: "pause", until: T + 1012 }),
	fact(5, 1015, { type: "wait_ended", name: "pause" }),
	fact(6, 1018, { type: "flow_completed", result: null }),
];

const END = 6;

const memoryReader = () => {
	const asked: Array<[string, string]> = [];
	const journals = new Map([[ID, JOURNAL]]);
	const read = async (
		databaseUrl: string,
		flowId: string,
	): Promise<Trace | undefined> => {
		asked.push([databaseUrl, flowId]);
		return traceOf(flowId, journals.get(flowId) ?? [], END);
	};
	return { asked, read };
};

const DB_URL = "postgres://u:p@db/x";

describe("traceText", () => {
	test("the formats are otlp and json, otlp first", () => {
		expect(TRACE_FORMATS).toEqual(["otlp", "json"]);
	});

	test("otlp: toOtlp's JSON, two-space, with a newline, passing both checks, the same bytes twice", async () => {
		const { asked, read } = memoryReader();
		const text = await traceText(ID, "otlp", DB_URL, read);
		const trace = traceOf(ID, JOURNAL, END);
		if (trace === undefined) throw new Error("no trace");
		expect(text).toBe(`${JSON.stringify(toOtlp(trace), null, 2)}\n`);
		const doc: unknown = JSON.parse(text ?? "");
		expect(otlpProblems(doc)).toEqual([]);
		expect(traceProblems(doc)).toEqual([]);
		expect(await traceText(ID, "otlp", DB_URL, read)).toBe(text);
		expect(asked).toEqual([
			[DB_URL, ID],
			[DB_URL, ID],
		]);
		expect(trace.spans.map((s) => [s.name, s.id])).toEqual([
			["flow Order.fulfil", "333e5f40ee44b3df"],
			["step create", "d7816a34cf2ea1db"],
			["wait pause", "75a6749440f66702"],
		]);
	});

	test("json: the plain tree, two-space, with a newline, the same bytes twice", async () => {
		const { read } = memoryReader();
		const text = await traceText(ID, "json", DB_URL, read);
		expect(text).toBe(
			`${JSON.stringify(traceOf(ID, JOURNAL, END), null, 2)}\n`,
		);
		expect(JSON.parse(text ?? "").traceId).toBe(
			"b9a0741b3a2aa591e142619590ca06f2",
		);
		expect(await traceText(ID, "json", DB_URL, read)).toBe(text);
	});

	test("an unknown flow: undefined, in either format", async () => {
		const { read } = memoryReader();
		expect(await traceText("Order.fulfil:nope", "otlp", DB_URL, read)).toBe(
			undefined,
		);
		expect(await traceText("Order.fulfil:nope", "json", DB_URL, read)).toBe(
			undefined,
		);
	});
});
