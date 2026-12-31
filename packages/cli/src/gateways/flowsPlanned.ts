import { factVersions, gateway, openVersions } from "@psytogen/flow";
import { requiredTables } from "@psytogen/flow/schema";
import { type CheckOutput, type Manifest, outlineOf } from "@psytogen/mapper";
import { Effect } from "effect";
import { outlineBefore } from "../deployed.js";
import { openAnyJournal, unreadable } from "../journal-read.js";
import { registrationsOf } from "../migrate.js";
import { marksIfRead, registeredFlow } from "../pipeline.js";
import { changedProjections, comparedFlows, plannedFlows } from "../plan.js";
import {
	flowVersions,
	type PackageVersions,
	unreadableFacts,
	versionsTable,
} from "../versions.js";

export const flowsPlanned = gateway(
	(
		databaseUrl: string,
		root: string,
		{ manifest, output }: { manifest: Manifest; output: CheckOutput },
		packages: PackageVersions,
		migrating: boolean,
	) =>
		Effect.scoped(
			Effect.gen(function* () {
				const marks = yield* Effect.promise(() => marksIfRead(root));
				const { store, lacking } = yield* openAnyJournal(databaseUrl, marks);
				if (lacking !== undefined && !migrating) {
					return yield* Effect.fail(lacking);
				}
				const [none] = yield* store.sql<{
					readonly none: boolean;
				}>`SELECT to_regclass(${requiredTables.instances.name}::text) IS NULL AS none`;
				if (none?.none === true) return undefined;
				const facts = yield* factVersions(store);
				const versions = flowVersions(
					manifest,
					packages,
					yield* openVersions(store),
					new Map(),
				);
				const flows = yield* plannedFlows(
					store,
					manifest,
					versions,
					(name) => registeredFlow(root, registrationsOf(manifest), name),
					{ databaseUrl, tried: lacking === undefined },
				);
				const before = yield* outlineBefore(store.sql);
				const now = outlineOf(root, manifest);
				return {
					flows,
					outline: now,
					...comparedFlows(versions, before, now),
					projections: changedProjections(before, now),
					unreadable: unreadableFacts(versionsTable(manifest, output, facts)),
				};
			}),
		).pipe(
			Effect.catch((failure) =>
				"kind" in failure
					? Effect.fail(failure)
					: unreadable(databaseUrl)(failure),
			),
		),
	{ sends: false, reaches: "Postgres" },
);
