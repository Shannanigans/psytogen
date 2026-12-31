import type { ReactNode } from "react";
import { Reference } from "../Reference.tsx";
import type { Part } from "./GuidePage.tsx";
import { Next } from "./Next.tsx";
import { docPage } from "./pages.ts";

export function References({ files }: { files: readonly string[] }) {
	return (
		<div className="ref">
			{files.map((file) => (
				<Reference key={file} path={`packages/cli/reference/${file}.md`} />
			))}
		</div>
	);
}

export function DocFrame({
	path,
	lead,
	parts,
}: {
	path: string;
	lead?: ReactNode;
	parts: readonly Part[];
}) {
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Docs</div>
				</div>
				<h1>{docPage(path).title}</h1>
				{lead}
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						{parts.map(({ id, title }) => (
							<li key={id}>
								<a className="nav" href={`#${id}`}>
									{title}
								</a>
							</li>
						))}
					</ul>
				</nav>

				<div className="subs">
					{parts.map(({ id, title, body }) => (
						<section className="sub" aria-labelledby={id} key={id}>
							<h2 id={id}>{title}</h2>
							{body}
						</section>
					))}
					<Next />
				</div>
			</div>
		</main>
	);
}
