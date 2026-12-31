import { serve, serveStream } from "../../providers/offers/offers.ts";
import {
	protectedProcedure,
	publicProcedure,
	router,
} from "../../providers/procedures/trpc.ts";
import { add as reviewsAdd } from "./services/add.ts";
import { watch as reviewsWatch } from "./services/watch.ts";

export const moduleRouter = router({
	add: protectedProcedure.input(reviewsAdd.input).mutation(serve(reviewsAdd)),
	watch: publicProcedure
		.input(reviewsWatch.input)
		.subscription(serveStream(reviewsWatch)),
});
