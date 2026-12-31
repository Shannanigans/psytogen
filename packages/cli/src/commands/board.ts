import { runBoard } from "../run.js";
import type { CommandRecord } from "./index.js";
import { UsageError } from "./parse.js";

export type BoardParsed = {
	help: false;
	command: "board";
	root: string;
};

export const boardCommand = {
	name: "board",
	summary:
		"write the board's rows from each open brief's name and front matter",
	options: [],
	parse(_values, args): BoardParsed {
		const [root = ".", ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		return { help: false, command: "board", root };
	},
	run: runBoard,
} satisfies CommandRecord<BoardParsed>;
