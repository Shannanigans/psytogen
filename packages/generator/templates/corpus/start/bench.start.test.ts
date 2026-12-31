import { memoryStore } from "@psytogen/flow";
import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import { Effect } from "effect";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { called } from "../../../test/callers.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import {
	createContext,
	NO_SESSIONS,
	router,
} from "../../providers/procedures/trpc.ts";
import { FLOWS, NONE } from "../Journal/limits.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";

const MODULE = "{{Module}}";
const FLOW = "bench";

const NAME = `${MODULE}.${FLOW}` as const;

const KEY = `${MODULE.slice(0, 1).toLowerCase()}${MODULE.slice(1)}`;

const START = `${FLOW}Start` as const;
const FOLLOW = `${FLOW}Follow` as const;
const SIGNAL = `${FLOW}Signal` as const;

const LONGEST = 2 ** 20;

const over = (most: number | typeof NONE, size = 1): number[] =>
	most === NONE || (most + 1) * size > LONGEST ? [] : [most + 1];

const at = (most: number | typeof NONE, size = 1): number =>
	most === NONE ? 1_000 : Math.min(most, Math.floor(LONGEST / size));

const DOCUMENT = JSON.stringify("document-1000000").length + 1;
const QUERY_ENTRY =
	JSON.stringify({ id: "query-1000000", text: "x" }).length + 1;

const QUERYSET = {
	documents: [],
	queries: [
		{
			id: "stock",
			text: "when is stock counted".slice(0, FLOWS[NAME].QUERY),
		},
	].slice(0, FLOWS[NAME].QUERIES),
};

beforeEach(() => useFlows(registration.flows));

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
});

function serve() {
	const app = Fastify();
	app.decorate("sessions", NO_SESSIONS);
	app.register(fastifyTRPCPlugin, {
		prefix: "/trpc",
		trpcOptions: { router: router({ [KEY]: moduleRouter }), createContext },
	});
	return app;
}

describe(`${NAME}'s procedures`, () => {
	test("the start, through the server's HTTP adapter, records the flow once, under its name and at its registered version, with the input given; the follow sends its start; the signal refuses a name the flow does not list", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const id = `${NAME}:one`;
		const app = serve();
		try {
			for (const taken of [false, true]) {
				const response = await app.inject({
					method: "POST",
					url: `/trpc/${KEY}.${START}`,
					payload: { id: "one", ...QUERYSET },
				});
				expect(response.json()).toMatchObject(
					taken
						? {
								error: {
									message:
										"the benchmark one is taken; next: start it under another id",
								},
							}
						: { result: { data: { id, started: true } } },
				);
			}
			const facts = await Effect.runPromise(store.load(id));
			expect(facts.map((fact) => fact.payload)).toEqual([
				{
					type: "flow_started",
					flow: NAME,
					input: { id: "one", ...QUERYSET, scope: { documents: "all" } },
					version: registration.flows.find((each) => each.name === NAME)
						?.version,
				},
			]);
			const caller = moduleRouter.createCaller(called());
			const leave = new AbortController();
			const follower = moduleRouter.createCaller(called(), {
				signal: leave.signal,
			});
			const seen: string[] = [];
			for await (const { data } of await follower[FOLLOW]({ id: "one" })) {
				seen.push(data.type);
				leave.abort();
			}
			expect(seen[0]).toBe("started");
			await expect(
				caller[SIGNAL]({ id: "one", name: "not listed", payload: undefined }),
			).rejects.toMatchObject({
				code: "BAD_REQUEST",
				message: `no wait "not listed" on ${NAME}; next: name a wait the flow lists in its waits`,
			});
		} finally {
			await app.close();
		}
	});

	test("refuses documents, queries and a query's text one over their bounds BAD_REQUEST, recording nothing, and an id no flow may be started at BAD_REQUEST, recording nothing; each at its bound starts; a bound that is NONE refuses none", async () => {
		const { DOCUMENTS, QUERIES, QUERY } = FLOWS[NAME];
		const store = memoryStore();
		useFlowStore(store);
		const start = moduleRouter.createCaller(called())[START];
		const documents = (n: number) =>
			Array.from({ length: n }, (_, i) => `document-${i}`);
		const queries = (n: number, text: string) =>
			Array.from({ length: n }, (_, i) => ({ id: `query-${i}`, text }));
		for (const set of [
			...over(DOCUMENTS, DOCUMENT).map((n) => ({
				documents: documents(n),
				queries: [],
			})),
			...over(QUERIES, QUERY_ENTRY).map((n) => ({
				documents: [],
				queries: queries(n, "x"),
			})),
			...over(QUERY).map((n) => ({
				documents: [],
				queries: queries(1, "x".repeat(n)),
			})),
		]) {
			await expect(start({ id: "one", ...set })).rejects.toMatchObject({
				code: "BAD_REQUEST",
			});
		}
		const misplaced = start({ id: "x/inbox", documents: [], queries: [] });
		await expect(misplaced).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: expect.stringMatching(
				/^the id "x\/inbox" cannot be a flow's: .+; next: start it under an id of another form$/,
			),
		});
		expect(await Effect.runPromise(store.load(`${NAME}:x/inbox`))).toEqual([]);
		expect(await Effect.runPromise(store.load(`${NAME}:one`))).toEqual([]);
		await expect(
			start({
				id: "one",
				documents: documents(at(DOCUMENTS, DOCUMENT)),
				queries: queries(at(QUERIES, QUERY_ENTRY), "").map((query, i) =>
					i === 0 ? { ...query, text: "x".repeat(at(QUERY)) } : query,
				),
			}),
		).resolves.toEqual({ id: `${NAME}:one`, started: true });
	});
});
