import type { Command } from "../../../providers/command/command.ts";
import { command as liveCommand } from "./live.ts";
import { command as logsCommand } from "./logs.ts";
import { command as missingCommand } from "./missing.ts";
import { command as prepareCommand } from "./prepare.ts";
import { command as shellCommand } from "./shell.ts";
// psytogen:command-imports

export const COMMANDS: readonly Command[] = [
	liveCommand,
	logsCommand,
	missingCommand,
	prepareCommand,
	shellCommand,
	// psytogen:command-entries
];
