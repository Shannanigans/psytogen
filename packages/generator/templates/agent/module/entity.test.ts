import { type Calling, inboxOf, memoryStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, describe, expect, test } from "vitest";
import { called, TEST_ADDRESS } from "../../../test/callers.ts";
import { admittedRole } from "../../../test/users.ts";
import { useFlowStore } from "../../providers/offers/offers.ts";
import { entityId, versions } from "./facts.ts";
import { moduleRouter } from "./router.ts";
import { admits, mayRead, REFUSED } from "./rule.ts";
import { follow as followAgent } from "./services/follow.ts";
import { get as getAgent } from "./services/get.ts";
import { initial } from "./state.ts";

const ROLE = admittedRole((role) =>
	admits({
		source: "trpc",
		address: TEST_ADDRESS,
		user: { id: "user-1", role },
	}),
);

const ID = "support";

const STORED = entityId(ID);

const CONFIGURED = {
	type: "AgentConfigured",
	id: "support",
	persona: "Answers customers.",
	model: "fast",
	tools: ["get"],
	by: "user-1",
};

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

function admin(id = "user-1", role = ROLE): Session {
	return { user: { id, role } };
}

const callerAs = (session: Session, signal?: AbortSignal) =>
	moduleRouter.createCaller(
		called(session),
		signal === undefined ? {} : { signal },
	);

afterEach(() => useFlowStore(undefined));

describe("Agent's get", () => {
	test("refuses a caller with no session", async () => {
		useFlowStore(memoryStore());
		await expect(callerAs(null).get({ id: ID })).rejects.toMatchObject({
			code: "UNAUTHORIZED",
		});
	});

	test("answers the state folded from the agent's facts and its last seq; a fact that no longer parses fails it", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const get = callerAs(admin()).get;
		await expect(get({ id: ID })).resolves.toEqual({ state: initial, seq: 0 });
		await Effect.runPromise(
			store.append([{ entityId: STORED, facts: [CONFIGURED], versions }]),
		);
		await expect(get({ id: ID })).resolves.toMatchObject({
			state: { id: "support", tools: ["get"] },
			seq: 1,
		});
		await Effect.runPromise(
			store.append([
				{ entityId: STORED, facts: [{ type: "AgentRetired" }], versions },
			]),
		);
		await expect(get({ id: ID })).rejects.toThrow(
			"fact 2 of Agent:support, a AgentRetired, does not parse",
		);
	});

	test("the access's: a signed-in user without its role is refused FORBIDDEN, nothing read; under signed-in, any signed-in user is answered", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await Effect.runPromise(
			store.append([{ entityId: STORED, facts: [CONFIGURED], versions }]),
		);
		const other = callerAs(admin("user-2", null)).get({ id: ID });
		if (ROLE === null) {
			await expect(other).resolves.toMatchObject({ seq: 1 });
		} else {
			await expect(other).rejects.toMatchObject({ code: "FORBIDDEN" });
		}
	});
});

describe("Agent's follow", () => {
	test.each([
		{ after: 1 },
		{ after: 0, lastEventId: "1" },
		{ after: 1, lastEventId: "of no form" },
	])(
		"yields each fact after the later of `after` and `lastEventId`, none at or below it, until the caller leaves: %j",
		async (from) => {
			const store = memoryStore();
			useFlowStore(store);
			await Effect.runPromise(
				store.append([{ entityId: STORED, facts: [CONFIGURED], versions }]),
			);
			const leave = new AbortController();
			const events = await callerAs(admin(), leave.signal).follow({
				id: ID,
				...from,
			});
			const seen: { seq: number; kind: string }[] = [];
			const done = (async () => {
				for await (const { data } of events) {
					seen.push(data);
					leave.abort();
				}
			})();
			await Effect.runPromise(
				store.append([{ entityId: STORED, facts: [CONFIGURED], versions }]),
			);
			await done;
			expect(seen).toEqual([{ seq: 2, kind: "AgentConfigured" }]);
		},
	);

	test("the access's: a signed-in user without its role is refused FORBIDDEN, sent no event; under signed-in, any signed-in user is answered", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await Effect.runPromise(
			store.append([{ entityId: STORED, facts: [CONFIGURED], versions }]),
		);
		const leave = new AbortController();
		const seen: { seq: number; kind: string }[] = [];
		const other = (async () => {
			for await (const { data } of await callerAs(
				admin("user-2", null),
				leave.signal,
			).follow({ id: ID, after: 0 })) {
				seen.push(data);
				leave.abort();
			}
		})();
		if (ROLE === null) {
			await other;
			expect(seen).toEqual([{ seq: 1, kind: "AgentConfigured" }]);
		} else {
			await expect(other).rejects.toMatchObject({ code: "FORBIDDEN" });
			expect(seen).toEqual([]);
		}
	});

	test("yields the module's own entity alone: following a bare id, it sends nothing of another module's entity or a flow's inbox of that id", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const leave = new AbortController();
		const events = await callerAs(admin(), leave.signal).follow({
			id: ID,
			after: 0,
		});
		const seen: { seq: number; kind: string }[] = [];
		const done = (async () => {
			for await (const { data } of events) {
				seen.push(data);
				leave.abort();
			}
		})();
		await Effect.runPromise(
			store.append([
				{
					entityId: inboxOf(`Order.triage:${ID}`),
					facts: [
						{
							type: "message_received",
							name: "message",
							payload: {},
							from: "user:user-1",
						},
					],
				},
			]),
		);
		await Effect.runPromise(
			store.append([
				{
					entityId: `Elsewhere:${ID}`,
					facts: [{ type: "ElsewhereCreated", id: ID }],
					versions: { ElsewhereCreated: 1 },
				},
			]),
		);
		await Effect.runPromise(
			store.append([{ entityId: STORED, facts: [CONFIGURED], versions }]),
		);
		await done;
		expect(seen).toEqual([{ seq: 1, kind: "AgentConfigured" }]);
	});
});

describe("Agent's get and follow, the services every offer runs", () => {
	test("each asks the module's rule for its caller before anything is read: one it refuses is refused REFUSED, one it admits answered", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			store.append([{ entityId: STORED, facts: [CONFIGURED], versions }]),
		);
		for (const user of [
			undefined,
			{ id: "user-2", role: null },
			{ id: "user-1", role: ROLE },
		]) {
			const caller: Calling = { source: "mcp", address: TEST_ADDRESS, user };
			const admitted = mayRead(caller, { owner: "user-1" });
			const got = await Effect.runPromise(
				Effect.result(runService(getAgent, { id: ID }, caller, store)),
			);
			const followed = await Effect.runPromise(
				Effect.result(
					runService(followAgent, { id: ID, after: 0 }, caller, store),
				),
			);
			if (admitted) {
				expect(got).toMatchObject({ _tag: "Success", success: { seq: 1 } });
				expect(followed._tag).toBe("Success");
			} else {
				const refused = {
					_tag: "Failure",
					failure: { reason: REFUSED.reason(ID), next: REFUSED.next },
				};
				expect(got).toMatchObject(refused);
				expect(followed).toMatchObject(refused);
			}
		}
	});
});
