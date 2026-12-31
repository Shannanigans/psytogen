import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { openJournal } from "../journal-read.js";
import {
	flowMigrated,
	instanceMigrated,
	type MigrateOptions,
	type Registrations,
} from "../migrate.js";
import { marksIfRead, registeredFlow } from "../pipeline.js";

export const flowsMigrated = gateway(
	(
		databaseUrl: string,
		project: {
			readonly root: string;
			readonly registrations: Registrations;
			readonly standing: readonly string[];
		},
		target: string,
		options: MigrateOptions,
	) => {
		const { root, registrations, standing } = project;
		const migrated = Object.hasOwn(registrations, target)
			? flowMigrated
			: instanceMigrated;
		return migrated(
			target,
			options,
			databaseUrl,
			{
				flowOf: (name) => registeredFlow(root, registrations, name),
				standing,
			},
			(url) =>
				Effect.flatMap(
					Effect.promise(() => marksIfRead(root)),
					(marks) => openJournal(url, marks),
				),
		);
	},
	{ sends: true, reaches: "Postgres" },
);
