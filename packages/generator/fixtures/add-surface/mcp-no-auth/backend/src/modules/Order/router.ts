import {
	serve,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import {
	publicProcedure,
	router,
	// psytogen:builder-imports
} from "../../providers/procedures/trpc.ts";
import { find as orderFind } from "./services/find.ts";
// psytogen:imports

export const moduleRouter = router({
	find: publicProcedure.input(orderFind.input).query(serve(orderFind)),
	// psytogen:procedures
});
