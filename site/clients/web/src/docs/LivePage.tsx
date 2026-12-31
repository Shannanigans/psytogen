import type { ReactNode } from "react";
import { Reference } from "../Reference.tsx";
import { Next } from "./Next.tsx";
import { docPage } from "./pages.ts";

export const LIVE_SECTIONS = [
	{ id: "what-it-is", title: "What it is" },
	{ id: "an-example", title: "An example" },
	{ id: "how-it-works", title: "How it works" },
	{ id: "what-it-does-not-do", title: "What it does not do" },
	{ id: "reference", title: "Reference" },
] as const;

export function LivePage({
	path,
	what,
	example,
	how,
	not,
	reference,
}: {
	path: string;
	what: ReactNode;
	example: ReactNode;
	how: ReactNode;
	not: ReactNode;
	reference: readonly string[];
}) {
	const bodies: Record<(typeof LIVE_SECTIONS)[number]["id"], ReactNode> = {
		"what-it-is": what,
		"an-example": example,
		"how-it-works": <ol className="sequence">{how}</ol>,
		"what-it-does-not-do": not,
		reference: (
			<div className="ref">
				{reference.map((file) => (
					<Reference key={file} path={`packages/cli/reference/${file}.md`} />
				))}
			</div>
		),
	};
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Docs</div>
				</div>
				<h1>{docPage(path).title}</h1>
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						{LIVE_SECTIONS.map(({ id, title }) => (
							<li key={id}>
								<a className="nav" href={`#${id}`}>
									{title}
								</a>
							</li>
						))}
					</ul>
				</nav>

				<div className="subs">
					{LIVE_SECTIONS.map(({ id, title }) => (
						<section className="sub" aria-labelledby={id} key={id}>
							<h2 id={id}>{title}</h2>
							{bodies[id]}
						</section>
					))}
					<Next after={path} />
				</div>
			</div>
		</main>
	);
}
