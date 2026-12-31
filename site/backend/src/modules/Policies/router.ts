import {
	serve,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import {
	publicProcedure,
	router,
	// psytogen:builder-imports
} from "../../providers/procedures/trpc.ts";
import { read as policiesRead } from "./services/read.ts";
// psytogen:imports

export const moduleRouter = router({
	read: publicProcedure.input(policiesRead.input).query(serve(policiesRead)),
	// psytogen:procedures
});
