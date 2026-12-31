import { moduleRouter as booksRouter } from "../../modules/Books/router.ts";
import { router } from "../../providers/procedures/trpc.ts";

export const appRouter = router({
	books: booksRouter,
});
