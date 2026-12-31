import { urls } from "@site/backend/paths/web";
import { WaitsDiagram } from "../docs/diagrams/WaitsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { Word } from "../docs/Word.tsx";
import { Reference } from "../Reference.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docwaits());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocwaitsPage() {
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
							A <Word id="flow">flow</Word> is Psytogen's recorded code: each{" "}
							<Word id="step">step</Word> it finishes is kept in its{" "}
							<Word id="journal">journal</Word>, so it can stop partway and
							carry on later. A wait is a point where a flow stops until
							something happens: a timer ends, or a signal comes. A signal is a
							named message sent to one flow, and a person's answer, sent from
							the project's own page, is one.
						</p>
						<p>
							While a flow waits, nothing of it runs, and its journal says what
							it waits for, so it can wait minutes or days and carry on where it
							stopped once the worker, the loop in the server that runs flows,
							picks it up again. This is how a person is kept in the loop.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<WaitsDiagram />
						<ol className="sequence">
							<li>
								A flow lists each wait a signal may answer, and who may answer
								it; a timer is never listed.
							</li>
							<li>
								<code>wait</code> sets a timer, its end fixed once from the
								database's clock. <code>waitFor</code> waits for a signal by
								name. <code>guard</code> runs a check as a recorded step and, if
								it says to pause, waits for a verdict.
							</li>
							<li>
								With no answer yet, the worker lets the flow go, holding nothing
								for it; the flow waits.
							</li>
							<li>
								A signal is sent through the flow's signal call, which refuses a
								name the flow does not list and a caller the wait does not
								admit, records it in the flow's inbox, and runs nothing. Who may
								answer: the starter, anyone signed in, a holder of a named role,
								anyone, or only a <Word id="child-flow">child flow</Word>.
							</li>
							<li>
								The worker is woken, runs the body again from its top, and the
								wait takes the signal into the journal, so no later wait takes
								it.
							</li>
							<li>
								A plain <code>waitFor</code> takes the next signal of its name,
								even one sent before it opened. A guard's pause, or a wait asked
								to be fresh, takes only one recorded after it opened, so a
								second click on an earlier pause approves nothing. Apart from
								that, a signal sent again with the same key, as a caller's
								retry, is recorded once.
							</li>
							<li>
								A wait given a deadline records it once, as it opens. At it, a
								wait for a signal ends timed out, and a guard's pause ends
								refused, failing the flow unless the body catches that.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							<code>psytogen add flow</code> writes a flow with a timer. A wait
							for a person, or a guard, you write by hand in the flow's body,
							and list it with who may answer it. The project's own page sends
							the answer, as a signal, through the flow's signal call.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>
							This site holds no wait. Its one flow, the waitlist's, records an
							entry and ends. It lists one signal, <code>retry</code>, which
							resumes a flow that is held, and no page of the site sends it.
						</p>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							The <Word id="map">map</Word> lists each flow's waits and who may
							answer each, read from the code. <code>psytogen check</code>{" "}
							reports a wait the body opens and does not list. The{" "}
							<Word id="observatory-page">observatory page</Word> shows a run
							that waits and what it waits for, and a trace holds a span for
							each wait.
						</p>
					</section>

					<section className="sub" aria-labelledby="reference">
						<h2 id="reference">Reference</h2>
						<div className="ref">
							<Reference path="packages/cli/reference/topics/project-flows.md" />
							<Reference path="packages/cli/reference/topics/the-flow-at-run-time.md" />
							<Reference path="packages/cli/reference/commands/add-flow.md" />
							<Reference path="packages/cli/reference/commands/map.md" />
						</div>
					</section>
					<Next after={PAGE.path} />
				</div>
			</div>
		</main>
	);
}
