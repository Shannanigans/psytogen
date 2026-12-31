import { moduleRouter as deployRouter } from "../../modules/Deploy/router.ts";
import { moduleRouter as policiesRouter } from "../../modules/Policies/router.ts";
import { moduleRouter as waitlistRouter } from "../../modules/Waitlist/router.ts";
import { router } from "../../providers/procedures/trpc.ts";
// psytogen:router-imports

export const appRouter = router({
	waitlist: waitlistRouter,
	policies: policiesRouter,
	deploy: deployRouter,
	// psytogen:routers
});

export type AppRouter = typeof appRouter;
