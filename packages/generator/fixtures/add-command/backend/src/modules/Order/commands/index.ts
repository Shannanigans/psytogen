import type { Command } from "../../../providers/command/command.ts";
import { command as helloCommand } from "./hello.ts";
// psytogen:command-imports

export const COMMANDS: readonly Command[] = [
	helloCommand,
	// psytogen:command-entries
];
