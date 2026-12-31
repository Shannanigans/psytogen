import { perform, runService } from "@psytogen/flow";
import type { Command } from "../../../providers/command/command.ts";
import { shell as deployShell } from "../services/shell.ts";

export const command: Command = {
	name: "deploy.shell",
	run: (io) =>
		perform(io, deployShell, (input, calling, store) =>
			runService(deployShell, input, calling, store),
		),
};
