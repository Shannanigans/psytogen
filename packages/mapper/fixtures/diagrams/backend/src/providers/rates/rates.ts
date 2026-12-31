import { repository } from "@psytogen/flow";
import { Effect } from "effect";

export const rateOf = repository(
	(currency: string): Effect.Effect<number> =>
		Effect.orDie(
			Effect.tryPromise(async () => {
				const answer = await fetch(`https://rates.example/${currency}`);
				return ((await answer.json()) as { rate: number }).rate;
			}),
		),
);
