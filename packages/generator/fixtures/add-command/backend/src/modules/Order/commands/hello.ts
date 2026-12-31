import { perform, runService } from "@psytogen/flow";
import type { Command } from "../../../providers/command/command.ts";
import { hello as orderHello } from "../services/hello.ts";

export const command: Command = {
	name: "order.hello",
	run: (io) =>
		perform(io, orderHello, (input, calling, store) =>
			runService(orderHello, input, calling, store),
		),
};
