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
import { triageFollow as orderTriageFollow } from "./services/triageFollow.ts";
import { triageList as orderTriageList } from "./services/triageList.ts";
import { triageResume as orderTriageResume } from "./services/triageResume.ts";
import { triageRun as orderTriageRun } from "./services/triageRun.ts";
import { triageSend as orderTriageSend } from "./services/triageSend.ts";
import { triageSignal as orderTriageSignal } from "./services/triageSignal.ts";
import { triageStart as orderTriageStart } from "./services/triageStart.ts";
import { triageStop as orderTriageStop } from "./services/triageStop.ts";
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
	triageStart: protectedProcedure
		.input(orderTriageStart.input)
		.mutation(serve(orderTriageStart)),
	triageFollow: protectedProcedure
		.input(orderTriageFollow.input)
		.subscription(serveStream(orderTriageFollow)),
	triageSignal: publicProcedure
		.input(orderTriageSignal.input)
		.mutation(serve(orderTriageSignal)),
	triageList: protectedProcedure
		.input(orderTriageList.input)
		.query(serve(orderTriageList)),
	triageSend: protectedProcedure
		.input(orderTriageSend.input)
		.mutation(serve(orderTriageSend)),
	triageRun: protectedProcedure
		.input(orderTriageRun.input)
		.mutation(serve(orderTriageRun)),
	triageStop: protectedProcedure
		.input(orderTriageStop.input)
		.mutation(serve(orderTriageStop)),
	triageResume: protectedProcedure
		.input(orderTriageResume.input)
		.mutation(serve(orderTriageResume)),
	// psytogen:procedures
});
