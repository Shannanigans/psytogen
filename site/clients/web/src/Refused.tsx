import { urls } from "@site/backend/paths/web";
import type { Told } from "./refusals.ts";

/** Plain links: the page is loaded whole, since the tab's own state may be what failed. */
export function Refused({ told }: { told: Told }) {
	return (
		<main className="link-page refused">
			<h1>{told.title}</h1>
			<p>{told.says}</p>
			<nav aria-label="Where to go">
				{told.again && (
					<span className="control press">
						{/* biome-ignore lint/a11y/useValidAnchor: an empty address is the page's own, its query with it */}
						<a href="">Try again</a>
					</span>
				)}
				<span className="control press">
					<a href={urls.home()}>Home page</a>
				</span>
				{!told.again && (
					<span className="control press">
						<a href={urls.docroot()}>Documentation</a>
					</span>
				)}
			</nav>
		</main>
	);
}
