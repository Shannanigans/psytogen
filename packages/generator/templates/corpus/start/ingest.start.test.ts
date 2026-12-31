import { memoryStore } from "@psytogen/flow";
import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import { Effect, Schema } from "effect";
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
import { entityId } from "./facts.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";
import { add, TAKEN } from "./services/add.ts";

const MODULE = "{{Module}}";
const FLOW = "ingest";

const NAME = `${MODULE}.${FLOW}` as const;

const KEY = `${MODULE.slice(0, 1).toLowerCase()}${MODULE.slice(1)}`;

const START = `${FLOW}Start` as const;
const FOLLOW = `${FLOW}Follow` as const;
const SIGNAL = `${FLOW}Signal` as const;

const LONGEST = 2 ** 20;

const over = (most: number | typeof NONE): number[] =>
	most === NONE || most >= LONGEST ? [] : [most + 1];

const at = (most: number | typeof NONE): number =>
	most === NONE ? 1_000 : Math.min(most, LONGEST);

const DOCUMENT = {
	title: "One".slice(0, FLOWS[NAME].TITLE),
	text: "a refund is issued within fourteen days".slice(0, FLOWS[NAME].TEXT),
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
	test("the start, through the server's HTTP adapter, adds the document and begins the flow once, under its name and at its registered version, holding the document's id; a second start of the id is refused, nothing more recorded; the follow sends its start; the signal refuses a name the flow does not list", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const id = `${NAME}:one`;
		const app = serve();
		try {
			const start = () =>
				app.inject({
					method: "POST",
					url: `/trpc/${KEY}.${START}`,
					payload: { id: "one", ...DOCUMENT },
				});
			expect((await start()).json()).toEqual({
				result: { data: { id: "one" } },
			});
			const again = await start();
			expect(again.statusCode).toBe(409);
			expect(again.json().error.message).toBe(
				`${TAKEN.reason("one")}; next: ${TAKEN.next}`,
			);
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
			const document = await Effect.runPromise(store.load(entityId("one")));
			expect(document.map((fact) => fact.payload)).toMatchObject([
				{ type: `${MODULE}Received`, id: "one", ...DOCUMENT },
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

	test("refuses a title and a text one character over their bounds BAD_REQUEST, recording nothing; each at its bound starts; a bound that is NONE refuses none", async () => {
		const { TITLE, TEXT } = FLOWS[NAME];
		const store = memoryStore();
		useFlowStore(store);
		const start = moduleRouter.createCaller(called())[START];
		for (const document of [
			...over(TITLE).map((n) => ({
				title: "t".repeat(n),
				text: DOCUMENT.text,
			})),
			...over(TEXT).map((n) => ({
				title: DOCUMENT.title,
				text: "x".repeat(n),
			})),
		]) {
			await expect(start({ id: "one", ...document })).rejects.toMatchObject({
				code: "BAD_REQUEST",
			});
		}
		expect(await Effect.runPromise(store.load(`${NAME}:one`))).toEqual([]);
		await expect(
			start({
				id: "one",
				title: "t".repeat(at(TITLE)),
				text: "x".repeat(at(TEXT)),
			}),
		).resolves.toEqual({ id: "one" });
	});

	test("the service add's schema, which every other offer of it decodes by, bounds the title and the text as the start does, counting code points: one over a bound refused by both; each at its bound in characters two UTF-16 units long taken by both; a bound that is NONE refuses none", async () => {
		const { TITLE, TEXT } = FLOWS[NAME];
		const store = memoryStore();
		useFlowStore(store);
		const start = moduleRouter.createCaller(called())[START];
		const decodes = async (input: unknown) => {
			const decoded = Schema.decodeUnknownResult(add.input)(input);
			const validated = await add.input["~standard"].validate(input);
			expect(validated.issues === undefined).toBe(decoded._tag === "Success");
			return decoded._tag === "Success";
		};
		for (const document of [
			...over(TITLE).map((n) => ({
				title: "t".repeat(n),
				text: DOCUMENT.text,
			})),
			...over(TEXT).map((n) => ({
				title: DOCUMENT.title,
				text: "x".repeat(n),
			})),
		]) {
			expect(await decodes({ id: "over", ...document })).toBe(false);
			await expect(start({ id: "over", ...document })).rejects.toMatchObject({
				code: "BAD_REQUEST",
			});
		}
		const astral = (n: number) => "\u{1D11E}".repeat(Math.min(n, LONGEST / 2));
		const atBounds = {
			id: "astral",
			title: astral(at(TITLE)),
			text: astral(at(TEXT)),
		};
		expect(await decodes(atBounds)).toBe(true);
		await expect(start(atBounds)).resolves.toEqual({ id: "astral" });
	});

	test("an id no flow may be started at is refused BAD_REQUEST, saying why and to add the document under an id of another form, nothing recorded", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const start = moduleRouter.createCaller(called())[START];
		await expect(start({ id: "x/inbox", ...DOCUMENT })).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: expect.stringMatching(
				/^the id "x\/inbox" cannot be a flow's: .+; next: add the document under an id of another form$/,
			),
		});
		expect(await Effect.runPromise(store.load(entityId("x/inbox")))).toEqual(
			[],
		);
		expect(await Effect.runPromise(store.load(`${NAME}:x/inbox`))).toEqual([]);
	});
});
