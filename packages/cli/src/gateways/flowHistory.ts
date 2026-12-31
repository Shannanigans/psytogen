import { gateway } from "@psytogen/flow";
import { type HistoryAsked, historyFileText } from "../history.js";
import { journalRead } from "../journal-read.js";

export const flowHistory = gateway(
	(flowId: string, databaseUrl: string, asked: HistoryAsked) =>
		journalRead(databaseUrl, () => historyFileText(flowId, databaseUrl, asked)),
	{ sends: false, reaches: "Postgres" },
);
