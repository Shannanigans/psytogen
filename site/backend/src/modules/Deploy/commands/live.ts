import { perform, runService } from "@psytogen/flow";
import type { Command } from "../../../providers/command/command.ts";
import { live as deployLive } from "../services/live.ts";

export const command: Command = {
	name: "deploy.live",
	run: (io) =>
		perform(io, deployLive, (input, calling, store) =>
			runService(deployLive, input, calling, store),
		),
};
