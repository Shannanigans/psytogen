import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { erase } from "./erase.ts";

export const eraseFiles = gateway(
	(person: string) =>
		erase(person).pipe(
			Effect.catch(
				(why): Effect.Effect<number | string> => Effect.succeed(why),
			),
		),
	{ sends: false, reaches: "object storage" },
);
