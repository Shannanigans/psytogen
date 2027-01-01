import { urls } from "@site/backend/paths/web";
import type { ReactNode } from "react";
import {
	createPath,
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
import { Keys } from "./keys/Keys.tsx";
import { DocumentationRail, Navigation } from "./Navigation.tsx";
import { PageLink } from "./PageLink.tsx";
import { sectionAt } from "./sections.ts";
import { THEME_SCRIPT } from "./Theme.tsx";
import { siteTokensCss } from "./tokens.ts";

export const EXPERIMENTAL =
	"Psytogen is experimental: what these pages describe may change.";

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

/** Each link loads its page whole: the tab's own state may be what failed. */
export function ErrorBoundary() {
	const error = useRouteError();
	const here = createPath(useLocation());
	const refused = isRouteErrorResponse(error) ? error : undefined;
	const { message } = (refused?.data ?? {}) as { message?: unknown };
	const words = typeof message === "string" ? message : undefined;
	if (refused?.status === 404 || refused?.status === 410) {
		return (
			<main>
				<title>Psytogen: no page at this address</title>
				<section className="wrap intro">
					<h1>There is no page at this address</h1>
					<p id="problem">
						{words ??
							"The address may be mistyped, or the page may have moved. The home page says what Psytogen is, and the docs say how it works."}
					</p>
					<nav className="ref" aria-label="Where to go">
						<Link reloadDocument to={urls.home()}>
							Home page
						</Link>
						<Link reloadDocument to={urls.docs()}>
							Docs
						</Link>
					</nav>
				</section>
			</main>
		);
	}
	return (
		<main>
			<title>Psytogen: this page could not be shown</title>
			<section className="wrap intro">
				<h1>This page could not be shown</h1>
				<p id="problem">
					{words ??
						"Something failed on the way to showing it. Try again, and if it fails again, come back in a few minutes."}
				</p>
				<nav className="ref" aria-label="Where to go">
					<Link reloadDocument to={here}>
						Try again
					</Link>
					<Link reloadDocument to={urls.home()}>
						Home page
					</Link>
				</nav>
			</section>
		</main>
	);
}
