import { perform, runService } from "@psytogen/flow";
import type { Command } from "../../../providers/command/command.ts";
import { signal as journalSignal } from "../services/signal.ts";

export const command: Command = {
	name: "journal.signal",
	run: (io) =>
		perform(io, journalSignal, (input, calling, store) =>
			runService(journalSignal, input, calling, store),
		),
};
