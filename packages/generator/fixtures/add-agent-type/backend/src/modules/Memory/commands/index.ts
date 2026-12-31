import type { Command } from "../../../providers/command/command.ts";
import { command as rebuildCommand } from "./rebuild.ts";
// psytogen:command-imports

export const COMMANDS: readonly Command[] = [
	rebuildCommand,
	// psytogen:command-entries
];
