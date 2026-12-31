import { type Dirent, readdirSync } from "node:fs";
import { join } from "node:path";
import { gateway } from "@psytogen/flow";
import { THEME_PLACES } from "@psytogen/observatory/model";
import { Effect } from "effect";
import { regularText } from "../regular-text.js";
import {
	THEME_FILE,
	type ThemeDirectories,
	type ThemeFile,
} from "../themes.js";

export const themeFiles = gateway(
	(directories: ThemeDirectories) =>
		Effect.sync((): ThemeFile[] => themeFilesIn(directories)),
	{ sends: false, reaches: "the file system" },
);

export function themeFilesIn(
	directories: Partial<ThemeDirectories>,
): ThemeFile[] {
	return THEME_PLACES.flatMap((place) => {
		const directory = directories[place];
		if (directory === undefined) return [];
		let entries: Dirent[];
		try {
			entries = readdirSync(directory, { withFileTypes: true });
		} catch {
			return [];
		}
		return entries.flatMap((entry) => {
			if (!entry.isFile() || !THEME_FILE.test(entry.name)) return [];
			const text = regularText(join(directory, entry.name), "not followed");
			return text === undefined ? [] : [{ place, name: entry.name, text }];
		});
	});
}
