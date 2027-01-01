import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { DocFrame, References } from "../docs/DocFrame.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Journal } from "../docs/Table.tsx";
import { Word } from "../docs/Word.tsx";
import { PageLink } from "../PageLink.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docwaits());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocwaitsPage() {
	return (
		<DocFrame
			path={PAGE.path}
			lead={
				<p>
					A <Word id="flow">flow</Word> that waits is not running. Its wait is
					recorded, its run ends, and the worker begins another when the time or
					the message comes, however long that takes and whichever server is up.
					Only a timer of two seconds or less is slept out inside the run.
				</p>
			}
			parts={[
				{
					id: "timers",
					title: "Wait for a time",
					body: (
						<>
							<p>
								This flow runs a <Word id="step">step</Word>, rests for a second
								and then waits two seconds for an answer. It is{" "}
								<code>flows/remind.ts</code>, as{" "}
								<code>pnpm psytogen add flow Order.remind</code> writes it, with
								the body and <code>waits</code> changed. <code>waitFor</code> is
								handed to the body, and <code>step</code> and <code>wait</code>{" "}
								are imported from <code>@psytogen/flow</code>:
							</p>
							<Sample name="flowRemind" code label="TypeScript">
								a step, a timer, then a wait with a deadline
							</Sample>
							<ul className="sequence">
								<li>
									<code>wait(name, duration)</code> gives back nothing. The time
									it is over is worked out once, when it opens, and recorded, so
									a restart does not begin it again. When it has passed, the
									next line runs.
								</li>
								<li>
									It is over at that time or a little after. The worker looks
									for what is due every two seconds, and a server that was down
									carries on when it is back.
								</li>
								<li>
									A step takes no delay of its own. To run one later, put a
									timer before it. The step gives back its own result, as it
									always does.
								</li>
							</ul>
							<Journal
								run="remind"
								caption="the flow above, which nobody answered"
							/>
						</>
					),
				},
				{
					id: "signals",
					title: "Wait for a person",
					body: (
						<>
							<p>
								A message sent to a flow is a signal. The flow lists each signal
								it takes, who may send it and what it carries. A signal from
								anybody else, or one that carries something else, is refused and
								not recorded.
							</p>
							<Sample name="flowApprove" code label="TypeScript">
								waiting two days for an approval
							</Sample>
							<ul className="sequence">
								<li>
									Given a deadline, <code>waitFor</code> gives back either{" "}
									<code>{"{ timedOut: true }"}</code> or the signal's name, what
									it carried and who sent it. Given none, it gives back what the
									signal carried.
								</li>
								<li>
									A signal sent after the flow started and before the wait
									opened is kept, and the wait takes it. Ask for a{" "}
									<code>fresh</code> one to take only what comes later.
								</li>
								<li>
									A signal that comes after the deadline is not taken by that
									wait. It stays for the next wait of its name.
								</li>
								<li>
									A flow waits for one thing at a time. To take either of two
									signals, name the second in <code>or</code>.
								</li>
							</ul>
							<Journal run="approve" caption="the flow above, approved" />
							<p>
								To run these two from a terminal, offer <code>remindStart</code>
								, <code>approveStart</code> and <code>approveSignal</code> as{" "}
								<PageLink to={urls.docflows()} /> offers{" "}
								<code>fulfilStart</code>. Each starts on an order that exists,
								and only its owner may start one. That is the module's{" "}
								<Word id="rule">rule</Word>. Nobody is signed in at a terminal,
								so for these runs <code>mayStart</code> in the module's{" "}
								<code>rule.ts</code> was <code>rule(anyone)</code>.
							</p>
						</>
					),
				},
				{
					id: "repeat",
					title: "Repeat a job",
					body: (
						<>
							<p>
								A repeating job is a flow that loops over a step and a timer.
								This one is from the files that <code>psytogen add backup</code>{" "}
								writes. It copies the database, rests and does it again.
							</p>
							<Sample name="flowSchedule" code label="TypeScript">
								the body of <code>Backup.schedule</code>
							</Sample>
							<p>
								Each round has its own <code>key</code>, since a name may be
								used once in a run. After a hundred rounds the last step starts
								the flow's{" "}
								<Link to={`${urls.docthreads()}#long`}>next segment</Link>, so
								its journal stays short. The module names this flow in{" "}
								<code>standing</code>, so the worker starts it once by itself
								and nobody has to. The step in this loop chooses how long to
								rest, so the next round can be set for an hour of the day.
							</p>
						</>
					),
				},
				{
					id: "reference",
					title: "Reference",
					body: (
						<References
							files={["topics/the-flow-at-run-time", "topics/project-flows"]}
						/>
					),
				},
			]}
		/>
	);
}
