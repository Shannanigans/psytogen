import { perform, runService } from "@psytogen/flow";
import type { Command } from "../../../providers/command/command.ts";
import { prepare as deployPrepare } from "../services/prepare.ts";

export const command: Command = {
	name: "deploy.prepare",
	run: (io) =>
		perform(io, deployPrepare, (input, calling, store) =>
			runService(deployPrepare, input, calling, store),
		),
};
