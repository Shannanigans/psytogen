import { urls } from "@site/backend/paths/web";
import { renderToStaticMarkup } from "react-dom/server";
import { Ground } from "./Ground.tsx";
import { Icons } from "./Icons.tsx";
import list from "./list/list.css?inline";
import { Refused } from "./Refused.tsx";
import { toldOf } from "./refusals.ts";
import shell from "./shell.css?inline";
import site from "./site.css?inline";
import { THEME_SCRIPT } from "./Theme.tsx";
import { siteTokensCss } from "./tokens.ts";
import { Wordmark } from "./Wordmark.tsx";

const drawn = new Map<string, string>();

/** A whole page with its style in it: a visitor past the request cap is refused a stylesheet too. */
export function refusalPage(status: number, wait?: number): string {
	const key = `${status} ${wait}`;
	const held = drawn.get(key);
	if (held !== undefined) return held;
	const told = toldOf(status, wait);
	const html = `<!DOCTYPE html>${renderToStaticMarkup(
		<html lang="en">
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="robots" content="noindex" />
				<script
					// biome-ignore lint/security/noDangerouslySetInnerHtml: the site's own constant text, never a visitor's
					dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
				/>
				<style
					// biome-ignore lint/security/noDangerouslySetInnerHtml: the site's own constant text, never a visitor's
					dangerouslySetInnerHTML={{
						__html: [siteTokensCss(), site, shell, list].join("\n"),
					}}
				/>
				<title>{`Psytogen: ${told.title.toLowerCase()}`}</title>
				<Icons />
			</head>
			<body className="alone">
				<Ground />
				<header className="masthead">
					<a className="home" href={urls.home()} aria-label="Psytogen, home">
						<Wordmark />
					</a>
				</header>
				<Refused told={told} />
			</body>
		</html>,
	)}`;
	if (drawn.size < 200) drawn.set(key, html);
	return html;
}
