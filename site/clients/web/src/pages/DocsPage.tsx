import { urls } from "@site/backend/paths/web";
import { InReference } from "../docs/InReference.tsx";
import { Next } from "../docs/Next.tsx";
import { SUPPORTED } from "../docs/supported.ts";
import { Says } from "../FeatureRows.tsx";
import { PageLink } from "../PageLink.tsx";
import { titleOf } from "../sections.ts";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: features supported",
	"Every command Psytogen has and every topic of its reference, each in one sentence.",
);

export default function DocsPage() {
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Docs</div>
				</div>
				<h1>{titleOf(urls.docs())}</h1>
				<p>
					Here you can look up everything that Psytogen does. Each command and
					each topic of the reference has one sentence. A command opens beside
					the files that it writes, and a topic opens in the repository.
				</p>
				<p>
					If you are new, begin with <PageLink to={urls.start()} />.
				</p>
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						{SUPPORTED.map(({ id, title }) => (
							<li key={id}>
								<a className="nav" href={`#${id}`}>
									{title}
								</a>
							</li>
						))}
					</ul>
				</nav>

				<div className="subs">
					{SUPPORTED.map(({ id, title, pages, entries }) => (
						<section className="sub" aria-labelledby={id} key={id}>
							<h2 id={id}>{title}</h2>
							<dl className="features">
								{entries.map(({ file, name, says }) => (
									<div className="feature" key={file}>
										<dt>
											<InReference file={file}>
												{file.startsWith("commands/") ? (
													<code>{name}</code>
												) : (
													name
												)}
											</InReference>
										</dt>
										<dd>
											<Says text={says} />
										</dd>
									</div>
								))}
							</dl>
							{pages.length > 0 && (
								<p className="ref">
									Explained in
									{pages.map((path) => (
										<PageLink key={path} to={path} />
									))}
								</p>
							)}
						</section>
					))}
					<Next />
				</div>
			</div>
		</main>
	);
}
