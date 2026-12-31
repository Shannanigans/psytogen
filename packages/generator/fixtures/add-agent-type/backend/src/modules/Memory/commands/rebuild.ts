import { perform, runService } from "@psytogen/flow";
import type { Command } from "../../../providers/command/command.ts";
import { rebuild as memoryRebuild } from "../services/rebuild.ts";

export const command: Command = {
	name: "memory.rebuild",
	run: (io) =>
		perform(io, memoryRebuild, (input, calling, store) =>
			runService(memoryRebuild, input, calling, store),
		),
};
