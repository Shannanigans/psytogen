import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { BOARD_FILE, BoardUnreadable } from "../board.js";
import { firstLineOf } from "../text.js";

export const boardWritten = gateway(
	(root: string, text: string) =>
		Effect.try({
			try: () => writeFileSync(join(root, BOARD_FILE), text),
			catch: (error) => new BoardUnreadable({ line: firstLineOf(error) }),
		}),
	{ sends: true, reaches: "the file system" },
);
