import { urls } from "@site/backend/paths/web";
import { ReadModelsDiagram } from "../docs/diagrams/ReadModelsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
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
							An <Word id="entity">entity</Word> is one thing the system keeps
							track of, and its <Word id="fact">facts</Word> are the record of
							what happened to it, kept in order. Its state is worked out by
							folding its facts: reading them in order, each one applied to the
							state the ones before it left.
						</p>
						<p>
							A read model is an entity's facts folded into a shape made for
							reading, usually a row in a table of its own, which a page can
							query or search across many entities at once. It is derived: the
							facts stay the truth, and a stored read model can be thrown away
							and built again from them.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<ReadModelsDiagram />
						<ol className="sequence">
							<li>
								A read model is declared in its <Word id="module">module</Word>,
								the part of the project that owns its entity, with the entity it
								is built from and the way it is kept, one of four.
							</li>
							<li>
								<code>inline</code>: it is folded inside the transaction that
								adds the facts, so if the fold fails, the facts are not added
								either.
							</li>
							<li>
								<code>after</code>: a follower, a loop the server runs, folds it
								shortly after the facts land. Each pass reads only the facts
								past the <code>seq</code>, the place in the entity's order, that
								each row has reached.
							</li>
							<li>
								<code>snapshot</code>: when it is asked for, its saved row is
								read and only the facts after it are folded.
							</li>
							<li>
								<code>on-read</code>: when it is asked for, it is folded from
								every fact, and no table is kept.
							</li>
							<li>
								Every way folds each fact as the entity's own state does, and a
								stored row only ever moves forward.
							</li>
							<li>
								A stored read model is rebuilt by a service of its module, run
								from the server's shell, which deletes its rows and folds each
								entity again from its facts. An <code>inline</code> one added
								after facts exist needs it, since it folds only the facts added
								after it.
							</li>
							<li>
								A page that reads an entity asks its module's <code>get</code>{" "}
								for the state and listens to its <code>follow</code>, a stream
								over server-sent events that names each new fact's{" "}
								<code>seq</code> and kind, never its content. On each one the
								page reads again.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							<code>psytogen add read-model</code> writes a read model's first
							form: its <Word id="declaration">declaration</Word>, the
							projector, a function that folds the facts into a row, and its
							test. It folds with the entity's own <code>initial</code> and{" "}
							<code>apply</code>. A column you add to its table is mapped in the
							projector, and a rebuild fills it from the facts.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>
							This site keeps no read model. Its one entity, an entry on the
							waitlist, is written and never listed by a page, so nothing needs
							a shape made for reading.
						</p>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							The <Word id="map">map</Word> has a column of read models, each
							module's counted by the way it is kept.{" "}
							<code>psytogen check</code> counts a stored read model that
							nothing writes, and reports a write to its table made in a way its
							declaration does not accept.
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
					<Next after={PAGE.path} />
				</div>
			</div>
		</main>
	);
}
