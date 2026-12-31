import { moduleRouter as authRouter } from "../../modules/Auth/router.ts";
import { router } from "../../providers/procedures/trpc.ts";
// psytogen:router-imports

export const appRouter = router({
	auth: authRouter,
	// psytogen:routers
});

export type AppRouter = typeof appRouter;
