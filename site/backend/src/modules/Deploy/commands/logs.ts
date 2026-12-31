import { perform, runService } from "@psytogen/flow";
import type { Command } from "../../../providers/command/command.ts";
import { logs as deployLogs } from "../services/logs.ts";

export const command: Command = {
	name: "deploy.logs",
	run: (io) =>
		perform(io, deployLogs, (input, calling, store) =>
			runService(deployLogs, input, calling, store),
		),
};
