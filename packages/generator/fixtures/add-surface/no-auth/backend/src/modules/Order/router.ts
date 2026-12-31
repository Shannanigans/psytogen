import {
	serve,
	serveStream,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import {
	publicProcedure,
	router,
	// psytogen:builder-imports
} from "../../providers/procedures/trpc.ts";
import { find as orderFind } from "./services/find.ts";
import { watch as orderWatch } from "./services/watch.ts";
// psytogen:imports

export const moduleRouter = router({
	find: publicProcedure.input(orderFind.input).query(serve(orderFind)),
	watch: publicProcedure
		.input(orderWatch.input)
		.subscription(serveStream(orderWatch)),
	// psytogen:procedures
});
