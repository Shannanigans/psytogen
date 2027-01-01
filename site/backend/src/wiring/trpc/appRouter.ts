import { moduleRouter as deployRouter } from "../../modules/Deploy/router.ts";
import { moduleRouter as mailingListRouter } from "../../modules/MailingList/router.ts";
import { moduleRouter as policiesRouter } from "../../modules/Policies/router.ts";
import { router } from "../../providers/procedures/trpc.ts";
// psytogen:router-imports

export const appRouter = router({
	policies: policiesRouter,
	deploy: deployRouter,
	mailingList: mailingListRouter,
	// psytogen:routers
});

export type AppRouter = typeof appRouter;
