import type { Command } from "../../../providers/command/command.ts";
import { command as signalCommand } from "./signal.ts";
// psytogen:command-imports

export const COMMANDS: readonly Command[] = [
	signalCommand,
	// psytogen:command-entries
];
