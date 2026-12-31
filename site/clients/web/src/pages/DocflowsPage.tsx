import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { Code } from "../docs/Code.tsx";
import { DurableFlowsDiagram } from "../docs/diagrams/DurableFlowsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { SHOWN } from "../docs/shown.ts";
import { Word } from "../docs/Word.tsx";
import { Reference } from "../Reference.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docflows());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

const JOIN = SHOWN.join.file;

export default function DocflowsPage() {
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
							A flow is a function whose steps are recorded. A step is one piece
							of its work, such as a call to another service or a write to the
							database, and when it finishes its result is kept in the flow's
							journal, the record of what it has done. The journal is kept as{" "}
							<Word id="fact">facts</Word>, records of what happened, in the
							same table as every other <Word id="entity">entity</Word>'s
							history. Starting a flow only records it: the worker, a loop in
							the project's own server, picks it up and runs it; each time is a
							pass.
						</p>
						<p>
							This is durable execution. If the server stops partway, the flow
							carries on at the next pass, and each step the journal holds gives
							back its result and does not run again. Work that takes a payment,{" "}
							<Word id="wait">waits</Word> days for an approval and then ships
							an order is written as one function, from top to bottom.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<DurableFlowsDiagram />
						<ol className="sequence">
							<li>
								A flow is itself an entity: its journal is its own facts.
								Starting one records its first fact and runs nothing in the
								request.
							</li>
							<li>
								The worker, a loop in the server's own process, finds the flow
								when the database wakes it or when it next looks, and runs its
								body.
							</li>
							<li>
								Each step records that it started, does its work, then records
								its result and the facts it writes in one write.
							</li>
							<li>
								Each pass runs the body again from the top: a step the journal
								holds answers with its result and runs nothing; one cut off
								before its result was recorded runs again.
							</li>
							<li>
								Whatever the body does outside a step it does again on each
								pass, so a call that reaches outside, or whose answer can
								change, belongs in a step. A lint rule refuses the clock,
								randomness, the network and Node's modules in flow code; no tool
								finds every such call.
							</li>
							<li>
								A step can start a child flow, which reports back as a{" "}
								<Word id="signal">signal</Word>, a named message, that a wait in
								the parent takes.
							</li>
							<li>
								A pass that fails is tried again after a growing delay; after
								five the flow is held, until <code>psytogen resume</code> lets
								it go on or <code>psytogen end</code> ends it for good.
							</li>
							<li>
								A flow carries a version, changed by hand with its body. A
								started flow is only carried on by its own version's code: under
								another it is left waiting, until <code>psytogen migrate</code>{" "}
								carries it across with its answers.{" "}
								<Link to={urls.docchanging()}>Changing a flow</Link> says how.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							You write the flow's body as one function, each piece of work that
							reaches outside inside a <code>step</code>, and you change its
							version when you change the body in a way a flow already started
							would not follow. <code>psytogen add flow</code> writes a flow's
							first form, with its tests, the lint rule, and the calls that
							start it, follow it and send it a signal.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>
							The home page's waitlist records an entry with a flow of one step,
							which reads the entry's row and facts and, where the row is there
							and the fact is not, records the fact that it joined, naming the
							last <code>seq</code> it read. Here is the body of the service the
							step runs, read from the site's source when the site was built.
						</p>
						<figure className="specimen">
							<figcaption className="label">
								TypeScript · <span className="path">{JOIN}</span>
							</figcaption>
							<Code file={JOIN} name="step" />
						</figure>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							<code>psytogen trace</code> reads one started flow's journal into
							spans, timed pieces of its work, one for the flow, each step and
							each wait, with a child flow under the step that started it, in
							OpenTelemetry's format. The{" "}
							<Word id="observatory-page">observatory page</Word> opens one into
							its spans and facts, and lists the state of each.
						</p>
					</section>

					<section className="sub" aria-labelledby="reference">
						<h2 id="reference">Reference</h2>
						<div className="ref">
							<Reference path="packages/cli/reference/topics/project-flows.md" />
							<Reference path="packages/cli/reference/topics/the-flow-at-run-time.md" />
							<Reference path="packages/cli/reference/commands/add-flow.md" />
							<Reference path="packages/cli/reference/commands/trace.md" />
							<Reference path="packages/cli/reference/commands/resume.md" />
							<Reference path="packages/cli/reference/commands/end.md" />
						</div>
					</section>
					<Next after={PAGE.path} />
				</div>
			</div>
		</main>
	);
}
