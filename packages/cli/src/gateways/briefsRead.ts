import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { BOARD_FILE, BoardUnreadable, BRIEFS_DIRECTORY } from "../board.js";
import { firstLineOf } from "../text.js";

export const briefsRead = gateway(
	(root: string) =>
		Effect.try({
			try: () => {
				const directory = join(root, BRIEFS_DIRECTORY);
				const board = readFileSync(join(root, BOARD_FILE), "utf8");
				const names = readdirSync(directory, { withFileTypes: true })
					.filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
					.map((entry) => entry.name);
				const texts = new Map<string, unknown>();
				for (const name of names) {
					try {
						texts.set(name, readFileSync(join(directory, name), "utf8"));
					} catch (error) {
						texts.set(name, error);
					}
				}
				return { board, names, texts };
			},
			catch: (error) => new BoardUnreadable({ line: firstLineOf(error) }),
		}),
	{ sends: false, reaches: "the file system" },
);
