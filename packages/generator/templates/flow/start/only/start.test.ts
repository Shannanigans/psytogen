import { memoryStore, runService, type Store } from "@psytogen/flow";
import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import { Effect } from "effect";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import {
	createContext,
	NO_SESSIONS,
	router,
} from "../../providers/procedures/trpc.ts";
import { NAME } from "./flows/{{flow}}.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";
import { make } from "./services/make.ts";

const MODULE = "{{Module}}";
const FLOW = "{{flow}}";

const KEY = `${MODULE.slice(0, 1).toLowerCase()}${MODULE.slice(1)}`;

const made = (store: Store, id: string) =>
	Effect.runPromise(
		runService(make, { id }, { source: "step", user: undefined }, store),
	);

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

describe(`${NAME}'s start`, () => {
	test("through the server's HTTP adapter, on a record that is there, records the flow once, under its name and at its registered version, with the input given", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await made(store, "one");
		const app = serve();
		try {
			for (let each = 0; each < 2; each += 1) {
				const response = await app.inject({
					method: "POST",
					url: `/trpc/${KEY}.${FLOW}Start`,
					payload: { id: "one" },
				});
				expect(response.statusCode).toBe(200);
			}
			const facts = await Effect.runPromise(store.load(`${NAME}:one`));
			expect(facts.map((fact) => fact.payload)).toEqual([
				{
					type: "flow_started",
					flow: NAME,
					input: { id: "one" },
					version: registration.flows.find((each) => each.name === NAME)
						?.version,
				},
			]);
		} finally {
			await app.close();
		}
	});
});
