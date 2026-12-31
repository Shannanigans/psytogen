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
import { NAME } from "./flows/{{flow}}.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";

const MODULE = "{{Module}}";
const FLOW = "{{flow}}";

const KEY = `${MODULE.slice(0, 1).toLowerCase()}${MODULE.slice(1)}`;

const START = `${FLOW}Start` as const;
const FOLLOW = `${FLOW}Follow` as const;
const SIGNAL = `${FLOW}Signal` as const;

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
	test("the start, through the server's HTTP adapter, on an id nothing holds, records the flow once, under its name and at its registered version, with the input given, and answers the id again 409; the follow sends its start; the signal refuses a name the flow does not list", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const id = `${NAME}:one`;
		const app = serve();
		try {
			for (const status of [200, 409]) {
				const response = await app.inject({
					method: "POST",
					url: `/trpc/${KEY}.${START}`,
					payload: { id: "one" },
				});
				expect(response.statusCode).toBe(status);
			}
			const facts = await Effect.runPromise(store.load(id));
			expect(facts.map((fact) => fact.payload)).toEqual([
				{
					type: "flow_started",
					flow: NAME,
					input: { id: "one" },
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
			const stop = new AbortController();
			const naming = { id: "one", flow: "Another.flow" };
			const followed = await Promise.race([
				(async () => {
					const again = moduleRouter.createCaller(called(), {
						signal: stop.signal,
					});
					for await (const { data } of await again[FOLLOW](naming)) {
						return data.flow;
					}
				})(),
				new Promise((resolve) => setTimeout(resolve, 1000, "nothing in 1 s")),
			]);
			stop.abort();
			expect(followed).toBe(id);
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
});
