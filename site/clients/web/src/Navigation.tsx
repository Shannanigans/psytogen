import { urls } from "@site/backend/paths/web";
import { Link, useLocation } from "react-router";
import { ThemeChoice } from "./Theme.tsx";

export const PAGES = [
	{ name: "Psytogen", to: urls.home() },
	{ name: "Start", to: urls.start() },
	{ name: "Harness", to: urls.harness() },
	{ name: "Observatory", to: urls.observatory() },
	{ name: "Docs", to: urls.docs() },
	{ name: "Future", to: urls.future() },
] as const;

function isCurrent(to: string, here: string): boolean {
	return to === here || (to !== urls.home() && here.startsWith(`${to}/`));
}

export const EXPERIMENTAL =
	"Psytogen is experimental: what these pages describe may change.";

/** A prerendered page is rendered at `/<path>/` and served at `/<path>`: both must mark the same link. */
export function Navigation() {
	const here = useLocation().pathname.replace(/(.)\/+$/, "$1");
	return (
		<header className="masthead">
			<div className="wrap">
				<Link className="wordmark" to={urls.home()}>
					Psytogen
				</Link>
				<nav className="sections" aria-label="Sections">
					<ul>
						{PAGES.map((page) => (
							<li key={page.to}>
								<Link
									className="nav"
									to={page.to}
									aria-current={isCurrent(page.to, here) ? "page" : undefined}
								>
									{page.name}
								</Link>
							</li>
						))}
					</ul>
				</nav>
			</div>
			<div className="wrap foot">
				<p className="label experimental">{EXPERIMENTAL}</p>
				<ThemeChoice />
			</div>
		</header>
	);
}
