import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { Next } from "../docs/Next.tsx";
import { Word } from "../docs/Word.tsx";
import { FeatureRows } from "../FeatureRows.tsx";
import { CODING_AGENT, GROUPS } from "../features.ts";
import { titleOf } from "../sections.ts";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: the harness, tools for agents",
	"Psytogen's two harnesses: its command line for the coding agent that builds a project, and the runtime for the agents a project runs.",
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
					A harness is what an agent works inside: everything around the model
					that makes its work dependable. Psytogen has two. One is for the
					coding agent that builds your project: Psytogen's own command line.
					The other is for the agents your project runs, and your engineers
					define it.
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
							The agent that writes your project works through one command line,{" "}
							<code>psytogen</code>. It starts from a working shape instead of a
							blank file, and it can tell for itself whether what it wrote still
							fits.
						</p>
						<p>
							Before it changes one part, it can ask for that part of the{" "}
							<Word id="map">map</Word> in place of reading files: what the part
							uses, what uses it, and the files and tests that hold it.
						</p>
						<FeatureRows features={CODING_AGENT} />
						<p className="aside">
							The <Word id="check">check</Word> it runs is the{" "}
							<Word id="observatory">observatory</Word>'s: see{" "}
							<Link to={`${urls.observatory()}#the-check`}>
								the observatory
							</Link>
							.
						</p>
					</section>

					<section className="sub" aria-labelledby="execution">
						<div className="label">For the agents you build</div>
						<h2 id="execution">Execution</h2>
						<p>
							A <Word id="flow">flow</Word> is code that records each{" "}
							<Word id="step">step</Word> as it runs, so it can stop and carry
							on. That is what lets an agent's work outlive a crash, a deploy or
							a long <Word id="wait">wait</Word>.
						</p>
						<FeatureRows features={GROUPS.execution} linked />
					</section>

					<section className="sub" aria-labelledby="agents">
						<div className="label">For the agents you build</div>
						<h2 id="agents">Agents</h2>
						<p>
							An agent's behaviour is written as code, an{" "}
							<Word id="kind">agent type</Word>, and runs as a flow. It has
							everything a flow has.
						</p>
						<FeatureRows features={GROUPS.agents} linked />
					</section>

					<section className="sub" aria-labelledby="models">
						<div className="label">For the agents you build</div>
						<h2 id="models">Models</h2>
						<p>
							The model is behind a <Word id="port">port</Word>, so the provider
							can change without the agent changing.
						</p>
						<FeatureRows features={GROUPS.models} linked />
					</section>

					<section className="sub" aria-labelledby="knowing-what-happened">
						<div className="label">For the agents you build</div>
						<h2 id="knowing-what-happened">Knowing what happened</h2>
						<p>
							Because every step is recorded, what an agent did is read back
							from the record. Nothing has to be added to the code to see it.
						</p>
						<FeatureRows features={GROUPS.knowingWhatHappened} linked />
					</section>

					<section className="sub" aria-labelledby="data">
						<div className="label">For the agents you build</div>
						<h2 id="data">Data</h2>
						<p>
							What an agent changes is kept as a history, and what it knows is
							retrieved from a <Word id="corpus">corpus</Word> the project owns.
						</p>
						<FeatureRows features={GROUPS.data} linked />
					</section>
					<Next />
				</div>
			</div>
		</main>
	);
}
