import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { GuideRows } from "../docs/GuidePage.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { FeatureRows } from "../FeatureRows.tsx";
import {
	CODING_AGENT,
	OBSERVATORY,
	ONCE_LIVE,
	PROJECT_AGENTS,
} from "../features.ts";
import { headersFor, pageMeta } from "../seo/site.ts";
import { WaitlistForm } from "../WaitlistForm.tsx";

export const meta = pageMeta(
	"Psytogen: harnesses for agents, observatories for engineers",
	"Psytogen is a consolidated, opinionated stack for building agentic systems, and the bird's-eye view that consolidation makes possible.",
);

export const headers = headersFor("anyone");

export default function HomePage() {
	return (
		<main>
			<section className="wrap intro">
				<div className="label">One change, read two ways</div>
				<h1>
					See what a change opens and what it writes before you read its code.
				</h1>
				<p>
					When agents write the code, what runs short is an engineer's
					understanding of what was built. Below, a coding agent changed four
					lines of a small shop, in three files, so that the shop's own agent
					could refund an order without asking. The shop was made for these
					pages, by Psytogen's commands and then by hand.
				</p>
				<Sample name="change" code>
					the change, cut to its lines
				</Sample>
				<p>
					This is what <code>psytogen diff</code> says the change does. The
					agent no longer asks an admin. Anybody signed in may refund. A table
					that nothing in the shop wrote to is now written. And{" "}
					<code>Order.tell</code>, which writes to a buyer and was not edited,
					is open to anybody signed in as well, because it shares the rule that
					changed. It does not say whether the change is right:{" "}
					<Link to={urls.reading()}>Reading what an agent wrote</Link> follows
					this branch to its end, and says what the command cannot see.
				</p>
				<Sample name="changeDiff">
					the same change, as Psytogen prints it
				</Sample>
			</section>

			<section className="wrap section" aria-labelledby="what-psytogen-is">
				<div className="hero-text">
					<div className="label">01 · What Psytogen is</div>
					<h2 id="what-psytogen-is">
						Harnesses for agents, observatories for engineers.
					</h2>
					<p>
						Psytogen is a consolidated, opinionated stack for building agentic
						systems, and the bird's-eye view that consolidation makes possible.
						Because every project is built in a structured manner, its{" "}
						<Word id="flow">flows</Word>, <Word id="surface">surfaces</Word>,
						pages and <Word id="fact">facts</Word> can be read from the code and
						drawn on one <Word id="map">map</Word>.
					</p>
					<dl className="terms">
						<div>
							<dt className="label">
								<span className="bright">Harness</span> · noun
							</dt>
							<dd>
								What an agent works inside. Psytogen has two: its command line,
								for the coding agent that builds your project, and the runtime
								your engineers define for the agents the project runs.
							</dd>
						</div>
						<div>
							<dt className="label">
								<span className="bright">Observatory</span> · noun
							</dt>
							<dd>
								The place an engineer watches an agentic system from. It shows
								what the agents built and what the system is doing, read from
								the code and its journal, never from a description someone has
								to keep up to date.
							</dd>
						</div>
						<div>
							<dt className="label">
								<span className="bright">Flow</span> · noun
							</dt>
							<dd>
								Code that records each step as it runs, so it can stop and carry
								on after a crash, a deploy or a long wait. An agent runs as one.
							</dd>
						</div>
						<div>
							<dt className="label">
								<span className="bright">Surface</span> · noun
							</dt>
							<dd>
								A way into the system: an HTTP route, a tRPC procedure, a
								command, or a tool, offered to outside agents over MCP or to the
								project's own.
							</dd>
						</div>
						<div>
							<dt className="label">
								<span className="bright">Journal</span> · noun
							</dt>
							<dd>
								The record a project keeps in its database of each step its
								flows took and each fact, a change to its data, in the order
								they happened.
							</dd>
						</div>
					</dl>
				</div>
				<Sample name="mapAround">
					the map around one part of the shop, all but its files
				</Sample>
				<GuideRows />
			</section>

			<WaitlistForm />

			<section className="wrap section" aria-labelledby="why">
				<div className="section-head">
					<div className="label">02 · Why</div>
					<h2 id="why">
						When agents write the code, an engineer needs a bird's-eye view of
						it.
					</h2>
					<p>
						An engineer cannot read every line an agent writes, and read line by
						line, code does not show what the system has become. The bird's-eye
						view does: every <Word id="module">module</Word>, surface, page,
						flow and table, who may reach each, and which flows{" "}
						<Word id="wait">wait</Word> for a person. A branch shows as what it
						adds before any of its code is read, so an engineer decides from
						there what to read closely and what to send back. That view is
						Psytogen's <Word id="observatory">observatory</Word>: the map, the{" "}
						<Word id="check">check</Word>, the <Word id="diff">diff</Word> and
						the <Word id="observatory-page">observatory page</Word>.
					</p>
				</div>
				<div className="section-head">
					<div className="label">What consolidation buys</div>
					<h2 id="advantages">
						One way to build each thing, so the whole can be generated, checked
						and seen.
					</h2>
					<p>
						The view is possible because every project is built in a structured
						manner. Psytogen chooses the parts once and fixes how they join, and
						three things follow.
					</p>
				</div>
				<ul className="advantages">
					<li>
						<div className="label bright">It can be generated</div>
						<p>
							Each part has one shape, so a command writes it, with its{" "}
							<Word id="declaration">declaration</Word> and its tests. An agent
							adds a flow or a page without inventing how one is built.
						</p>
					</li>
					<li>
						<div className="label bright">It can be checked</div>
						<p>
							The shape is known, so code that strays from it is found by a
							command, named with its file, and not left for a reviewer to
							notice.
						</p>
					</li>
					<li>
						<div className="label bright">It can be seen</div>
						<p>
							Every project has the same structure, so the same reading of its
							code draws its map, each time, and nobody keeps the map up to date
							by hand.
						</p>
					</li>
				</ul>
			</section>

			<section className="wrap section" aria-labelledby="features">
				<div className="section-head">
					<div className="label">03 · Features</div>
					<h2 id="features">What Psytogen gives you, on each side.</h2>
				</div>
				<div className="lists">
					<div>
						<div className="list-head">
							<span className="label bright">
								The harness side · for the coding agent
							</span>
							<Link to={urls.harness()}>the harness</Link>
						</div>
						<FeatureRows features={CODING_AGENT} />
					</div>
					<div>
						<div className="list-head">
							<span className="label bright">
								The harness side · for the agents you build
							</span>
							<Link to={urls.harness()}>the harness</Link>
						</div>
						<FeatureRows features={PROJECT_AGENTS} />
					</div>
					<div>
						<div className="list-head">
							<span className="label bright">
								The observatory side · for engineers
							</span>
							<Link to={urls.observatory()}>the observatory</Link>
						</div>
						<FeatureRows features={OBSERVATORY} />
					</div>
					<div>
						<div className="list-head">
							<span className="label bright">Once a project is live</span>
							<Link to={`${urls.docs()}#once-it-is-live`}>the pages</Link>
						</div>
						<FeatureRows features={ONCE_LIVE} />
					</div>
				</div>
			</section>

			<section className="wrap section tools" aria-labelledby="the-tools">
				<h2 id="the-tools" className="label">
					The tools
				</h2>
				<ul className="parts">
					<li className="part">
						<span className="label">04</span>
						<div className="part-body">
							<span className="label">Tools for agents</span>
							<Link className="part-title" to={urls.harness()}>
								The harness
							</Link>
							<span className="part-says">
								Two harnesses: Psytogen's command line for the coding agent, and
								the runtime for the agents your project runs.
							</span>
						</div>
						<span className="state">
							<span role="img" aria-label="holds" className="holds">
								●
							</span>{" "}
							built
						</span>
					</li>
					<li className="part">
						<span className="label">05</span>
						<div className="part-body">
							<span className="label">Tools for engineers</span>
							<Link className="part-title" to={urls.observatory()}>
								The observatory
							</Link>
							<span className="part-says">
								What you watch the system from: the map, the check, the diff
								between two commits, and the observatory page.
							</span>
						</div>
						<span className="state">
							<span role="img" aria-label="holds" className="holds">
								●
							</span>{" "}
							built
						</span>
					</li>
				</ul>
				<svg className="edge" aria-hidden="true" width="100%" height="8">
					<defs>
						<pattern
							id="edge-home"
							width="8"
							height="8"
							patternUnits="userSpaceOnUse"
						>
							<path
								d="M0 7.43 L4 0.5 L8 7.43"
								fill="none"
								stroke="currentColor"
								strokeWidth="1"
							/>
						</pattern>
					</defs>
					<rect width="100%" height="8" fill="url(#edge-home)" />
				</svg>
				<ul className="parts future">
					<li className="part">
						<span className="label">06</span>
						<div className="part-body">
							<Link
								className="part-title"
								to={`${urls.future()}#the-operations-service`}
							>
								The operations service
							</Link>
							<span className="part-says">
								The observatory for projects that are deployed: a separate
								service that reads their journals.
							</span>
						</div>
						<span className="state future">
							<span role="img" aria-label="not run">
								○
							</span>{" "}
							future
						</span>
					</li>
					<li className="part">
						<span className="label">07</span>
						<div className="part-body">
							<Link
								className="part-title"
								to={`${urls.future()}#constellation-mode`}
							>
								Constellation mode
							</Link>
							<span className="part-says">
								Several Psytogen applications, connected, seen together on one
								map.
							</span>
						</div>
						<span className="state future">
							<span role="img" aria-label="not run">
								○
							</span>{" "}
							future
						</span>
					</li>
				</ul>
			</section>
		</main>
	);
}
