import { urls } from "@site/backend/paths/web";
import { DocFrame, References } from "../docs/DocFrame.tsx";
import { InReference } from "../docs/InReference.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Journal } from "../docs/Table.tsx";
import { Word } from "../docs/Word.tsx";
import { PageLink } from "../PageLink.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docthreads());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocthreadsPage() {
	return (
		<DocFrame
			path={PAGE.path}
			parts={[
				{
					id: "children",
					title: "Start another flow and wait for it",
					body: (
						<>
							<p>
								A <Word id="step">step</Word> can start another{" "}
								<Word id="flow">flow</Word>, its child. The child is started in
								the same write that records the step, so it is started once.{" "}
								<code>started</code> is imported from{" "}
								<code>@psytogen/flow</code>, and <code>pack</code> is the
								child's definition, which has a file of its own.
							</p>
							<Sample name="flowDeliver" code label="TypeScript">
								the parent
							</Sample>
							<Sample name="flowPack" code label="TypeScript">
								the child
							</Sample>
							<ul className="sequence">
								<li>
									A child that ends tells its parent by itself.{" "}
									<code>waitFor</code> with <code>from</code> gives back either
									its result or its error.
								</li>
								<li>
									A child that is only held has not ended, so its parent goes on
									waiting. Give the wait a deadline if that matters.
								</li>
								<li>Ending a parent does not end its children. They run on.</li>
							</ul>
							<Journal
								run="deliver"
								caption="the parent's facts, then the child's"
							/>
						</>
					),
				},
				{
					id: "once",
					title: "Do a thing once",
					body: (
						<>
							<ul className="sequence">
								<li>
									<b>Writes to your own database.</b> What a step writes to the
									project's records is saved together with its result, so it
									happens once. If somebody else changed the same record since
									the step read it, nothing is written and the step runs again.
								</li>
								<li>
									<b>Calls to another system.</b> A payment or a mail is not
									part of that save. If the server stops after the call and
									before the result is recorded, the step makes the call again.
									Where the other system can drop a repeat by its key, send it
									through a delivery, which{" "}
									<InReference file="commands/add-gateway.md">
										psytogen add gateway --delivers
									</InReference>{" "}
									writes. It is a <Word id="gateway">gateway</Word> that gets
									each message under one key, and the key is the same on every
									try.
								</li>
								<li>
									<b>Signals.</b> Send a signal with a key, and sending it again
									changes nothing. Here one click was sent twice:
								</li>
							</ul>
							<Sample name="flowTwice" label="Terminal">
								the same signal sent twice
							</Sample>
							<Journal
								run="inbox"
								caption="what the flow received: one signal"
							/>
							<p>
								Starting is safe to repeat too, because a flow's id is used once
								and a second start under it begins nothing.
							</p>
						</>
					),
				},
				{
					id: "long",
					title: "Go on for a long time",
					body: (
						<>
							<p>
								A flow reads its whole journal on each run, so one that never
								ends closes now and then. Its last step calls{" "}
								<code>continueAs</code> with what the next part needs. One write
								closes this segment and starts the next, which has a journal of
								its own. All the segments together are a thread.
							</p>
							<ul className="sequence">
								<li>
									The first id serves the whole thread. A signal sent to it
									reaches the segment that is open, and one not yet taken is not
									lost.
								</li>
								<li>Closed segments are kept.</li>
								<li>
									A conversation with an agent is such a flow. When it closes,
									the agent's own model writes a summary, and the next segment
									begins with that and the last few messages. If the model keeps
									failing, the conversation is held for a person rather than
									forgotten. <PageLink to={urls.docagents()} /> says more.
								</li>
							</ul>
						</>
					),
				},
				{
					id: "reference",
					title: "Reference",
					body: (
						<References
							files={[
								"topics/the-flow-at-run-time",
								"topics/project-agent-types",
							]}
						/>
					),
				},
			]}
		/>
	);
}
