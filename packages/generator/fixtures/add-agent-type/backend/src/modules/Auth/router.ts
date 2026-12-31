import {
	serve,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import {
	protectedProcedure,
	router,
	// psytogen:builder-imports
} from "../../providers/procedures/trpc.ts";
import { answer as authAnswer } from "./services/answer.ts";
import { inbox as authInbox } from "./services/inbox.ts";
import { markRead as authMarkRead } from "./services/markRead.ts";
import { me as authMe } from "./services/me.ts";
import { waiting as authWaiting } from "./services/waiting.ts";
// psytogen:imports

export const moduleRouter = router({
	me: protectedProcedure.input(authMe.input).query(serve(authMe)),
	inbox: protectedProcedure.input(authInbox.input).query(serve(authInbox)),
	markRead: protectedProcedure
		.input(authMarkRead.input)
		.mutation(serve(authMarkRead)),
	waiting: protectedProcedure
		.input(authWaiting.input)
		.query(serve(authWaiting)),
	answer: protectedProcedure
		.input(authAnswer.input)
		.mutation(serve(authAnswer)),
	// psytogen:procedures
});
