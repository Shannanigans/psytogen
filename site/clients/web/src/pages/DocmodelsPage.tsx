import { urls } from "@site/backend/paths/web";
import { ModelsDiagram } from "../docs/diagrams/ModelsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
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
							You can change the model without changing the code that asks it,
							and you can see what each answer cost. We supply adapters for
							Google and xAI, and you can write your own for another provider.
							We have never run xAI's on its real models.
						</p>
						<p>
							Your agents can also search your own documents, which are kept in
							your Postgres. The providers of your embedder and your model
							receive the text that they work on.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<ModelsDiagram />
						<ol className="sequence">
							<li>
								Your code asks for a model by name, and <code>models.ts</code>{" "}
								says which provider answers. You need a provider's key only if a
								name uses it.
							</li>
							<li>
								Each ask is a recorded <Word id="step">step</Word> of a{" "}
								<Word id="flow">flow</Word>. After a restart a recorded answer
								is read again, and you do not pay for it twice.
							</li>
							<li>
								The step records the model, the tokens and the price in credits.
								One credit is one US dollar.
							</li>
							<li>
								A long conversation goes on in segments. Each one can spend 0.25
								credits until you change the number, and no call is made once it
								is spent. A limit also holds how many conversations a person can
								start in a day.
							</li>
							<li>
								If a price was wrong, you correct it, and{" "}
								<code>psytogen reprice</code> corrects the calls already
								recorded.
							</li>
							<li>
								For documents, one query searches by meaning and by words
								together, and it finds only what the person may read.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							<code>psytogen add agent-type</code> binds a model and writes the
							limits. <code>psytogen add corpus</code> writes what takes in and
							searches your documents, and <code>psytogen add adapter</code>{" "}
							starts an adapter of your own. This is where a new project binds
							its model.
						</p>
						<Sample name="models" code>
							TypeScript · backend/src/providers/models/models.ts
						</Sample>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>This website asks no model and has no documents to search.</p>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							The <Word id="map">map</Word> shows the models of each{" "}
							<Word id="kind">agent type</Word> and their prices. The{" "}
							<Word id="observatory-page">observatory page</Word> shows what
							each run cost, with the flows that it started. Your tests use a
							scripted model, so they cost nothing.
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
					<Next />
				</div>
			</div>
		</main>
	);
}
