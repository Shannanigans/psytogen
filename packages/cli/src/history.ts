import { readHistory } from "@psytogen/flow";

export const HISTORY_PAGE = 100;

export type HistoryAsked = { readonly by?: string | undefined } & (
	| { readonly from?: string | undefined; readonly write?: undefined }
	| { readonly from?: undefined; readonly write: (part: string) => void }
);

export type ReadHistory = typeof readHistory;

export const historyFileText = (
	flowId: string,
	databaseUrl: string,
	{ from, by, write }: HistoryAsked,
	read: ReadHistory = readHistory,
): ReturnType<ReadHistory> =>
	write === undefined
		? read(databaseUrl, flowId, { from, by, limit: HISTORY_PAGE })
		: read(
				databaseUrl,
				flowId,
				{ by, limit: HISTORY_PAGE, whole: true },
				write,
			);
