import { gateway } from "@psytogen/flow";
import { type Answered, failedAs, readAs } from "@psytogen/observatory/model";
import { type DeployStanding, deployStanding } from "@psytogen/runtime/deploys";
import { Effect } from "effect";
import { openJournal, unreadableLine } from "../journal-read.js";

export const deployStood = gateway(
	(databaseUrl: string) =>
		Effect.scoped(
			Effect.flatMap(openJournal(databaseUrl), ({ sql }) =>
				deployStanding(sql),
			),
		).pipe(
			Effect.map((standing): Answered<DeployStanding> => readAs(standing)),
			Effect.catch((failure) =>
				Effect.succeed(failedAs(unreadableLine(failure, databaseUrl))),
			),
		),
	{ sends: false, reaches: "Postgres" },
);
