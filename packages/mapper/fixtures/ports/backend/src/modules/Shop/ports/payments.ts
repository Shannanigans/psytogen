import { port } from "@psytogen/flow";
import { Effect } from "effect";

export interface Payments {
	readonly charge: (cents: number) => Effect.Effect<string>;
}

const contract = (adapter: Payments) =>
	Effect.gen(function* () {
		const id = yield* adapter.charge(100);
		if (id === "") return yield* Effect.die(new Error("charge: an empty id"));
	});

export const paymentsPort = port("Payments", contract);
