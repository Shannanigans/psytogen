import type { Command } from "../../../providers/command/command.ts";
import { command as issueCommand } from "./issue.ts";
// psytogen:command-imports

export const COMMANDS: readonly Command[] = [
	issueCommand,
	// psytogen:command-entries
];
