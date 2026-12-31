import type { TRPCLink } from "@trpc/client";

// This comment keeps the import below a chunk of its own, so the order holds
// whatever the project's name sorts as.

import { urls } from "@{{name}}/backend/paths/{{client}}";
import type { AppRouter } from "@{{name}}/backend/router";

export const POLICIES_OWED = "POLICIES_OWED";

const SHOWN = "consent_asked=1";

const NOWHERE = "http://nowhere.invalid";

export const askedAt = (from: string): string =>
	`${urls.accept()}?next=${encodeURIComponent(from)}`;

function isOwn(pathname: string): boolean {
	const home = urls.home();
	return (
		pathname === home ||
		(!pathname.startsWith("//") &&
			pathname.startsWith(home.endsWith("/") ? home : `${home}/`))
	);
}

export function nextOf(query: URLSearchParams): string {
	const asked = query.get("next") ?? "";
	if (!asked.startsWith("/") || !URL.canParse(asked, NOWHERE)) {
		return urls.home();
	}
	const { origin, pathname, search } = new URL(asked, NOWHERE);
	return origin === NOWHERE && isOwn(pathname) && pathname !== urls.accept()
		? `${pathname}${search}`
		: urls.home();
}

export const takenTo = (
	stopped: boolean,
	at: Pick<Location, "pathname" | "search">,
): string | undefined =>
	stopped && at.pathname !== urls.accept()
		? askedAt(`${at.pathname}${at.search}`)
		: undefined;

function keep(cookie: string): void {
	// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is absent over plain http and in older browsers.
	document.cookie = `${cookie}; Path=/; SameSite=Lax`;
}

export const markShown = (): void => keep(SHOWN);

export function askAnew({
	request,
}: {
	readonly request: { readonly url: string | URL };
}): void {
	if (/\/sign-(?:in|up|out)\b/.test(String(request.url))) {
		keep(`${SHOWN}; Max-Age=0`);
	}
}

export const takenIn = (
	{
		stopped,
		owed,
	}: { readonly stopped: boolean; readonly owed: readonly unknown[] },
	at: Pick<Location, "pathname" | "search">,
	cookies: string | null,
): string | undefined =>
	takenTo(
		stopped ||
			(owed.length > 0 &&
				cookies !== null &&
				!cookies.split("; ").includes(SHOWN)),
		at,
	);

export const onwards = (
	owed: readonly unknown[],
	query: URLSearchParams,
): string | undefined => (owed.length === 0 ? nextOf(query) : undefined);

/**
 * Takes the browser to the page that asks when a call is refused for terms
 * owed. That call is never answered, so the page left shows no error first.
 */
export const termsLink: TRPCLink<AppRouter> =
	() =>
	({ op, next }) => {
		const call = next(op);
		return {
			...call,
			subscribe: (observer) =>
				call.subscribe({
					...observer,
					error(error) {
						const at = window.location;
						const data = error.data as { refused?: unknown } | null | undefined;
						const to = takenTo(data?.refused === POLICIES_OWED, at);
						if (to === undefined) observer.error?.(error);
						else at.replace(to);
					},
				}),
		};
	};
