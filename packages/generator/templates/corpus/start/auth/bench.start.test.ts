import { memoryStore } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { called, TEST_ADDRESS } from "../../../test/callers.ts";
import { admittedRole } from "../../../test/users.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import { ADMIN } from "../../providers/procedures/roles.ts";
import { FLOWS, NONE } from "../Journal/limits.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";
import { mayFollow, mayRead } from "./rule.ts";
import { scopeOf } from "./scope.ts";

const MODULE = "{{Module}}";
const FLOW = "bench";

const NAME = `${MODULE}.${FLOW}` as const;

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

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

const callingAs = (id: string, role: string | null) => ({
	source: "trpc" as const,
	address: TEST_ADDRESS,
	user: { id, role },
});

const reach = (role: string | null) =>
	scopeOf(mayRead, callingAs("user", role), { agent: false });

const STARTER = admittedRole((role) => reach(role).documents !== "none");

function signedIn(id = "user", role: string | null = null): Session {
	return { user: { id, role } };
}

beforeEach(() => useFlows(registration.flows));

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
});

describe(`${NAME}'s procedures`, () => {
	test("the start records the flow once, under its name and at its registered version, with the input given and the documents the read rule admits its starter to; the follow answers its starter and another user as the module's rule does; the signal refuses a name the flow does not list", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const id = `${NAME}:one`;
		const caller = moduleRouter.createCaller(called(signedIn("user", STARTER)));
		await expect(caller[START]({ id: "one", ...QUERYSET })).resolves.toEqual({
			id,
			started: true,
		});
		for (const user of ["user", "other"]) {
			const again = moduleRouter.createCaller(called(signedIn(user, STARTER)));
			await expect(
				again[START]({ id: "one", ...QUERYSET }),
				user,
			).rejects.toMatchObject({
				code: "CONFLICT",
				message: "the benchmark one is taken; next: start it under another id",
			});
		}
		await expect(caller[`${FLOW}List`]({})).resolves.toMatchObject({
			items: [{ id: "one" }],
		});
		const facts = await Effect.runPromise(store.load(id));
		expect(facts.map((fact) => fact.payload)).toMatchObject([
			{
				type: "flow_started",
				flow: NAME,
				input: { id: "one", ...QUERYSET, scope: reach(STARTER) },
				version: registration.flows.find((each) => each.name === NAME)?.version,
			},
		]);
		for (const user of ["user", "other"]) {
			const session = signedIn(user);
			const leave = new AbortController();
			const follower = moduleRouter.createCaller(called(session), {
				signal: leave.signal,
			});
			const followed = async () => {
				const seen: string[] = [];
				for await (const { data } of await follower[FOLLOW]({ id: "one" })) {
					seen.push(data.type);
					leave.abort();
				}
				return seen;
			};
			if (mayFollow(callingAs(user, null), { starter: "user:user" })) {
				expect((await followed())[0]).toBe("started");
			} else {
				await expect(followed()).rejects.toMatchObject({ code: "FORBIDDEN" });
			}
		}
		await expect(
			caller[SIGNAL]({ id: "one", name: "not listed", payload: undefined }),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: `no wait "not listed" on ${NAME}; next: name a wait the flow lists in its waits`,
		});
	});

	test("refuses documents, queries and a query's text one over their bounds BAD_REQUEST, recording nothing, and an id no flow may be started at BAD_REQUEST, recording nothing; each at its bound starts; a bound that is NONE refuses none", async () => {
		const { DOCUMENTS, QUERIES, QUERY } = FLOWS[NAME];
		const store = memoryStore();
		useFlowStore(store);
		const start = moduleRouter.createCaller(called(signedIn("user", ADMIN)))[
			START
		];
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
