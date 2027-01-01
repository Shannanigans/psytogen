import { urls } from "@site/backend/paths/web";
import { ReadModelsDiagram } from "../docs/diagrams/ReadModelsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { Reference } from "../Reference.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docreadmodel());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocreadmodelPage() {
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Docs</div>
				</div>
				<h1>{PAGE.title}</h1>
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						<li>
							<a className="nav" href="#what-it-is">
								What it is
							</a>
						</li>
						<li>
							<a className="nav" href="#how-it-works">
								How it works
							</a>
						</li>
						<li>
							<a className="nav" href="#what-you-write">
								What you write
							</a>
						</li>
						<li>
							<a className="nav" href="#in-this-site">
								In this site
							</a>
						</li>
						<li>
							<a className="nav" href="#what-you-can-see">
								What you can see of it
							</a>
						</li>
						<li>
							<a className="nav" href="#reference">
								Reference
							</a>
						</li>
					</ul>
				</nav>

				<div className="subs">
					<section className="sub" aria-labelledby="what-it-is">
						<h2 id="what-it-is">What it is</h2>
						<p>
							Your pages can list and search every order without reading the
							history of each one. A read model turns the facts of an{" "}
							<Word id="entity">entity</Word> into a row that suits the page. It
							is always built from the facts, so you can delete it and build it
							again.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<ReadModelsDiagram />
						<ol className="sequence">
							<li>
								You say which entity it is built from, and which of four ways
								keeps it up to date.
							</li>
							<li>
								<code>inline</code>: it changes in the same transaction as the
								facts, so a page never reads an old row.
							</li>
							<li>
								<code>after</code>: it changes a moment after the facts, so the
								write does not wait for it.
							</li>
							<li>
								<code>snapshot</code>: it is saved, and when somebody asks for
								it only the newer facts are added.
							</li>
							<li>
								<code>on-read</code>: it is worked out from every fact when
								somebody asks, and no table is kept.
							</li>
							<li>
								A page can follow an entity. The server tells it when a new fact
								is recorded, and the page reads again.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							<code>psytogen add read-model</code> writes the{" "}
							<Word id="declaration">declaration</Word>, the function that fills
							the row, and its test. This is the declaration of one that we
							added to an example project that handles orders.
						</p>
						<Sample name="readModel" code>
							TypeScript · backend/src/modules/Order/readModels.ts
						</Sample>
						<p>
							When you add a column, you fill it in that function and run the
							rebuild, which reads the facts again.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>
							This website has no read model, because no page lists anything
							from the mailing list.
						</p>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							The <Word id="map">map</Word> shows what each read model is built
							from and which services read it. <code>psytogen check</code>{" "}
							counts a stored read model that nothing writes, and it names a
							write that the declaration does not allow.
						</p>
					</section>

					<section className="sub" aria-labelledby="reference">
						<h2 id="reference">Reference</h2>
						<div className="ref">
							<Reference path="packages/cli/reference/topics/project-read-models.md" />
							<Reference path="packages/cli/reference/commands/add-read-model.md" />
							<Reference path="packages/cli/reference/topics/project-client.md" />
							<Reference path="packages/cli/reference/topics/tables.md" />
						</div>
					</section>
					<Next />
				</div>
			</div>
		</main>
	);
}
