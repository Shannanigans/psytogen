import {
	type AnyFlow,
	type From,
	type PostgresStore,
	type Store,
	startFlow,
} from "@psytogen/flow";
import { TRPCError } from "@trpc/server";
import { Effect } from "effect";
import { admit } from "./address.ts";

export type CallSession =
	| {
			readonly user: {
				readonly id: string;
				readonly role?: string | null | undefined;
			};
	  }
	| null
	| undefined;

export interface Call<I> {
	readonly input: I;
	readonly ctx?:
		| {
				readonly session?: CallSession;
				readonly ip?: string | undefined;
		  }
		| undefined;
}

let current: Store | undefined;

export function useFlowStore(store: Store | undefined): void {
	current = store;
}

let registered: readonly AnyFlow[] = [];

export function useFlows(list: readonly AnyFlow[] | undefined): void {
	registered = list ?? [];
}

export function registeredFlows(): readonly AnyFlow[] {
	return registered;
}

export function registeredFlow(name: string): AnyFlow {
	const definition = registered.find((each) => each.name === name);
	if (definition === undefined) {
		throw new Error(
			`no flow ${name} is registered: list its module's registration in backend/src/wiring/worker/registrations.ts`,
		);
	}
	return definition;
}

export function flowStore(): Store {
	if (current === undefined) {
		throw new Error("no flow store: the server's worker has not started");
	}
	return current;
}

export type Cut =
	| ReadonlyArray<string>
	| ((store: Store) => Effect.Effect<ReadonlyArray<string>>);

export const STARTS_LOCK = 0x73746172;

function counted(store: PostgresStore, flow: string, by: string) {
	return Effect.map(
		store.sql<{ readonly count: number }>`
			SELECT count(*)::int4 AS count FROM facts f
			WHERE f.kind = 'flow_started' AND f.payload->>'flow' = ${flow}
			AND f.payload->>'by' = ${by}
			AND f.entity_id !~ '#[1-9][0-9]*$' AND position('~' in f.entity_id) = 0
			AND f.recorded_at > clock_timestamp() - interval '1 day'`,
		(rows) => rows[0]?.count ?? 0,
	);
}

export function startedInTheLastDay(
	store: PostgresStore,
	flow: string,
	by: string,
): Promise<number> {
	return Effect.runPromise(counted(store, flow, by));
}

export async function start<I extends { readonly id: string }>(
	flow: string,
	call: Call<I & { readonly from?: From | undefined }>,
	options: {
		readonly cut?: Cut | undefined;
		readonly mostADay?: number | undefined;
	} = {},
): Promise<{ id: string; started: boolean }> {
	admit("starts", call);
	const { from, ...input } = call.input;
	const store = flowStore();
	const id = `${flow}:${call.input.id}`;
	const by = call.ctx?.session?.user.id;
	const { mostADay } = options;
	const record = Effect.gen(function* () {
		const definition = registeredFlow(flow);
		const cut =
			typeof options.cut === "function"
				? yield* options.cut(store)
				: options.cut;
		return yield* startFlow(store, {
			flow: definition,
			id,
			input: input as never,
			...(from === undefined ? {} : { from }),
			...(by === undefined ? {} : { by }),
			...(cut === undefined ? {} : { cut }),
		});
	});
	const within = (postgres: PostgresStore, user: string, most: number) =>
		postgres.sql.withTransaction(
			Effect.gen(function* () {
				yield* postgres.sql`SELECT pg_advisory_xact_lock(${STARTS_LOCK}::int4, hashtext(${`${flow}:${user}`}))`;
				const count = yield* counted(postgres, flow, user);
				return count >= most ? count : yield* record;
			}),
		);
	const started = await Effect.runPromise(
		Effect.result(
			mostADay !== undefined && by !== undefined && "sql" in store
				? Effect.flatMap(counted(store as PostgresStore, flow, by), (count) =>
						count >= mostADay
							? Effect.succeed(count)
							: within(store as PostgresStore, by, mostADay),
					)
				: record,
		),
	);
	if (started._tag === "Success") {
		if (typeof started.success === "boolean") {
			return { id, started: started.success };
		}
		throw new TRPCError({
			code: "TOO_MANY_REQUESTS",
			message: `the caller has started ${started.success} flows of ${flow} in the last day, and its start allows ${mostADay}; next: wait, or raise the cap its start is given: as generated, the flow's MOST_A_DAY in backend/src/modules/Journal/limits.ts`,
		});
	}
	const failure = started.failure;
	if (failure._tag === "BadFlowId") {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: `the id "${failure.id}" cannot be a flow's: ${failure.reason}`,
		});
	}
	throw failure;
}
