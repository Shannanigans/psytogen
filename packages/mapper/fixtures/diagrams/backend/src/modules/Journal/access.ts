import {
	type Fact,
	type Store,
	type StoreError,
	visible,
} from "@psytogen/flow";
import { TRPCError } from "@trpc/server";
import { Effect } from "effect";
import { type Call, registeredFlows } from "./store.ts";

export const ADMIN = "admin";

export type FollowRule = (
	call: Call<unknown>,
	flow: { readonly id: string; readonly by: string | undefined },
) => boolean | Promise<boolean>;

export type ReadRule = (
	call: Call<unknown>,
	entity: { readonly id: string; readonly starters: ReadonlyArray<string> },
) => boolean | Promise<boolean>;

export function startedOrAdmin(
	call: Call<unknown>,
	starters: ReadonlyArray<string | undefined>,
): boolean {
	const user = call.ctx?.session?.user;
	if (user === undefined) return false;
	return user.role === ADMIN || starters.includes(user.id);
}

export const startedBy = (fact: Fact | undefined): string | undefined =>
	fact?.kind === "flow_started" && typeof fact.payload.by === "string"
		? fact.payload.by
		: undefined;

const firstOf = (
	store: Store,
	flowId: string,
): Effect.Effect<Fact | undefined, StoreError> =>
	Effect.map(store.load(flowId, { after: 0, upTo: 1 }), ([first]) => first);

export const starterOf = (
	store: Store,
	flowId: string,
): Effect.Effect<string | undefined, StoreError> =>
	Effect.map(firstOf(store, flowId), startedBy);

const firstOn = (
	facts: ReadonlyArray<Fact>,
	stored: string,
): number | undefined => {
	let least: number | undefined;
	for (const fact of visible(facts)) {
		if (fact.kind !== "step_completed") continue;
		const from: unknown = fact.payload.from;
		if (typeof from !== "object" || from === null) continue;
		const seq: unknown = Object.hasOwn(from, stored)
			? (from as { readonly [key: string]: unknown })[stored]
			: undefined;
		if (typeof seq === "number" && (least === undefined || seq < least)) {
			least = seq;
		}
	}
	return least;
};

export const startersOf = (
	store: Store,
	module: string,
	id: string,
	stored: string,
): Effect.Effect<ReadonlyArray<string>, StoreError> =>
	Effect.map(
		Effect.forEach(
			registeredFlows().filter((each) => each.name.startsWith(`${module}.`)),
			(each) =>
				Effect.map(store.load(`${each.name}:${id}`), (facts) => ({
					name: each.name,
					by: startedBy(facts[0]),
					at: firstOn(facts, stored),
				})),
		),
		(found) => {
			const recorded = found.flatMap(({ name, by, at }) =>
				by === undefined || at === undefined ? [] : [{ name, by, at }],
			);
			recorded.sort((a, b) =>
				a.at !== b.at
					? a.at - b.at
					: a.name < b.name
						? -1
						: a.name > b.name
							? 1
							: 0,
			);
			return [...new Set(recorded.map((each) => each.by))];
		},
	);

export function refused(id: string): TRPCError {
	return new TRPCError({
		code: "FORBIDDEN",
		message: `${id}: the module's rule (its access.ts) does not admit this caller`,
	});
}
