import { urls } from "@site/backend/paths/web";
import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { GUIDES } from "./docs/guides.ts";
import { DOC_PAGES, FLOW_PAGES, LIVE_PAGES } from "./docs/pages.ts";
import { External } from "./External.tsx";
import { Glide } from "./Glide.tsx";
import { pathOf, SECTIONS, sectionAt } from "./sections.ts";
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
	const list = useRef<HTMLOListElement>(null);
	const current = sectionAt(pathname, told);
	const here = pathOf(pathname);
	const inside = current?.holds?.includes(here) ?? false;
	const under = HELD.filter(
		({ path }) =>
			inside &&
			(path === here || (current?.lists && current.holds?.includes(path))),
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another page is another current line
	useEffect(() => {
		const line = list.current?.querySelector<HTMLElement>(
			"[aria-current=page]",
		);
		if (list.current && line)
			list.current.scrollLeft = (line.parentElement?.offsetLeft ?? 0) - 18;
	}, [pathname, told]);
	return (
		<nav className="doc-rail" aria-labelledby="documentation">
			<p className="label" id="documentation">
				Documentation
			</p>
			<ol ref={list}>
				<Glide over="a" />
				{SECTIONS.map((section) => (
					<Fragment key={section.name}>
						<li>
							<Link
								to={section.to}
								aria-current={
									section !== current ? undefined : inside ? "true" : "page"
								}
							>
								{section.name}
							</Link>
						</li>
						{section === current &&
							under.map(({ path, title }) => (
								<li className="inside" key={path}>
									<Link
										to={path}
										aria-current={path === here ? "page" : undefined}
									>
										{title}
									</Link>
								</li>
							))}
					</Fragment>
				))}
			</ol>
		</nav>
	);
}
