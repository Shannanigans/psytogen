import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { DocFrame, References } from "../docs/DocFrame.tsx";
import { FLOW_FILES } from "../docs/flows.ts";
import { InReference } from "../docs/InReference.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Journal, Table } from "../docs/Table.tsx";
import { Word } from "../docs/Word.tsx";
import { PageLink } from "../PageLink.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docflows());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

const ORDER = "backend/src/modules/Order/";

const FOR: Readonly<Record<string, string>> = {
	"deps.ts":
		"What the flow is handed, such as how long it pauses. A test hands it other values.",
	"flows.ts": "The module's list of its flows.",
	"flows/fulfil.ts": "The flow. This is the file you write in.",
	"flows/fulfil.test.ts": "Its test, on a store held in memory.",
	"flows/biome.json":
		"The lint rule that refuses the clock, randomness and the network in a flow.",
	"services/make.ts": "What the flow's one step runs: it creates the order.",
	"services/fulfilStart.ts": "Starts the flow.",
	"services/fulfilFollow.ts": "Streams what the flow does, to a page.",
	"services/fulfilList.ts": "Lists the flows a person started.",
	"services/fulfilSignal.ts": "Sends the flow a message.",
};

const FILES = FLOW_FILES.map((file) => file.slice(ORDER.length)).filter(
	(file) => FOR[file] !== undefined,
);

export default function DocflowsPage() {
	return (
		<DocFrame
			path={PAGE.path}
			parts={[
				{
					id: "what-a-flow-is",
					title: "What a flow is",
					body: (
						<>
							<p>
								A <Word id="flow">flow</Word> is a function whose{" "}
								<Word id="step">steps</Word> are recorded in Postgres as they
								finish. If the server stops halfway, another run of the function
								starts from the top, takes the recorded results of the steps
								that finished, and carries on from there.
							</p>
							<p>
								Use one for work that takes several steps and must reach its
								end: charge a card, wait two days for an approval, then ship.
								One started run is an <Word id="instance">instance</Word>, and
								the record of what it did is its journal.
							</p>
						</>
					),
				},
				{
					id: "add-one",
					title: "Add one",
					body: (
						<>
							<p>
								In a project made as <PageLink to={urls.start()} /> shows, add a
								module, the record it keeps, and a flow. If you added them
								there, go on to the next part:
							</p>
							<Sample name="flowAdd" label="Terminal">
								three commands and what they printed
							</Sample>
							<Table
								caption={`The flow's files in ${ORDER}, its other tests left out`}
								columns={["File", "What it is for"]}
								rows={FILES.map((file) => ({
									key: file,
									cells: [<code key="file">{file}</code>, FOR[file]],
								}))}
							/>
						</>
					),
				},
				{
					id: "read-it",
					title: "Read it, step by step",
					body: (
						<>
							<Sample name="flowCode" code label="TypeScript">
								<span className="path">{ORDER}flows/fulfil.ts</span>, as the
								command wrote it
							</Sample>
							<ol className="sequence">
								<li>
									<code>step("create", …)</code> runs a{" "}
									<Word id="service">service</Word>, <code>make</code>, and
									records its result under the name <code>create</code>. What
									the service writes and the step's result are saved together or
									not at all.
								</li>
								<li>
									<code>attempts: 1, final: true</code> says that if the service
									refuses, the flow ends as failed. With neither, a failed step
									fails the run, which is tried again.
								</li>
								<li>
									<code>wait("pause", …)</code> records when it will be over. A
									wait of more than two seconds ends the run, and nothing is
									kept busy meanwhile. A shorter one, as here, is slept out in
									the run.
								</li>
								<li>
									The value returned is recorded as the flow's result, and the
									flow is completed.
								</li>
								<li>
									<code>version</code> is the version of this code, and{" "}
									<code>input</code> what the flow is started with.{" "}
									<code>waits</code> lists the messages it takes and who may
									send each.
								</li>
							</ol>
							<p>
								The body can run from the top again after any wait and any
								crash. So whatever reaches outside, or could answer differently
								next time, goes inside a step: a call outside one is made again
								on each run. A step's result is stored as JSON, so return a date
								as text.
							</p>
							<p>
								To write your own, change this body: more steps, each with a
								name of its own, and between them the waits you need.{" "}
								<PageLink to={urls.docwaits()} /> and{" "}
								<PageLink to={urls.docthreads()} /> have four more flows, each
								written this way and run.
							</p>
						</>
					),
				},
				{
					id: "start-it",
					title: "Start it",
					body: (
						<>
							<p>
								The generated start is a call for a signed-in person. To start
								one from the terminal, offer the same service as a command:
							</p>
							<Sample name="flowCommand" label="Terminal">
								a command of the project's own
							</Sample>
							<p>
								The commands above changed the database's tables and the
								server's code. Run <code>docker compose down</code> and then{" "}
								<code>docker compose up -d --wait</code>, which applies both.
								Then start the flow for order 1:
							</p>
							<Sample name="flowStart" label="Terminal">
								starting it, and the number of facts it recorded for the order
							</Sample>
							<p>
								Starting only records that the flow should run, and answers at
								once. It does not give back the flow's result. The worker, a
								loop inside the project's server, picks the flow up and runs it,
								here within a few seconds. To start another, give another id.
							</p>
						</>
					),
				},
				{
					id: "see-it",
					title: "See what it did",
					body: (
						<>
							<p>
								<code>psytogen trace</code> gives the run as timed spans: the
								flow, its step and its wait. Its usual format is
								OpenTelemetry's; this is the shorter one.
							</p>
							<Sample name="flowTrace" label="Terminal">
								the trace of order 1's flow
							</Sample>
							<p>
								<code>psytogen history</code> gives the journal itself.
								Everything the flow knows is here.
							</p>
							<Sample name="flowHistory" label="Terminal">
								the journal of order 1's flow
							</Sample>
						</>
					),
				},
				{
					id: "a-crash",
					title: "Stop the server partway",
					body: (
						<>
							<p>
								Here the server was killed after the step <code>create</code>{" "}
								was recorded, while the flow waited, and another was started:
							</p>
							<Journal
								run="crash"
								caption="order 3's flow, begun by worker-1 and finished by worker-2"
							/>
							<p>
								<code>create</code> is there once. The second worker took its
								result from the journal and went on. Had the server stopped
								while <code>create</code> was running, before its result was
								recorded, the step would have run again:{" "}
								<Link to={`${urls.docthreads()}#once`}>
									what that means for a call to another system
								</Link>
								.
							</p>
						</>
					),
				},
				{
					id: "reference",
					title: "Reference",
					body: (
						<>
							<p>
								Every file the command writes is in{" "}
								<InReference file="commands/add-flow.md">
									psytogen add flow
								</InReference>
								. A flow can also be started by a recorded fact: the first file
								below, under <em>Reactions</em>.
							</p>
							<References
								files={[
									"topics/project-flows",
									"commands/add-flow",
									"commands/trace",
									"commands/history",
								]}
							/>
						</>
					),
				},
			]}
		/>
	);
}
