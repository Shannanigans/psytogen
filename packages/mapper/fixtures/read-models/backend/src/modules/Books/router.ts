import { serve } from "../../providers/offers/offers.ts";
import {
	protectedProcedure,
	publicProcedure,
	router,
} from "../../providers/procedures/trpc.ts";
import { add as booksAdd } from "./services/add.ts";
import { list as booksList } from "./services/list.ts";
import { stats as booksStats } from "./services/stats.ts";

export const moduleRouter = router({
	list: publicProcedure.input(booksList.input).query(serve(booksList)),
	stats: protectedProcedure.input(booksStats.input).query(serve(booksStats)),
	add: protectedProcedure.input(booksAdd.input).mutation(serve(booksAdd)),
});
