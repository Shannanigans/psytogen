import { serve } from "../../providers/offers/offers.ts";
import {
	protectedProcedure,
	publicProcedure,
	router,
} from "../../providers/procedures/trpc.ts";
import { create as ordersCreate } from "./services/create.ts";
import { drafts as ordersDrafts } from "./services/drafts.ts";
import { list as ordersList } from "./services/list.ts";
import { refund as ordersRefund } from "./services/refund.ts";

export const moduleRouter = router({
	list: publicProcedure.input(ordersList.input).query(serve(ordersList)),
	create: protectedProcedure
		.input(ordersCreate.input)
		.mutation(serve(ordersCreate)),
	refund: protectedProcedure
		.input(ordersRefund.input)
		.mutation(serve(ordersRefund)),
	drafts: protectedProcedure
		.input(ordersDrafts.input)
		.query(serve(ordersDrafts)),
});
