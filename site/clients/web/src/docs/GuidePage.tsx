import type { ReactNode } from "react";
import { Link } from "react-router";
import { GUIDES, type Guide } from "./guides.ts";
import { Next } from "./Next.tsx";

export function GuideRows({ but }: { but?: Guide["path"] }) {
	return (
		<dl className="features">
			{GUIDES.filter(({ path }) => path !== but).map(
				({ path, title, says }) => (
					<div className="feature" key={path}>
						<dt>
							<Link to={path}>{title}</Link>
						</dt>
						<dd>{says}</dd>
					</div>
				),
			)}
		</dl>
	);
}

export interface Part {
	readonly id: string;
	readonly title: string;
	readonly body: ReactNode;
}

export function GuidePage({
	path,
	lead,
	parts,
}: {
	path: Guide["path"];
	lead: ReactNode;
	parts: readonly Part[];
}) {
	const { title } = GUIDES.find((guide) => guide.path === path) as Guide;
	return (
		<main>
			<section className="wrap intro">
				<h1>{title}</h1>
				{lead}
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						{parts.map((part) => (
							<li key={part.id}>
								<a className="nav" href={`#${part.id}`}>
									{part.title}
								</a>
							</li>
						))}
					</ul>
				</nav>

				<div className="subs">
					{parts.map((part) => (
						<section className="sub" aria-labelledby={part.id} key={part.id}>
							<h2 id={part.id}>{part.title}</h2>
							{part.body}
						</section>
					))}
					<section className="sub" aria-label="The other pages">
						<div className="label">The other pages</div>
						<GuideRows but={path} />
					</section>
					<Next />
				</div>
			</div>
		</main>
	);
}
