import type { ReactNode } from "react";
import {
	type HeadersArgs,
	isRouteErrorResponse,
	Links,
	Meta,
	Outlet,
	Scripts,
	ScrollRestoration,
	useRouteError,
} from "react-router";
import { useNonce } from "./context.ts";

export function links() {
	return [{ rel: "stylesheet", href: "/style.css" }];
}

export function headers({ errorHeaders }: HeadersArgs): Record<string, string> {
	const wait = errorHeaders?.get("Retry-After");
	return wait ? { "Retry-After": wait } : {};
}

export function Layout({ children }: { children: ReactNode }) {
	const nonce = useNonce() || undefined;
	return (
		<html lang="en">
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta property="csp-nonce" nonce={nonce} />
				<Meta />
				<Links nonce={nonce} />
			</head>
			<body>
				{children}
				<ScrollRestoration nonce={nonce} />
				<Scripts nonce={nonce} />
			</body>
		</html>
	);
}

export default function Root() {
	return <Outlet />;
}

function told(error: unknown): { heading: string; says: string } {
	const failed = "This page could not be shown. Try again in a moment.";
	if (!isRouteErrorResponse(error)) {
		return { heading: "Something went wrong", says: failed };
	}
	const { message } = (error.data ?? {}) as { message?: unknown };
	const missing = error.status === 404 || error.status === 410;
	const words = missing ? "No page is at this address." : failed;
	return {
		heading: missing ? "Page not found" : `${error.status} ${error.statusText}`,
		says: typeof message === "string" ? message : words,
	};
}

export function ErrorBoundary() {
	const { heading, says } = told(useRouteError());
	return (
		<main>
			<title>{heading}</title>
			<h1>{heading}</h1>
			<p id="problem">{says}</p>
			<p>
				<a href="/">Go to the home page</a>
			</p>
		</main>
	);
}
