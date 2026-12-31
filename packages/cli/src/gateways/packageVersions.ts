import { gateway } from "@psytogen/flow";
import type { Manifest } from "@psytogen/mapper";
import { Effect } from "effect";
import { flowNamed, registrationsOf } from "../migrate.js";
import { registeredFlow } from "../pipeline.js";
import { type PackageVersions, versionedByPackage } from "../versions.js";

export const packageVersions = gateway(
	(root: string, manifest: Manifest) => {
		const registrations = registrationsOf(manifest);
		return Effect.forEach(versionedByPackage(manifest), (name) =>
			flowNamed((flow) => registeredFlow(root, registrations, flow), name).pipe(
				Effect.map(({ version, migrations = {} }) => {
					const stated = Object.keys(migrations).map(
						(from) => [from, "transform"] as const,
					);
					return [
						name,
						{ version, migrations: Object.fromEntries(stated) },
					] as const;
				}),
			),
		).pipe(Effect.map(Object.fromEntries<PackageVersions[string]>));
	},
	{ sends: false, reaches: "the file system" },
);
