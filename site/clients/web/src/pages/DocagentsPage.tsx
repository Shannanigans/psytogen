import { urls } from "@site/backend/paths/web";
import { AgentsDiagram } from "../docs/diagrams/AgentsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { Word } from "../docs/Word.tsx";
import { Reference } from "../Reference.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docagents());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocagentsPage() {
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
							An agent is a persona a person talks with. Which agents exist, and
							how each is configured, is data an admin records: its persona, its
							model, its tools, its delegates, the other agents it may hand a
							task to, and its callers, the people and roles it answers: anyone
							else is refused, at a start, at each message and at each
							delegation, even in a conversation already under way. A delegate
							is what other systems call a subagent.
						</p>
						<p>
							How an agent behaves is code, an agent type: a{" "}
							<Word id="flow">flow</Word>, a function whose{" "}
							<Word id="step">steps</Word> are recorded in its{" "}
							<Word id="journal">journal</Word>, that holds one conversation and
							asks a model at each message. A tool is a function the model may
							choose to call. What the <Word id="harness">harness</Word> page
							calls the agent workspace is one rule below: a message sent from a
							page can use only the tools that page names.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<AgentsDiagram />
						<ol className="sequence">
							<li>
								An admin records each agent's configuration as{" "}
								<Word id="fact">facts</Word>.
							</li>
							<li>
								An agent type is one flow, a conversation: it{" "}
								<Word id="wait">waits</Word> for a message from its starter, the
								person who started it, asks the configured model, and loops
								until it is ended or meets a limit, such as a day with no
								message.
							</li>
							<li>
								A start names the agent. The conversation reads that agent's
								configuration once and keeps it for its life.
							</li>
							<li>
								Each ask lists the tools that the agent type's code offers and
								the configuration names. Where a message comes from a page, a
								call of a tool that page does not name is refused before it
								runs. What a person may reach stays each tool's own rule.
							</li>
							<li>A tool the model chooses runs as a recorded step.</li>
							<li>
								A tool marked as needing approval is not run when the model
								chooses it. The agent asks for it and says why, and whoever the
								tool's own rule admits may answer, such as an admin. The
								conversation goes on meanwhile.
							</li>
							<li>
								<code>delegate</code> is such a tool, answered by the person the
								agent acts for. Approved, it starts a child conversation of the
								same agent type for a delegate the configuration names, with
								that delegate's own tools. The child does the one task and
								reports back to a wait of the parent that takes that child's
								report alone.
							</li>
							<li>
								A conversation starts at most <code>DELEGATIONS</code>{" "}
								delegates. One more is refused, and the conversation goes on.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							<code>psytogen add agent</code> writes the{" "}
							<Word id="module">module</Word> that records agents, with the
							calls that configure and retire one.{" "}
							<code>psytogen add agent-type</code> writes an agent type: its
							tools in a file beside it, the models a configuration may name,
							and its caps. The loop itself comes with Psytogen's packages. The
							same code can also run an agent that is always on, which takes
							messages from everybody it answers and does not end by itself.{" "}
							<code>psytogen add page</code> writes a chat page that starts a
							conversation with one agent.
						</p>
						<p>
							Apart from agents, a project can serve its own services to outside
							agents as tools, over the protocol MCP, each written by{" "}
							<code>psytogen add surface</code>. An agent type's own tools are
							not served that way.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>
							This site holds no agent. Its one flow, the waitlist's, records an
							entry and ends: it asks no model and offers no tool.
						</p>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							The <Word id="map">map</Word> draws a flow that asks a model as an
							agent type, with its asks, its tools and its models, a tool that
							needs approval marked with who may give it. The{" "}
							<Word id="observatory-page">observatory page</Word> draws a
							delegate's conversation under the one that started it, and a trace
							holds a span for each tool's run.
						</p>
					</section>

					<section className="sub" aria-labelledby="reference">
						<h2 id="reference">Reference</h2>
						<div className="ref">
							<Reference path="packages/cli/reference/topics/project-agents.md" />
							<Reference path="packages/cli/reference/topics/project-agent-types.md" />
							<Reference path="packages/cli/reference/topics/asks-tools-and-cost.md" />
							<Reference path="packages/cli/reference/topics/project-limits.md" />
							<Reference path="packages/cli/reference/topics/project-mcp.md" />
							<Reference path="packages/cli/reference/commands/add-agent.md" />
							<Reference path="packages/cli/reference/commands/add-agent-type.md" />
						</div>
					</section>
					<Next after={PAGE.path} />
				</div>
			</div>
		</main>
	);
}
