import {
	serve,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import {
	protectedProcedure,
	router,
	// psytogen:builder-imports
} from "../../providers/procedures/trpc.ts";
import { me as authMe } from "./services/me.ts";
// psytogen:imports

export const moduleRouter = router({
	me: protectedProcedure.input(authMe.input).query(serve(authMe)),
	// psytogen:procedures
});
