import {
	type PostgresStore,
	postgresStore,
	startedInTheLastDay,
} from "@psytogen/flow";
import { capped } from "@psytogen/runtime";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { registration } from "../../src/modules/{{Module}}/registration.ts";
import { moduleRouter } from "../../src/modules/{{Module}}/router.ts";
import * as limits from "../../src/modules/Journal/limits.ts";
import { useFlowStore, useFlows } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { called } from "../../test/callers.ts";
import { withTestDatabase } from "../database.ts";

const MODULE = "{{Module}}";

const capOf = (flow: "ingest" | "answer" | "bench") =>
	limits.FLOWS[`${MODULE}.${flow}` as const].MOST_A_DAY;

const takenOf = (flow: "ingest" | "answer" | "bench", id: string) =>
	flow === "ingest" ? { id } : { id: `${MODULE}.${flow}:${id}`, started: true };

const CAPS: readonly {
	flow: "ingest" | "answer" | "bench";
	cap: number | undefined;
	input: object;
}[] = [
	{
		flow: "ingest",
		cap: capOf("ingest"),
		input: {
			title: "One".slice(0, limits.FLOWS[`${MODULE}.ingest`].TITLE),
			text: "a refund".slice(0, limits.FLOWS[`${MODULE}.ingest`].TEXT),
		},
	},
	{
		flow: "answer",
		cap: capOf("answer"),
		input: {
			question: "when is a refund issued".slice(
				0,
				limits.FLOWS[`${MODULE}.answer`].QUESTION,
			),
		},
	},
	{ flow: "bench", cap: capOf("bench"), input: { documents: [], queries: [] } },
];

const AT_ONCE = 16;

const copied = (
	store: PostgresStore,
	from: string,
	ids: ReadonlyArray<string>,
) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const [start] = yield* store.load(from, { upTo: 1 });
			if (start === undefined) throw new Error(`${from} was never started`);
			yield* store.append(
				ids.map((id) => ({ entityId: id, facts: [start.payload], after: 0 })),
			);
		}),
	);

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

function signedIn(id: string): Session {
	return { user: { id, role: ADMIN } };
}

type Start = (input: { id: string }) => Promise<unknown>;

function startAs(user: string, flow: string): Start {
	const caller = moduleRouter.createCaller(
		called(signedIn(user)),
	) as unknown as Record<string, Start>;
	const start = caller[`${flow}Start`];
	if (start === undefined) throw new Error(`no procedure ${flow}Start`);
	return start;
}

describe(`${MODULE}'s starts on Postgres`, () => {
	test("a user's start past each flow's count of a day is refused, nothing written; another user's is taken", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* Effect.promise(async () => {
							useFlowStore(capped(store, limits));
							useFlows(registration.flows);
							try {
								for (const { flow, cap, input } of CAPS) {
									const name = `${MODULE}.${flow}`;
									const most =
										cap === limits.NONE ? limits.NONE : Math.ceil(cap);
									const ada = startAs("ada", flow);
									const through =
										most === limits.NONE
											? [1, 2, 3]
											: most > 1
												? [1, most]
												: [1];
									for (const i of through) {
										if (most !== limits.NONE && i > most) break;
										if (most !== limits.NONE && i === most && most > 2) {
											await copied(
												store,
												`${name}:s-1`,
												Array.from(
													{ length: most - 2 },
													(_, i) => `${name}:s-${i + 2}`,
												),
											);
										}
										expect(await ada({ id: `s-${i}`, ...input })).toEqual(
											takenOf(flow, `s-${i}`),
										);
									}
									if (most === limits.NONE) {
										expect(await ada({ id: "over", ...input })).toEqual(
											takenOf(flow, "over"),
										);
									} else {
										await expect(
											ada({ id: "over", ...input }),
										).rejects.toMatchObject({
											code: "TOO_MANY_REQUESTS",
											message: `you have started this ${most} times in the last day, the most a person may; next: try again in a day`,
										});
										expect(
											await Effect.runPromise(store.load(`${name}:over`)),
										).toEqual([]);
										if (cap === 0) {
											await expect(
												startAs("grace", flow)({ id: "over", ...input }),
											).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
										} else {
											expect(
												await startAs("grace", flow)({ id: "over", ...input }),
											).toEqual(takenOf(flow, "over"));
										}
									}
								}
							} finally {
								useFlowStore(undefined);
								useFlows(undefined);
							}
						});
					}),
				),
			),
		);
	});

	test("starts of a flow a user sends at once are taken up to its count and no further", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* Effect.promise(async () => {
							useFlowStore(capped(store, limits));
							useFlows(registration.flows);
							try {
								for (const { flow, cap, input } of CAPS) {
									const name = `${MODULE}.${flow}`;
									const most =
										cap === limits.NONE ? limits.NONE : Math.ceil(cap);
									const ada = startAs("ada", flow);
									const room =
										most === limits.NONE ? AT_ONCE : Math.min(2, most);
									if (most !== limits.NONE && most > room) {
										expect(await ada({ id: "s-1", ...input })).toEqual(
											takenOf(flow, "s-1"),
										);
										await copied(
											store,
											`${name}:s-1`,
											Array.from(
												{ length: most - room - 1 },
												(_, i) => `${name}:s-${i + 2}`,
											),
										);
									}
									const sent = await Promise.allSettled(
										Array.from({ length: AT_ONCE }, (_, i) =>
											ada({ id: `b-${i}`, ...input }),
										),
									);
									const refused = sent.filter(
										(one) => one.status === "rejected",
									);
									expect(sent.length - refused.length).toBe(room);
									for (const one of refused) {
										expect(one.reason).toMatchObject({
											code: "TOO_MANY_REQUESTS",
										});
									}
									if (most !== limits.NONE) {
										expect(
											await Effect.runPromise(
												startedInTheLastDay(store, name, "user:ada"),
											),
										).toBe(most);
									}
								}
							} finally {
								useFlowStore(undefined);
								useFlows(undefined);
							}
						});
					}),
				),
			),
		);
	});
});
