import {
	exportAcceptances,
	keepAcceptances,
} from "../Acceptance/acceptancesHeld.ts";
import { eraseAccount, exportAccount } from "../Auth/account.ts";
import type { Holding } from "./holding.ts";
import { eraseStreams, exportStreams } from "./streams.ts";
import { exportRemainder, settleRemainder } from "./tables/erasureRemainder.ts";
import { exportRequest, settleRequest } from "./tables/erasureRequest.ts";

// psytogen:imports

/** An erasure walks these in order, the account last; an export reads them. Add a table written by hand here, or its rows stay. */
export const holdings = {
	// psytogen:first-holdings
	streams: {
		erase: eraseStreams,
		read: exportStreams,
		stays: "it holds every flow and entity: name one of its kinds",
	},
	acceptances: {
		erase: keepAcceptances,
		read: exportAcceptances,
		stays: "it is kept as proof",
	},
	remainder: {
		erase: settleRemainder,
		read: exportRemainder,
		stays: "it says what an erasure left in a flow until it is over",
	},
	// psytogen:holdings
	request: {
		erase: settleRequest,
		read: exportRequest,
		stays: "it has its own period, waiting in deps.ts",
	},
	accounts: {
		erase: eraseAccount,
		read: exportAccount,
		stays: "the account stays until its person is erased",
	},
} satisfies Readonly<Record<string, Holding>>;
