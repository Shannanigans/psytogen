import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gateway } from "@psytogen/flow";
import {
	THEME_DIRECTORIES,
	WRITTEN_PAGE,
	WRITTEN_SCRIPT,
	WRITTEN_SHEET,
} from "@psytogen/observatory/model";
import { Effect } from "effect";
import { OBSERVATORY, OBSERVATORY_THEMES } from "../view-reads.js";
import { themeFilesIn } from "./themeFiles.js";

export const writtenBuilt = gateway(
	(root: string) =>
		Effect.sync(() => {
			const at = join(OBSERVATORY, WRITTEN_PAGE);
			return {
				script: readFileSync(join(at, WRITTEN_SCRIPT), "utf8"),
				sheet: readFileSync(join(at, WRITTEN_SHEET), "utf8"),
				themes: themeFilesIn({
					project: join(root, THEME_DIRECTORIES.project),
					psytogen: OBSERVATORY_THEMES,
				}),
			};
		}),
	{ sends: false, reaches: "the file system" },
);
