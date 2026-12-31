import { perform, runService } from "@psytogen/flow";
import type { Command } from "../../../providers/command/command.ts";
import { missing as deployMissing } from "../services/missing.ts";

export const command: Command = {
	name: "deploy.missing",
	run: (io) =>
		perform(io, deployMissing, (input, calling, store) =>
			runService(deployMissing, input, calling, store),
		),
};
