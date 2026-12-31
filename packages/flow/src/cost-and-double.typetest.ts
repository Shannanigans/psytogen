import { Effect, Schema } from "effect";
import { AT } from "../test/fixtures/callers.ts";
import { CallerRead, type Calling, JournalStore, Writes } from "./door.js";
import type { StepCost } from "./flow.js";
import { memoryStore } from "./memory.js";
import {
	gateway,
	replaceGateway,
	repository,
	runService,
	service,
	spend,
} from "./service.js";
import type { StaleWrite, StoreError } from "./store.js";
import type { Refusal } from "./tool.js";

const COST: StepCost = {
	model: "m",
	reason: "a call",
	answered: "m",
	input: 1,
	output: 0,
};

const embed = gateway(
	(query: string) => Effect.succeed({ vector: [query.length], usage: 1 }),
	{ sends: false, reaches: "an embedding model" },
);

export const paid = service({
	name: "paid",
	description: "Embeds a query and reports its cost.",
	input: Schema.Struct({ query: Schema.String }),
	run: ({ query }) =>
		Effect.gen(function* () {
			const { vector } = yield* embed(query);
			yield* spend(COST);
			return vector;
		}),
});

export const spendsItself = gateway(
	// @ts-expect-error a gateway needs nothing a surface provides
	(query: string) => spend({ ...COST, reason: query }),
	{ sends: false, reaches: "an embedding model" },
);

// @ts-expect-error a repository function may require the store and the unit of work alone
export const spendsOnData = repository((id: string) =>
	spend({ ...COST, reason: id }),
);

export const forgetsTheCost = Effect.runPromise(
	// @ts-expect-error an offer that gives a spending service no place to report its cost does not compile
	paid
		.run({ query: "q" })
		.pipe(
			Effect.provideService(
				CallerRead,
				Effect.succeed({ source: "http", address: AT, user: undefined }),
			),
			Effect.provideService(JournalStore, memoryStore()),
			Effect.provideService(Writes, { stage: () => undefined }),
		),
);

export const misshapen = Effect.void.pipe(
	// @ts-expect-error a double answers what its gateway answers
	replaceGateway(embed, (query: string) => Effect.succeed(query)),
);

const calling: Calling = { source: "trpc", address: AT, user: { id: "ada" } };
export const ran: Effect.Effect<
	ReadonlyArray<number>,
	Refusal | StaleWrite | StoreError
> = runService(paid, { query: "q" }, calling, memoryStore());

export const doubled: Effect.Effect<
	ReadonlyArray<number>,
	Refusal | StaleWrite | StoreError
> = ran.pipe(
	replaceGateway(embed, (query) =>
		Effect.succeed({ vector: [query.length * 2], usage: 0 }),
	),
);
