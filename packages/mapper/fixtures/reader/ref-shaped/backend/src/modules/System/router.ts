import { serve } from "../../providers/offers/offers.ts";
import { publicProcedure, router } from "../../providers/procedures/trpc.ts";
import { health as systemHealth } from "./services/health.ts";

export const moduleRouter = router({
	health: publicProcedure.input(systemHealth.input).query(serve(systemHealth)),
});
