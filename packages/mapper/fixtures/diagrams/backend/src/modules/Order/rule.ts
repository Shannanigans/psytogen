import type { Calling } from "@psytogen/flow";

export const mayRead = (
	caller: Calling,
	order: { readonly starters: ReadonlyArray<string> },
): boolean =>
	caller.user !== undefined &&
	(caller.user.role === "admin" ||
		order.starters.slice(0, 1).includes(caller.user.id));
