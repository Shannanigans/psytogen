import { urls } from "@site/backend/paths/web";
import { ModelsDiagram } from "../docs/diagrams/ModelsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { Word } from "../docs/Word.tsx";
import { Reference } from "../Reference.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docmodels());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocmodelsPage() {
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
							A model is the language model an agent asks. Psytogen puts it
							behind a port: one interface a <Word id="flow">flow</Word> calls,
							so the flow's code names no provider, with an adapter behind it
							that speaks to the provider. A flow is a function whose{" "}
							<Word id="step">steps</Word> are recorded in its{" "}
							<Word id="journal">journal</Word>, and an ask is one of its steps,
							so the answer is recorded with what it cost.
						</p>
						<p>
							Retrieval gives a model text found in a project's own documents. A
							corpus is a <Word id="module">module</Word> of such documents. An
							embedding is a vector, a list of numbers standing for a piece of
							text's meaning, so that pieces near in meaning are near as
							vectors. Both are kept in the project's own Postgres.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<ModelsDiagram />
						<ol className="sequence">
							<li>
								A flow asks a model through the port <code>model</code>,
								answered by adapters for Google and xAI; a corpus is embedded
								through a second, <code>embedding</code>, answered by Google's.
								Tests put a scripted model there.
							</li>
							<li>
								For another provider, <code>psytogen add adapter</code> starts
								one of your own. Each adapter is held to its port's contract,
								cases you run by hand against the provider. xAI's has met only a
								stand-in.
							</li>
							<li>
								The project's <code>models.ts</code> binds each model name an
								agent may be given to an adapter. A provider's key is asked for
								only where something is bound to it.
							</li>
							<li>An ask is a step, so a resume reads a recorded answer.</li>
							<li>
								The step records its cost: the model, the tokens in and out, and
								a price in credits, one credit being one US dollar. The
								adapter's rate gives the price, a function of what the call used
								and when it was made.
							</li>
							<li>
								Correct a wrong rate, and <code>psytogen reprice</code> prices
								the recorded calls again, recording each correction beside its
								call once told to.
							</li>
							<li>
								What the conversation has spent since its last close is summed
								before each ask. Once that reaches <code>BUDGET</code> no call
								is made: the conversation ends, or an always-on agent is held.{" "}
								<code>MOST_A_DAY</code> caps a user's starts in a day.
							</li>
							<li>
								A corpus splits each document and keeps the pieces, with their
								vectors, in its index, a <Word id="read-model">read model</Word>{" "}
								on Postgres with pgvector. Retrieval, before an ask or as a
								tool, is one query joining a vector and a text search.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							<code>psytogen add agent-type</code> writes an{" "}
							<Word id="kind">agent type</Word> and the caps on what a
							conversation spends, and binds its model's name in{" "}
							<code>models.ts</code>. <code>psytogen add corpus</code> writes a
							corpus: its documents' <Word id="fact">facts</Word>, their
							ingestion, the index and its retrieval. In a flow's body you ask
							with <code>ask</code> or <code>askUntil</code>, and each ask is
							recorded as a step.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>
							This site calls no model and holds no corpus. Its one flow, the
							waitlist's, records an entry without an ask, so it records no
							cost.
						</p>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							The <Word id="map">map</Word> draws an agent type's models and
							their prices. The{" "}
							<Word id="observatory-page">observatory page</Word> draws each
							run's cost, with that of the flows its steps started. A trace
							carries a call's cost on its step's span: the model, its tokens
							and its credits.
						</p>
					</section>

					<section className="sub" aria-labelledby="reference">
						<h2 id="reference">Reference</h2>
						<div className="ref">
							<Reference path="packages/cli/reference/topics/asks-tools-and-cost.md" />
							<Reference path="packages/cli/reference/topics/project-limits.md" />
							<Reference path="packages/cli/reference/topics/project-agent-types.md" />
							<Reference path="packages/cli/reference/topics/project-retrieval.md" />
							<Reference path="packages/cli/reference/commands/add-agent-type.md" />
							<Reference path="packages/cli/reference/commands/add-corpus.md" />
							<Reference path="packages/cli/reference/commands/add-adapter.md" />
							<Reference path="packages/cli/reference/commands/reprice.md" />
						</div>
					</section>
					<Next after={PAGE.path} />
				</div>
			</div>
		</main>
	);
}
