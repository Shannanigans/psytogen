import { perform, runService } from "@psytogen/flow";
import type { Command } from "../../../providers/command/command.ts";
import { {{service}} as {{alias}} } from "../services/{{service}}.ts";

export const command: Command = {
	name: "{{key}}.{{name}}",
	run: (io) =>
		perform(io, {{alias}}, (input, calling, store) =>
			runService({{alias}}, input, calling, store),
		),
};
