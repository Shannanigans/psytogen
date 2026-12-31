import { type Calling, MOST_SEQ, memoryStore } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, describe, expect, test } from "vitest";
import { called, TEST_ADDRESS } from "../../../test/callers.ts";
import { useFlowStore } from "../../providers/offers/offers.ts";
import { entityId, versions } from "./facts.ts";
import { moduleRouter } from "./router.ts";
import { mayRead } from "./rule.ts";
import { sampleFacts } from "./samples.ts";
import { apply, initial } from "./state.ts";

const MODULE = "{{Module}}";

const CREATED = sampleFacts("one", "owner");

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

function signedIn(id: string): Session {
	return { user: { id, role: null } };
}

const calling = (id: string): Calling => ({
	source: "trpc",
	address: TEST_ADDRESS,
	user: { id, role: null },
});

async function followed(
	caller: ReturnType<typeof moduleRouter.createCaller>,
	leave: AbortController,
	count: number,
): Promise<{ seq: number; kind: string }[]> {
	const seen: { seq: number; kind: string }[] = [];
	for await (const { data } of await caller.follow({ id: "one", after: 0 })) {
		seen.push(data);
		if (seen.length === count) leave.abort();
	}
	return seen;
}

afterEach(() => useFlowStore(undefined));

describe(`${MODULE}'s get and follow`, () => {
	test("answer its owner and another user as the module's rule does: the state folded from its facts and its last seq, and each fact after `after`; refused, nothing is read or sent; an `after` past the most a seq holds refused first", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await Effect.runPromise(
			store.append([{ entityId: entityId("one"), facts: CREATED, versions }]),
		);
		for (const user of ["owner", "other"]) {
			const leave = new AbortController();
			const caller = moduleRouter.createCaller(called(signedIn(user)), {
				signal: leave.signal,
			});
			await expect(
				caller.follow({ id: "one", after: MOST_SEQ + 1 }),
			).rejects.toMatchObject({ code: "BAD_REQUEST" });
			if (mayRead(calling(user), { owner: "owner" })) {
				await expect(caller.get({ id: "one" })).resolves.toEqual({
					state: CREATED.reduce(apply, initial),
					seq: CREATED.length,
				});
				expect(await followed(caller, leave, CREATED.length)).toEqual(
					CREATED.map((fact, index) => ({ seq: index + 1, kind: fact.type })),
				);
			} else {
				await expect(caller.get({ id: "one" })).rejects.toMatchObject({
					code: "FORBIDDEN",
				});
				await expect(
					followed(caller, leave, CREATED.length),
				).rejects.toMatchObject({ code: "FORBIDDEN" });
			}
		}
	});

	test("read the module's own entity alone: another module's entity and a flow's inbox of the same bare id are never read", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await Effect.runPromise(
			store.append([
				{ entityId: `Other:one`, facts: CREATED, versions },
				{ entityId: `${MODULE}.flow:one`, facts: CREATED, versions },
			]),
		);
		const caller = moduleRouter.createCaller(called(signedIn("owner")));
		if (mayRead(calling("owner"), { owner: undefined })) {
			await expect(caller.get({ id: "one" })).resolves.toEqual({
				state: initial,
				seq: 0,
			});
		} else {
			await expect(caller.get({ id: "one" })).rejects.toMatchObject({
				code: "FORBIDDEN",
			});
		}
	});

	test("fail as the server's error on a fact of the module's kinds that no longer parses", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await Effect.runPromise(
			store.append([
				{
					entityId: entityId("one"),
					facts: CREATED.slice(0, 1).map((fact) => ({ ...fact, id: 1 })),
					versions,
				},
			]),
		);
		const caller = moduleRouter.createCaller(called(signedIn("owner")));
		await expect(caller.get({ id: "one" })).rejects.toMatchObject({
			code: "INTERNAL_SERVER_ERROR",
		});
	});
});
