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
import { follow as orderFollow } from "./services/follow.ts";
import { fulfilFollow as orderFulfilFollow } from "./services/fulfilFollow.ts";
import { fulfilList as orderFulfilList } from "./services/fulfilList.ts";
import { fulfilSignal as orderFulfilSignal } from "./services/fulfilSignal.ts";
import { fulfilStart as orderFulfilStart } from "./services/fulfilStart.ts";
import { get as orderGet } from "./services/get.ts";
import { orderFeedList as orderOrderFeedList } from "./services/orderFeedList.ts";
import { orderSummaryList as orderOrderSummaryList } from "./services/orderSummaryList.ts";
// psytogen:imports

export const moduleRouter = router({
	fulfilStart: protectedProcedure
		.input(orderFulfilStart.input)
		.mutation(serve(orderFulfilStart)),
	fulfilFollow: protectedProcedure
		.input(orderFulfilFollow.input)
		.subscription(serveStream(orderFulfilFollow)),
	get: protectedProcedure.input(orderGet.input).query(serve(orderGet)),
	follow: protectedProcedure
		.input(orderFollow.input)
		.subscription(serveStream(orderFollow)),
	fulfilSignal: publicProcedure
		.input(orderFulfilSignal.input)
		.mutation(serve(orderFulfilSignal)),
	fulfilList: protectedProcedure
		.input(orderFulfilList.input)
		.query(serve(orderFulfilList)),
	orderSummaryList: protectedProcedure
		.input(orderOrderSummaryList.input)
		.query(serve(orderOrderSummaryList)),
	orderFeedList: protectedProcedure
		.input(orderOrderFeedList.input)
		.query(serve(orderOrderFeedList)),
	// psytogen:procedures
});
