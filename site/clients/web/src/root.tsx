import { urls } from "@site/backend/paths/web";
import type { ReactNode } from "react";
import {
	type HeadersArgs,
	isRouteErrorResponse,
	Link,
	Links,
	Meta,
	Outlet,
	Scripts,
	ScrollRestoration,
	useLocation,
	useRouteError,
} from "react-router";
import "./site.css";
import "./shell.css";
import "./hero/hero.css";
import { LIST } from "./list/answer.ts";
import "./walk/walk.css";
import "./list/list.css";
import "./explorer/explorer.css";
import { useNonce } from "./context.ts";
import { Ground } from "./Ground.tsx";
import { Icons } from "./Icons.tsx";
import { Keys } from "./keys/Keys.tsx";
import { DocumentationRail, Navigation } from "./Navigation.tsx";
import { PageLink } from "./PageLink.tsx";
import { Refused } from "./Refused.tsx";
import { toldOf, waitIn } from "./refusals.ts";
import { sectionAt } from "./sections.ts";
import { THEME_SCRIPT } from "./Theme.tsx";
import { siteTokensCss } from "./tokens.ts";

export const EXPERIMENTAL =
	"Psytogen is experimental, and what these pages describe may change.";

export function headers({ errorHeaders }: HeadersArgs): Record<string, string> {
	const wait = errorHeaders?.get("Retry-After");
	return wait ? { "Retry-After": wait } : {};
}

/** `suppressHydrationWarning`: the head's script names the theme on the root before React takes it over. */
export function Layout({ children }: { children: ReactNode }) {
	const nonce = useNonce() || undefined;
	const documentation = sectionAt(useLocation().pathname) !== undefined;
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<script
					nonce={nonce}
					// biome-ignore lint/security/noDangerouslySetInnerHtml: the site's own constant text, never a visitor's
					dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
				/>
				<style
					nonce={nonce}
					// biome-ignore lint/security/noDangerouslySetInnerHtml: the site's own constant text, never a visitor's
					dangerouslySetInnerHTML={{ __html: siteTokensCss() }}
				/>
				<meta property="csp-nonce" nonce={nonce} />
				<Icons />
				<Meta />
				<Links nonce={nonce} />
			</head>
			<body>
				<Ground />
				<p className="notice">{EXPERIMENTAL}</p>
				<Navigation />
				{documentation ? (
					<div className="with-rail">
						<DocumentationRail />
						{children}
					</div>
				) : (
					children
				)}
				<footer className="colophon">
					<nav aria-label="More pages">
						<PageLink to={urls.start()} />
						<PageLink to={urls.future()} />
						<Link to={`${urls.home()}#${LIST}`}>Mailing list</Link>
						<PageLink to={urls.privacy()} />
					</nav>
				</footer>
				<Keys />
				<ScrollRestoration nonce={nonce} />
				<Scripts nonce={nonce} />
			</body>
		</html>
	);
}

export default function Root() {
	return <Outlet />;
}

export function ErrorBoundary() {
	const error = useRouteError();
	const told = isRouteErrorResponse(error)
		? toldOf(error.status, waitIn(error.data))
		: toldOf(500);
	return (
		<>
			<title>{`Psytogen: ${told.title.toLowerCase()}`}</title>
			<Refused told={told} />
		</>
	);
}
