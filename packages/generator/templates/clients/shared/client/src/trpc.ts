import {
	createTRPCClient,
	httpBatchLink,
	httpLink,
	httpSubscriptionLink,
	type Operation,
	splitLink,
	type TRPCClient,
	type TRPCLink,
} from "@trpc/client";

// This comment keeps the import below a chunk of its own, so the order holds
// whatever the project's name sorts as.

import type { AppRouter } from "@{{name}}/backend/router";

import { reached } from "./live.ts";
// psytogen:link-imports

export type Transport = {
	readonly fetch?: Parameters<typeof httpBatchLink<AppRouter>>[0]["fetch"];
	readonly EventSource?: typeof EventSource;
};

/** Raise it together with the server's `MAX_PARAM_LENGTH` (`backend/src/wiring/server/app.ts`), at or under it. */
export const MAX_URL_LENGTH = 5000;

const asked: NonNullable<Transport["fetch"]> = (url, init) =>
	reached(fetch(url, init as RequestInit));

/** The URL as the batch link writes it: change the link's `url` or transformer here too. */
const alone = (op: Operation): string =>
	op.type === "query"
		? `/trpc/${op.path}?batch=1&input=${encodeURIComponent(JSON.stringify({ 0: op.input }))}`
		: `/trpc/${op.path}?batch=1`;

export function linksFor(
	transport: Transport = {},
	longest: number = MAX_URL_LENGTH,
): TRPCLink<AppRouter>[] {
	const { fetch = asked, EventSource } = transport;
	const over = { url: "/trpc", fetch };
	return [
		// psytogen:links
		splitLink({
			condition: (op) => op.type === "subscription",
			true: httpSubscriptionLink({
				url: "/trpc",
				...(EventSource === undefined ? {} : { EventSource }),
			}),
			false: splitLink({
				// Not `>`: a bound that is no number (`NaN`) then sends each call by
				// itself.
				condition: (op) => !(alone(op).length <= longest),
				true: httpLink(over),
				false: httpBatchLink({ ...over, maxURLLength: longest }),
			}),
		}),
	];
}

export const trpc: TRPCClient<AppRouter> = createTRPCClient<AppRouter>({
	links: linksFor(),
});
