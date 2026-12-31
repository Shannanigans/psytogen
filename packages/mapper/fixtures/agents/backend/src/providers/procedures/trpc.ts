import { initTRPC, TRPCError } from "@trpc/server";
import type { CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import { fromNodeHeaders } from "better-auth/node";

export async function createContext({ req }: CreateFastifyContextOptions) {
	return {
		session: await req.server.auth.api.getSession({
			headers: fromNodeHeaders(req.headers),
		}),
	};
}

type Context = Awaited<ReturnType<typeof createContext>>;

const t = initTRPC.context<Context>().create({
	errorFormatter: ({ shape }) => {
		const { stack: _stack, ...data } = shape.data;
		return { ...shape, data };
	},
});

export const router = t.router;
export const publicProcedure = t.procedure;
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
	if (ctx.session === null) throw new TRPCError({ code: "UNAUTHORIZED" });
	return next({ ctx: { session: ctx.session } });
});
