import { urls } from "@site/backend/paths/web";
import { Fragment, useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { GUIDES } from "./docs/guides.ts";
import { DOC_PAGES, FLOW_PAGES, LIVE_PAGES } from "./docs/pages.ts";
import { External } from "./External.tsx";
import { useFold } from "./Fold.tsx";
import { Glide } from "./Glide.tsx";
import {
	pathOf,
	SECTIONS,
	type Section,
	sectionAt,
	titleOf,
} from "./sections.ts";
import { REPOSITORY } from "./source.ts";
import { ThemeChoice } from "./Theme.tsx";
import { Wordmark } from "./Wordmark.tsx";

export function Navigation() {
	const { pathname } = useLocation();
	return (
		<header className="masthead">
			<Link className="home" to={urls.home()} aria-label="Psytogen, home">
				<Wordmark />
			</Link>
			<nav className="links" aria-label="Site">
				<Glide over="a" />
				<Link
					to={urls.docroot()}
					aria-current={sectionAt(pathname) ? "page" : undefined}
				>
					Documentation
				</Link>
				<External to={REPOSITORY}>GitHub</External>
			</nav>
			<ThemeChoice />
		</header>
	);
}

const HELD = [...DOC_PAGES, ...FLOW_PAGES, ...LIVE_PAGES, ...GUIDES];

export function DocumentationRail() {
	const { pathname, hash } = useLocation();
	/** The server is never told the hash: the first render marks what the server's did. */
	const [told, setTold] = useState("");
	useEffect(() => setTold(hash), [hash]);
	const [open, setOpen] = useState(false);
	const { shut, fold } = useFold(open, setOpen);
	const current = sectionAt(pathname, told);
	const here = pathOf(pathname);
	const inside = current?.holds?.includes(here) ?? false;
	const isNear = (section: Section, path: string) =>
		section === current &&
		inside &&
		(path === here || section.lists !== undefined);
	return (
		<nav className="doc-rail" aria-labelledby="documentation">
			<p className="label" id="documentation">
				Documentation
			</p>
			{fold(
				inside ? titleOf(here) : (current?.name ?? "Documentation"),
				"All pages",
			)}
			<ol>
				<Glide over="a" />
				{SECTIONS.map((section) => (
					<Fragment key={section.name}>
						<li>
							<Link
								to={section.to}
								onClick={shut}
								aria-current={
									section !== current ? undefined : inside ? "true" : "page"
								}
							>
								{section.name}
							</Link>
						</li>
						{HELD.filter(({ path }) => section.holds?.includes(path)).map(
							({ path, title }) => (
								<li
									className={
										isNear(section, path) ? "inside" : "inside elsewhere"
									}
									key={path}
								>
									<Link
										to={path}
										onClick={shut}
										aria-current={path === here ? "page" : undefined}
									>
										{title}
									</Link>
								</li>
							),
						)}
					</Fragment>
				))}
			</ol>
		</nav>
	);
}
