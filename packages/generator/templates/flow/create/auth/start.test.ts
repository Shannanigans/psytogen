import { memoryStore } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { called, TEST_ADDRESS } from "../../../test/callers.ts";
import { admittedRole } from "../../../test/users.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import { NAME } from "./flows/{{flow}}.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";
import { mayCreate, mayFollow } from "./rule.ts";

const FLOW = "{{flow}}";

const START = `${FLOW}Start` as const;
const FOLLOW = `${FLOW}Follow` as const;
const SIGNAL = `${FLOW}Signal` as const;
const LIST = `${FLOW}List` as const;

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

const ROLE = admittedRole((role) =>
	mayCreate({
		source: "trpc",
		address: TEST_ADDRESS,
		user: { id: "user", role },
	}),
);

function signedIn(id = "user", role: string | null = ROLE): Session {
	return { user: { id, role } };
}

beforeEach(() => useFlows(registration.flows));

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
});

describe(`${NAME}'s procedures`, () => {
	test("the start, on an id nothing holds, records the flow once, under its name and at its registered version, with the input given, its caller its starter, and refuses the id again CONFLICT, its caller's or another user's, nothing more written; the list answers the caller's own flows alone; the follow answers its starter and another user as the module's rule does; the signal refuses a name the flow does not list", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const id = `${NAME}:one`;
		const caller = moduleRouter.createCaller(called(signedIn()));
		const other = moduleRouter.createCaller(called(signedIn("other")));
		await caller[START]({ id: "one" });
		for (const again of [caller, other]) {
			await expect(again[START]({ id: "one" })).rejects.toMatchObject({
				code: "CONFLICT",
			});
		}
		const lister = {
			source: "trpc" as const,
			address: TEST_ADDRESS,
			user: { id: "user", role: ROLE },
		};
		expect((await caller[LIST]({})).items.map((item) => item.id)).toEqual(
			mayFollow(lister, { starter: "user:user" }) ? ["one"] : [],
		);
		expect((await other[LIST]({})).items).toEqual([]);
		const facts = await Effect.runPromise(store.load(id));
		expect(facts.map((fact) => fact.payload)).toMatchObject([
			{
				type: "flow_started",
				flow: NAME,
				input: { id: "one" },
				version: registration.flows.find((each) => each.name === NAME)?.version,
				by: "user:user",
			},
		]);
		for (const user of ["user", "other"]) {
			const session = signedIn(user, null);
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
			const calling = {
				source: "trpc" as const,
				address: TEST_ADDRESS,
				user: { id: user, role: null },
			};
			if (mayFollow(calling, { starter: "user:user" })) {
				expect((await followed())[0]).toBe("started");
			} else {
				await expect(followed()).rejects.toMatchObject({ code: "FORBIDDEN" });
			}
		}
		const leave = new AbortController();
		const follower = moduleRouter.createCaller(called(signedIn("user", null)), {
			signal: leave.signal,
		});
		const naming = { id: "one", flow: "Another.flow" };
		const followed = await Promise.race([
			(async () => {
				for await (const { data } of await follower[FOLLOW](naming)) {
					return data.flow;
				}
			})().catch((error: { code?: string }) => error.code),
			new Promise((resolve) => setTimeout(resolve, 1000, "nothing in 1 s")),
		]);
		leave.abort();
		const starter = {
			source: "trpc" as const,
			address: TEST_ADDRESS,
			user: { id: "user", role: null },
		};
		expect(followed).toBe(
			mayFollow(starter, { starter: "user:user" }) ? id : "FORBIDDEN",
		);
		await expect(
			caller[SIGNAL]({ id: "one", name: "not listed", payload: undefined }),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: `no wait "not listed" on ${NAME}; next: name a wait the flow lists in its waits`,
		});
	});
});
