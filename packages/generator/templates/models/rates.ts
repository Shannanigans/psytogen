import type { Rate } from "@psytogen/flow";
import { Effect } from "effect";

export interface Pricing {
	readonly name: string;
	readonly make: () => {
		readonly rate: (id: string) => Effect.Effect<Rate | undefined>;
	};
}

export function rateOf(adapter: Pricing, id: string): Rate {
	const rate = Effect.runSync(adapter.make().rate(id));
	if (rate === undefined) {
		throw new Error(
			`models: the adapter ${adapter.name} gives no rate for ${id}; next: give it there, from the provider's page`,
		);
	}
	return rate;
}
