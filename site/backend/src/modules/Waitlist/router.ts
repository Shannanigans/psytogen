import {
	serve,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import {
	publicProcedure,
	router,
	// psytogen:builder-imports
} from "../../providers/procedures/trpc.ts";
import { joinStart as waitlistJoinStart } from "./services/joinStart.ts";
import { leave as waitlistLeave } from "./services/leave.ts";
// psytogen:imports

/** Nothing here reads an entity, a journal or a table for a caller: an answer that differed would say whether an address is held. */
export const moduleRouter = router({
	joinStart: publicProcedure
		.input(waitlistJoinStart.input)
		.mutation(serve(waitlistJoinStart)),
	leave: publicProcedure
		.input(waitlistLeave.input)
		.mutation(serve(waitlistLeave)),
	// psytogen:procedures
});
