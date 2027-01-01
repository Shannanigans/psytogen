import { urls } from "@site/backend/paths/web";
import { Code } from "../docs/Code.tsx";
import { EventStoreDiagram } from "../docs/diagrams/EventStoreDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { SHOWN } from "../docs/shown.ts";
import { Word } from "../docs/Word.tsx";
import { Reference } from "../Reference.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docevents());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

const FACTS = SHOWN.facts.file;
const STATE = SHOWN.state.file;

export default function DoceventsPage() {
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
							You can find out how your data came to be what it is. Psytogen
							does not overwrite an order when it changes. It adds a fact for
							each thing that happens to the order, and it works out what the
							order is now from those facts.
						</p>
						<p>
							We call the order an entity, and this way of working is called
							event sourcing. When you need a plain table with no history,{" "}
							<code>psytogen add table</code> writes one.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<EventStoreDiagram />
						<ol className="sequence">
							<li>
								Every fact is a row in one Postgres table. The row says which
								entity it belongs to, what happened, when it happened and in
								what order.
							</li>
							<li>
								Your function <code>apply</code> takes the facts in order and
								builds the current state.
							</li>
							<li>
								Your function <code>decide</code> looks at the state, and it
								either gives new facts or refuses the change.
							</li>
							<li>
								If somebody else changed the entity first, the write is refused
								whole. The <Word id="step">step</Word> of the{" "}
								<Word id="flow">flow</Word> that made it then runs again with
								the newer facts.
							</li>
							<li>
								When the shape of a fact changes, you write one function that
								reads the old shape as the new one. The old facts stay as they
								are, but an erasure can empty a person's text from them.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							You write the kinds of fact, <code>apply</code> and{" "}
							<code>decide</code>. <code>psytogen add module</code> and{" "}
							<code>psytogen add entity</code> write the first version of each.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>
							This website keeps its mailing list this way. When you leave your
							address on the home page, one fact records the request under a
							random id. The address is in a separate table, so that we can
							delete it.
						</p>
						<figure className="sample">
							<figcaption className="label">
								TypeScript · <span className="path">{FACTS}</span>
							</figcaption>
							<Code file={FACTS} name="fact" />
						</figure>
						<figure className="sample">
							<figcaption className="label">
								TypeScript · <span className="path">{STATE}</span>
							</figcaption>
							<Code file={STATE} name="apply" />
						</figure>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							<code>psytogen versions</code> counts the facts of each kind at
							each version. <code>psytogen check</code> tells you when an old
							shape can no longer be read, and when code changes a recorded
							fact. The <Word id="observatory-page">observatory page</Word>{" "}
							shows each fact that a flow recorded.
						</p>
					</section>

					<section className="sub" aria-labelledby="reference">
						<h2 id="reference">Reference</h2>
						<div className="ref">
							<Reference path="packages/cli/reference/topics/the-store.md" />
							<Reference path="packages/cli/reference/topics/project-flows.md" />
							<Reference path="packages/cli/reference/commands/add-module.md" />
							<Reference path="packages/cli/reference/commands/add-entity.md" />
							<Reference path="packages/cli/reference/commands/versions.md" />
						</div>
					</section>
					<Next />
				</div>
			</div>
		</main>
	);
}
