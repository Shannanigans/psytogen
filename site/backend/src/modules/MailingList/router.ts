import {
	serve,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import {
	publicProcedure,
	router,
	// psytogen:builder-imports
} from "../../providers/procedures/trpc.ts";
import { confirm as mailingListConfirm } from "./services/confirm.ts";
import { joinStart as mailingListJoinStart } from "./services/joinStart.ts";
import { leave as mailingListLeave } from "./services/leave.ts";

// psytogen:imports

export const moduleRouter = router({
	joinStart: publicProcedure
		.input(mailingListJoinStart.input)
		.mutation(serve(mailingListJoinStart)),
	confirm: publicProcedure
		.input(mailingListConfirm.input)
		.mutation(serve(mailingListConfirm)),
	leave: publicProcedure
		.input(mailingListLeave.input)
		.mutation(serve(mailingListLeave)),
	// psytogen:procedures
});
