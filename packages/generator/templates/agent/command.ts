import { perform, runService } from "@psytogen/flow";
import type { Command } from "../../../providers/command/command.ts";
import { configure as agentConfigure } from "../services/configure.ts";

export const USAGE = `agent.configure: pnpm command agent.configure --as <user id> '{"id":"<id>","persona":"<text>","model":"<model>","tools":[],"callers":["signed-in"]}', each caller user:<id>, role:<name> or signed-in`;

export const command: Command = {
	name: "agent.configure",
	run: async (io) => {
		const code = await perform(io, agentConfigure, (input, calling, store) =>
			runService(agentConfigure, input, calling, store),
		);
		if (code === 2) io.stderr.write(`${USAGE}\n`);
		return code;
	},
};
