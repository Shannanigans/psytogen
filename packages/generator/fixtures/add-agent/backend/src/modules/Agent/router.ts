import {
	serve,
	serveStream,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import {
	protectedProcedure,
	router,
	// psytogen:builder-imports
} from "../../providers/procedures/trpc.ts";
import { configure as agentConfigure } from "./services/configure.ts";
import { follow as agentFollow } from "./services/follow.ts";
import { get as agentGet } from "./services/get.ts";
import { list as agentList } from "./services/list.ts";
import { retire as agentRetire } from "./services/retire.ts";
// psytogen:imports

export const moduleRouter = router({
	configure: protectedProcedure
		.input(agentConfigure.input)
		.mutation(serve(agentConfigure)),
	retire: protectedProcedure
		.input(agentRetire.input)
		.mutation(serve(agentRetire)),
	list: protectedProcedure.input(agentList.input).query(serve(agentList)),
	get: protectedProcedure.input(agentGet.input).query(serve(agentGet)),
	follow: protectedProcedure
		.input(agentFollow.input)
		.subscription(serveStream(agentFollow)),
	// psytogen:procedures
});
