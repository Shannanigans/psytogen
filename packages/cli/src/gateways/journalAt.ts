import { gateway } from "@psytogen/flow";
import type { Manifest } from "@psytogen/mapper";
import { Effect } from "effect";
import {
	hasJournal,
	journalUrl,
	projectDatabase,
} from "../journal-location.js";

export const journalAt = gateway(
	(
		flag: string | undefined,
		shell: string | undefined,
		root: string,
		manifest: Manifest,
	) =>
		Effect.promise(() =>
			journalUrl({
				flag,
				shell,
				file: () => (hasJournal(manifest) ? projectDatabase(root) : undefined),
			}),
		),
	{ sends: false, reaches: "the file system" },
);
