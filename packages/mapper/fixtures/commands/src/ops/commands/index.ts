import { copy, dump, serve, stray, writeReport } from "../run.ts";

export const COMMANDS = [
	{ name: "dump", run: dump },
	{ name: "report.write", run: (io) => writeReport(io) },
	{ name: "serve", run: serve },
	{ name: "copy", run: copy },
	{ name: "stray", run: stray },
];
