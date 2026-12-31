import type { CommandIo } from "@psytogen/flow";

export type Command = {
	readonly name: string;
	readonly run: (io: CommandIo) => number | Promise<number>;
};
