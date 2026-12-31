import type { Context } from "../../backend/src/providers/trpc/context.ts";

export function who(context: Context): string {
	return context.user;
}
