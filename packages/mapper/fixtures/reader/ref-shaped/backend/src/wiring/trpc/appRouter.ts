import { moduleRouter as catalogRouter } from "../../modules/Catalog/router.ts";
import { moduleRouter as ordersRouter } from "../../modules/Orders/router.ts";
import { moduleRouter as reviewsRouter } from "../../modules/Reviews/router.ts";
import { moduleRouter as systemRouter } from "../../modules/System/router.ts";
import { router } from "../../providers/procedures/trpc.ts";

export const appRouter = router({
	system: systemRouter,
	orders: ordersRouter,
	products: catalogRouter,
	reviews: reviewsRouter,
});
