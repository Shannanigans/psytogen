import { serve } from "../../providers/offers/offers.ts";
import { publicProcedure, router } from "../../providers/procedures/trpc.ts";
import { search as catalogSearch } from "./services/search.ts";

export const moduleRouter = router({
	search: publicProcedure
		.input(catalogSearch.input)
		.query(serve(catalogSearch)),
});
