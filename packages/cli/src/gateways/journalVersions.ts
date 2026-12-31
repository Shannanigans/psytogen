import { gateway } from "@psytogen/flow";
import type { CheckOutput, Manifest } from "@psytogen/mapper";
import type { TextOrJson } from "../inputs.js";
import { journalRead } from "../journal-read.js";
import { type PackageVersions, versionsOutput } from "../versions.js";

export const journalVersions = gateway(
	(
		manifest: Manifest,
		output: CheckOutput,
		databaseUrl: string,
		format: TextOrJson,
		packages: PackageVersions,
	) =>
		journalRead(databaseUrl, () =>
			versionsOutput(manifest, output, databaseUrl, format, packages),
		),
	{ sends: false, reaches: "Postgres" },
);
