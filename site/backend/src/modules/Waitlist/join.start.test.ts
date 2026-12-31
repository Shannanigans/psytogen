import { memoryStore, type Store, type Write } from "@psytogen/flow";
import { capped, UNCOUNTED, useAddressCaps } from "@psytogen/runtime";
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
import * as limits from "../Journal/limits.ts";

import { NAME } from "./flows/join.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";

const MODULE = "Waitlist";
const FLOW = "join";

const KEY = `${MODULE.slice(0, 1).toLowerCase()}${MODULE.slice(1)}`;

const START = `${FLOW}Start` as const;

const LEAVE = "leave";

const ID = "0123456789abcdef0123456789abcdef";

const ADA = "ada@example.org";

beforeEach(() => useFlows(registration.flows));

beforeEach(() => useAddressCaps(UNCOUNTED));

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
	useAddressCaps(undefined);
});

function watched(): { store: Store; written: Write[] } {
	const inner = memoryStore();
	const written: Write[] = [];
	const store: Store = {
		...inner,
		append: (writes, options) =>
			Effect.map(inner.append(writes, options), (facts) => {
				written.push(...writes);
				return facts;
			}),
	};
	return { store, written };
}

function serve() {
	const app = Fastify();
	app.decorate("sessions", NO_SESSIONS);
	app.register(fastifyTRPCPlugin, {
		prefix: "/trpc",
		trpcOptions: { router: router({ [KEY]: moduleRouter }), createContext },
	});
	return app;
}

const post = (
	app: ReturnType<typeof serve>,
	payload: object,
	from = "127.0.0.1",
	procedure: typeof START | typeof LEAVE = START,
) =>
	app.inject({
		method: "POST",
		url: `/trpc/${KEY}.${procedure}`,
		payload,
		remoteAddress: from,
	});

describe(`${NAME}'s procedures`, () => {
	test("the start, through the server's HTTP adapter, records the flow once, under its name and at its registered version, with the id alone and never the address; the same id sent again, with another address, is answered alike", async () => {
		const { store, written } = watched();
		useFlowStore(store);
		const id = `${NAME}:${ID}`;
		const app = serve();
		try {
			for (const email of [" Ada@Example.org ", "bob@example.org"]) {
				const response = await post(app, { id: ID, email });
				expect(response.statusCode, email).toBe(200);
				expect(response.json(), email).toEqual({
					result: { data: { id, started: true } },
				});
			}
			const facts = await Effect.runPromise(store.load(id));
			expect(facts.map((fact) => fact.payload)).toEqual([
				{
					type: "flow_started",
					flow: NAME,
					input: { id: ID },
					version: registration.flows.find((each) => each.name === NAME)
						?.version,
				},
			]);
			expect(JSON.stringify(written)).not.toContain("@");
		} finally {
			await app.close();
		}
	});

	test("each press to join or to leave is counted once against the caller's address, one count for both, and past the cap every one is refused alike", async () => {
		useFlowStore(capped(memoryStore(), limits));
		useAddressCaps({ ...UNCOUNTED, starts: 2 });
		const app = serve();
		try {
			const refusals = [];
			for (const [from, presses] of [
				["192.0.2.1", [START, START, START]],
				["192.0.2.2", [LEAVE, LEAVE, LEAVE]],
				["192.0.2.3", [START, LEAVE, START]],
				["192.0.2.4", [LEAVE, START, LEAVE]],
			] as const) {
				const statuses = [];
				for (const [n, press] of presses.entries()) {
					const response = await post(
						app,
						press === START
							? { id: `${from.at(-1)}${n}`.repeat(16), email: ADA }
							: { email: ADA },
						from,
						press,
					);
					statuses.push(response.statusCode);
					if (response.statusCode !== 200)
						refusals.push(response.json().error.message);
				}
				expect(statuses, `${from}: ${presses.join(", ")}`).toEqual([
					200, 200, 429,
				]);
			}
			expect(refusals).toHaveLength(4);
			expect(new Set(refusals).size).toBe(1);
		} finally {
			await app.close();
		}
	});

	test("a press under an id already begun writes nothing and is counted as any other press", async () => {
		const { store, written } = watched();
		useFlowStore(capped(store, limits));
		useAddressCaps({ ...UNCOUNTED, starts: 2 });
		const app = serve();
		try {
			const statuses = [];
			for (const email of [
				"bob@example.org",
				"cy@example.org",
				"dee@example.org",
			]) {
				statuses.push(
					(await post(app, { id: ID, email }, "192.0.2.9")).statusCode,
				);
			}
			expect(statuses).toEqual([200, 200, 429]);
			expect(written).toHaveLength(1);
		} finally {
			await app.close();
		}
	});

	test("two presses at once under one id are answered alike and counted as two, the one that lost the race to begin the flow run again", async () => {
		const inner = memoryStore();
		let reads = 0;
		let both: () => void = () => {};
		const met = new Promise<void>((done) => {
			both = done;
		});
		const raced: Store = {
			...inner,
			highest: (id) =>
				Effect.flatMap(inner.highest(id), (seq) => {
					reads += 1;
					if (reads === 2) both();
					return Effect.as(
						Effect.promise(() => met),
						seq,
					);
				}),
		};
		useFlowStore(capped(raced, limits));
		useAddressCaps({ ...UNCOUNTED, starts: 3 });
		const app = serve();
		const from = "192.0.2.21";
		try {
			const pair = await Promise.all([
				post(app, { id: ID, email: ADA }, from),
				post(app, { id: ID, email: ADA }, from),
			]);
			expect(pair.map(({ statusCode }) => statusCode)).toEqual([200, 200]);
			expect(new Set(pair.map(({ body }) => body)).size).toBe(1);
			expect(reads).toBeGreaterThanOrEqual(2);
			const after = [];
			for (const id of ["e", "f"]) {
				after.push(
					(await post(app, { id: id.repeat(32), email: ADA }, from)).statusCode,
				);
			}
			expect(after).toEqual([200, 429]);
		} finally {
			await app.close();
		}
	});

	test("a press is refused 400 by its input's parse, nothing recorded: no address, an empty one, one that is not an address, one of 255 characters, and to join an id that is not 32 hexadecimal digits", async () => {
		const { store, written } = watched();
		useFlowStore(store);
		const app = serve();
		const long = `${"a".repeat(243)}@example.org`;
		try {
			for (const [press, payload] of [
				[START, { id: ID }],
				[START, { id: ID, email: "" }],
				[START, { id: ID, email: "not-an-address" }],
				[START, { id: ID, email: long }],
				[START, { id: "one", email: ADA }],
				[START, { id: `${ID}0`, email: ADA }],
				[START, { id: ID.toUpperCase(), email: ADA }],
				[START, { id: `${ID.slice(0, 31)}~`, email: ADA }],
				[LEAVE, {}],
				[LEAVE, { email: "" }],
				[LEAVE, { email: "not-an-address" }],
				[LEAVE, { email: long }],
			] as const) {
				const response = await post(app, payload, undefined, press);
				expect(response.statusCode, JSON.stringify(payload)).toBe(400);
				expect(response.json().error.data.code).toBe("BAD_REQUEST");
			}
			expect(written).toEqual([]);
			const response = await post(app, { id: ID, email: long.slice(1) });
			expect(response.statusCode).toBe(200);
		} finally {
			await app.close();
		}
	});

	test("the module's router holds the start and the leaving alone: no procedure reads an entity, a table or a flow's journal, and none takes a signal", () => {
		expect(Object.keys(moduleRouter._def.procedures)).toEqual([START, LEAVE]);
	});
});
