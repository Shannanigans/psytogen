import { urls } from "@site/backend/paths/web";
import { Next } from "../docs/Next.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { FeatureRows } from "../FeatureRows.tsx";
import { CODING_AGENT, GROUPS } from "../features.ts";
import { titleOf } from "../sections.ts";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: the harness, tools for agents",
	"Your coding agent gets commands that write each part and check it. The agents your project runs survive crashes, ask for approval and record their cost.",
);

export default function HarnessPage() {
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Tools for agents</div>
					<div className="state">
						<span role="img" aria-label="holds" className="holds">
							●
						</span>{" "}
						built
					</div>
				</div>
				<h1>{titleOf(urls.harness())}</h1>
				<p>
					Psytogen has a harness for each kind of agent you work with. Your
					coding agent gets commands that write each part of your project and
					report what does not fit. Your project's own agents can survive a
					crash, wait for approval and stop at a budget.
				</p>
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						<li>
							<a className="nav" href="#coding-agent">
								For the coding agent
							</a>
						</li>
					</ul>
					<div className="label">For the agents you build</div>
					<ul>
						<li>
							<a className="nav" href="#execution">
								Execution
							</a>
						</li>
						<li>
							<a className="nav" href="#agents">
								Agents
							</a>
						</li>
						<li>
							<a className="nav" href="#models">
								Models
							</a>
						</li>
						<li>
							<a className="nav" href="#knowing-what-happened">
								Knowing what happened
							</a>
						</li>
						<li>
							<a className="nav" href="#data">
								Data
							</a>
						</li>
					</ul>
				</nav>

				<div className="subs">
					<section className="sub" aria-labelledby="coding-agent">
						<div className="label">For the coding agent</div>
						<h2 id="coding-agent">Psytogen's command line</h2>
						<p>
							Here one command gave the agent in an example project that handles
							orders a tool that cancels an order. A person must approve each
							call, and the <Word id="check">check</Word> found nothing wrong.
						</p>
						<Sample name="agentTool">
							the command, the line it wrote and the check, lines left out at …
						</Sample>
						<p>
							Your coding agent can also ask the <Word id="map">map</Word> what
							uses a part before changing it, and <code>psytogen diff</code>{" "}
							shows it what its change did.
						</p>
						<FeatureRows features={CODING_AGENT} />
					</section>

					<section className="sub" aria-labelledby="execution">
						<div className="label">For the agents you build</div>
						<h2 id="execution">Execution</h2>
						<p>
							Your agents do their work in <Word id="flow">flows</Word>, and a
							flow carries on after a restart.
						</p>
						<FeatureRows features={GROUPS.execution} linked />
					</section>

					<section className="sub" aria-labelledby="agents">
						<div className="label">For the agents you build</div>
						<h2 id="agents">Agents</h2>
						<p>
							You write an <Word id="kind">agent type</Word> as code. Here{" "}
							<code>actsFor: "sender"</code> means that each tool runs with the
							rights of the person who talks to the agent, or who approved the
							call.
						</p>
						<Sample name="agentType" code>
							<span className="path">
								backend/src/modules/Order/flows/triage.ts
							</span>
							, as the command wrote it
						</Sample>
						<FeatureRows features={GROUPS.agents} linked />
					</section>

					<section className="sub" aria-labelledby="models">
						<div className="label">For the agents you build</div>
						<h2 id="models">Models</h2>
						<p>
							You choose the model that each agent uses, and you can see what it
							spends.
						</p>
						<FeatureRows features={GROUPS.models} linked />
					</section>

					<section className="sub" aria-labelledby="knowing-what-happened">
						<div className="label">For the agents you build</div>
						<h2 id="knowing-what-happened">Knowing what happened</h2>
						<p>
							You can look up what an agent did, and you can test a change
							against it.
						</p>
						<FeatureRows features={GROUPS.knowingWhatHappened} linked />
					</section>

					<section className="sub" aria-labelledby="data">
						<div className="label">For the agents you build</div>
						<h2 id="data">Data</h2>
						<p>
							Your data and the text of your documents are kept in your own
							Postgres database.
						</p>
						<FeatureRows features={GROUPS.data} linked />
					</section>
					<Next />
				</div>
			</div>
		</main>
	);
}
