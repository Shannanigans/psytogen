import { urls } from "@site/backend/paths/web";
import { AgentsDiagram } from "../docs/diagrams/AgentsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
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
							You can give your users an agent that works with your own
							services, and you decide what it may do alone and what a person
							must approve. An admin sets up each agent without a deploy: its
							instructions, its model, its tools and who may talk to it. How an
							agent behaves is code, and we call that an agent type.
						</p>
						<p>
							An agent can hold a conversation with one person, or it can stay
							always on and answer everybody it is allowed to.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<AgentsDiagram />
						<ol className="sequence">
							<li>
								Each conversation is a <Word id="flow">flow</Word>, so it
								carries on after a restart. Each answer and each tool call is a
								recorded <Word id="step">step</Word>.
							</li>
							<li>
								An agent uses only the tools that your code offers and an admin
								has allowed. A tool runs with the rights of the person who
								wrote, unless you let the agent act under a role of its own.
							</li>
							<li>
								A tool can need approval. The agent asks for it and says why,
								and the conversation goes on while it waits. The call then runs
								with the rights of whoever approved it.
							</li>
							<li>
								An agent can hand a task to another agent, which we call a
								delegate, once the person approves. The delegate reports back.
							</li>
							<li>
								An agent knows which page a message came from, and it can use
								only the tools that the page names.
							</li>
							<li>
								A long conversation is summarised and goes on, and an agent can
								recall what was said on earlier days.
							</li>
							<li>
								Each conversation has a budget. It ends when the budget is
								spent, and an always-on agent is held.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							<code>psytogen add agent</code> writes the module that records
							your agents, <code>psytogen add agent-type</code> writes how one
							behaves, and <code>psytogen add page</code> can write its chat
							page. This is what the <Word id="map">map</Word> says of an agent
							type in an example project that handles orders, after we gave it a
							tool that cancels an order.
						</p>
						<Sample name="agentMap">
							printed by psytogen map, lines left out at …
						</Sample>
						<p>
							Outside agents can use your services too, over MCP.{" "}
							<code>psytogen add surface</code> writes each tool.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>This website has no agent.</p>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							The <Word id="observatory-page">observatory page</Word> lists your
							agents, what each may do and what each has spent. It opens a
							conversation step by step, and it shows a delegate's work under
							the conversation that started it.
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
					<Next />
				</div>
			</div>
		</main>
	);
}
