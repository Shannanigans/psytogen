import {
	serve,
	serveStream,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import {
	protectedProcedure,
	publicProcedure,
	router,
	// psytogen:builder-imports
} from "../../providers/procedures/trpc.ts";
import { find as orderFind } from "./services/find.ts";
import { get as orderGet } from "./services/get.ts";
import { remove as orderRemove } from "./services/remove.ts";
import { watch as orderWatch } from "./services/watch.ts";
// psytogen:imports

export const moduleRouter = router({
	get: protectedProcedure.input(orderGet.input).query(serve(orderGet)),
	find: publicProcedure.input(orderFind.input).query(serve(orderFind)),
	remove: protectedProcedure
		.input(orderRemove.input)
		.mutation(serve(orderRemove)),
	watch: protectedProcedure
		.input(orderWatch.input)
		.subscription(serveStream(orderWatch)),
	// psytogen:procedures
});
