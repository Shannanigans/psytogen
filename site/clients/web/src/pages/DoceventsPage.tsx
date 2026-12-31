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
							Psytogen keeps a project's data as a history. An entity is one
							thing the system keeps track of, such as an order or an entry on a
							waitlist. A fact is a record of something that happened to it,
							such as an item added to the order. An entity's facts, in the
							order they happened, are its history.
						</p>
						<p>
							Every entity's facts are rows of one table, and a change only ever
							adds to it. What an entity holds now, its state, is worked out
							from its facts by reading them in order. This is event sourcing:
							the history is the truth, the state is derived from it, and
							nothing that happened is overwritten.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<EventStoreDiagram />
						<ol className="sequence">
							<li>
								Every entity's facts are rows of one table. A row holds the id
								the entity is stored under, the fact's place in that entity's
								order (its <code>seq</code>), its kind, its content, when it was
								recorded and the version of its shape.
							</li>
							<li>
								The state is the facts folded in order: from{" "}
								<code>initial</code>, a function, <code>apply</code>, takes the
								state so far and the next fact and gives the state after it. The
								state can be thrown away and folded again at any time.
							</li>
							<li>
								A change starts as a command. <code>decide</code> takes the
								state and the command and gives the facts to record, or refuses.
								It records nothing itself.
							</li>
							<li>
								A <Word id="step">step</Word> records those facts: a step is one
								recorded piece of a <Word id="flow">flow</Word>, the code
								Psytogen runs durably. Its write names the <code>seq</code> of
								the last fact it read, and the new facts land after it.
							</li>
							<li>
								If a fact landed on the entity since that read, the write is
								refused whole, as stale. The worker, the loop in the server that
								runs flows, records the conflict and runs the step again, and
								the step reads the newer history.
							</li>
							<li>
								A fact is never rewritten, except that a person's text can be
								emptied out of it. When a kind of fact changes shape, its
								version goes up and one upcaster is added: a function that reads
								a fact of the version before as one of the next. Each fact is
								read forward to the current version whenever it is read.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							In a module, one part of the project and the entity it keeps, you
							write the shape of each kind of fact, the state with its{" "}
							<code>apply</code>, and <code>decide</code>.{" "}
							<code>psytogen add module</code> writes the module, and{" "}
							<code>psytogen add entity</code> their first form. The write
							itself is a step of a flow, whose first form{" "}
							<code>psytogen add flow</code> writes: it loads the entity's
							facts, folds them, asks <code>decide</code>, and records what it
							answers, naming the last <code>seq</code> it read.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>
							This site keeps one kind of fact. When a visitor leaves an address
							on the home page's waitlist, the fact <code>WaitlistJoined</code>{" "}
							records that an entry joined, under a random id. The address
							itself is in a table's row and in no fact, so that it can be
							deleted. Here are the fact's shape and the <code>apply</code> that
							folds it, read from the site's source when the site was built.
						</p>
						<figure className="specimen">
							<figcaption className="label">
								TypeScript · <span className="path">{FACTS}</span>
							</figcaption>
							<Code file={FACTS} name="fact" />
						</figure>
						<figure className="specimen">
							<figcaption className="label">
								TypeScript · <span className="path">{STATE}</span>
							</figcaption>
							<Code file={STATE} name="apply" />
						</figure>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							<code>psytogen versions</code> counts, for each kind, how many
							facts the database holds at each version.{" "}
							<code>psytogen check</code> reports a kind whose version has no
							upcaster leading to it, and any write to the facts table that is
							not an addition. The{" "}
							<Word id="observatory-page">observatory page</Word> opens a flow's
							run into the facts it recorded.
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
					<Next after={PAGE.path} />
				</div>
			</div>
		</main>
	);
}
