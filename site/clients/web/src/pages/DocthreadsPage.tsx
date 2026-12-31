import { urls } from "@site/backend/paths/web";
import { ThreadsDiagram } from "../docs/diagrams/ThreadsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { Word } from "../docs/Word.tsx";
import { Reference } from "../Reference.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docthreads());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocthreadsPage() {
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
							A thread is one conversation with an agent, carried across the
							segments it is cut into. A segment is one{" "}
							<Word id="flow">flow</Word>, a function whose{" "}
							<Word id="step">steps</Word> are recorded as{" "}
							<Word id="fact">facts</Word> in its{" "}
							<Word id="journal">journal</Word>, which grows with every message.
							After a set number of messages the segment closes: a next segment
							starts from what the close hands on, and the thread records that
							the next is its holder, the segment holding the conversation now.
						</p>
						<p>
							Other systems call a close compaction. Nothing is removed by it:
							the closed segment is kept whole, and the next reads a summary of
							it and its last few messages in place of the whole. While a step
							asks the model, each piece of text is sent to the page as it
							arrives, by server-sent events, from the server running the flow.
							A piece is never a fact; the step's answer is recorded when the
							step completes.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<ThreadsDiagram />
						<ol className="sequence">
							<li>
								Each message adds to the segment's journal; a generated{" "}
								<Word id="kind">agent type</Word>'s segment answers{" "}
								<code>TURNS</code> messages.
							</li>
							<li>
								Then the segment's last step closes it with{" "}
								<code>continueAs</code>: one write records the next segment's
								first fact, with whatever input the body gives.
							</li>
							<li>
								In a generated agent type that input is the agent's
								configuration, a summary of the conversation so far and the last{" "}
								<code>RECENT</code> messages. A step before the close asks the
								agent's own model for the summary; the next segment shows it
								ahead of those messages.
							</li>
							<li>
								The same write records on the thread, kept under the
								conversation's first id, that the next segment is the holder
								now, and carries over any <Word id="signal">signal</Word>, a
								named message such as the person's, that the closing segment had
								not taken.
							</li>
							<li>
								The closed segment's facts are kept, and its journal completes.
							</li>
							<li>
								A message sent to the first id is recorded for the holder, and a
								page following the first id is carried on into each next
								segment, so the page keeps one id through every close.
							</li>
							<li>
								After <code>SEGMENTS</code> segments the conversation ends
								instead of closing.
							</li>
							<li>
								A conversation started under an older version of the agent type
								is left as it stands, its messages{" "}
								<Word id="wait">waiting</Word>, until{" "}
								<code>psytogen migrate</code> carries it to the newer one, by a
								migration you add. The turns it answered are carried and not
								asked again.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							The close comes with every generated agent type: Psytogen's
							package writes the summary and ends the segment.{" "}
							<code>psytogen add agent-type</code> writes the caps, which you
							may change: on a segment's messages, on the segments, on the
							messages handed on and on what the summaries spend. A summary is
							written by default and may be replaced, by a flow of your own that
							closes in another way. The summaries spend from a budget of their
							own, <code>SUMMARY_BUDGET</code>, apart from each segment's, and
							once it is spent the conversation ends, every message kept. Where
							the model keeps failing, the project holds the conversation for a
							person rather than forget what was said.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>
							This site holds no conversation. Its one flow, the waitlist's,
							records an entry in one step and ends, so it never closes into a
							segment.
						</p>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							The <Word id="observatory-page">observatory page</Word> shows a
							run's thread, its newest segments in order, so a conversation
							reads as one chain, and a trace nests the next segment under the
							step that closed the one before. A chat page following a
							conversation shows each step's text as it streams.
						</p>
					</section>

					<section className="sub" aria-labelledby="reference">
						<h2 id="reference">Reference</h2>
						<div className="ref">
							<Reference path="packages/cli/reference/topics/the-flow-at-run-time.md" />
							<Reference path="packages/cli/reference/topics/project-agent-types.md" />
							<Reference path="packages/cli/reference/topics/project-limits.md" />
							<Reference path="packages/cli/reference/topics/project-flows.md" />
							<Reference path="packages/cli/reference/topics/project-client.md" />
							<Reference path="packages/cli/reference/commands/add-agent-type.md" />
						</div>
					</section>
					<Next after={PAGE.path} />
				</div>
			</div>
		</main>
	);
}
