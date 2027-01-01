import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { GuidePage } from "../docs/GuidePage.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: consolidation benefits",
	"Every Psytogen project is built one way, so one command can answer a question about the whole system and a deploy stops when open work has no way on.",
);

const PARTS = [
	{
		id: "one-commit",
		title: "Work and its record land together",
		body: (
			<>
				<p>
					When a <Word id="step">step</Word> of a <Word id="flow">flow</Word>{" "}
					finishes, its result, the messages it sends and the rows your pages
					read can all be saved in one database commit. A crash cannot leave
					half of them behind. In this run, commit <code>2939264</code>{" "}
					confirmed the order and told its buyer.
				</p>
				<Sample name="oneCommit" columns>
					two queries of the database, after one run in the example project
				</Sample>
				<p>
					A call to an outside system is not part of the commit, and it can run
					again after a crash. One backup of the database holds your data and
					every open flow as they were at the same moment.
				</p>
			</>
		),
	},
	{
		id: "questions",
		title: "A question can cross every layer",
		body: (
			<>
				<p>
					You can ask which of an agent's tools are able to send mail. One
					command follows the code from the mail system back to each of them.
				</p>
				<Sample name="aroundGateway">
					what is joined to the gateway for the project's mail, all but its
					files
				</Sample>
				<p>You can also ask which endpoints and tools write to a table.</p>
			</>
		),
	},
	{
		id: "every-layer",
		title: "Some work needs every layer to agree",
		body: (
			<>
				<p>
					<code>psytogen plan</code> stops a deploy when work that the old code
					began has no way to continue. Here one order is still open, and nobody
					has said how it continues under version 2.
				</p>
				<Sample name="planStops">
					the plan for a changed flow, one order still open
				</Sample>
				<p>
					Erasing a person crosses every layer too. Once you add GDPR support,
					an erasure removes their text from facts, marked tables, files and
					their own conversations with agents. It does not change what a shared
					agent remembers.
				</p>
			</>
		),
	},
	{
		id: "one-journal",
		title: "Every journal has one shape",
		body: (
			<>
				<p>
					Every flow records its work in the same form, so you can trace any
					run, replay it in a test, correct its cost or move it to newer code.
				</p>
				<Sample name="traceStep">
					one step of the first run on this page, from its trace
				</Sample>
			</>
		),
	},
	{
		id: "one-shape",
		title: "Every project is laid out alike",
		body: (
			<>
				<p>
					An engineer or a coding agent who has worked in one project knows
					where to look in the next. Both of these keep their rules, facts and
					services under the same names.
				</p>
				<Sample name="twoModules" columns>
					one module from each project
				</Sample>
			</>
		),
	},
	{
		id: "the-recipe",
		title: "A project can be written again",
		body: (
			<>
				<p>
					A project keeps the list of commands that wrote it.{" "}
					<code>psytogen drift</code> runs the list again in another directory
					and names each file that you have changed or removed since.
				</p>
				<Sample name="drift" columns>
					the example project: 343 files the commands wrote, 11 of them changed
					or removed since
				</Sample>
				<p>
					To take a new release, you run the list with its command line and
					carry your own work over.
				</p>
			</>
		),
	},
	{
		id: "not-built",
		title: "Not built yet",
		body: (
			<p>
				We intend to build a service that watches deployed projects. The{" "}
				<Link to={urls.future()}>future page</Link> says more.
			</p>
		),
	},
];

export default function GivesPage() {
	return (
		<GuidePage
			path={urls.gives()}
			lead={
				<p>
					Every Psytogen project uses one database, one server framework and one
					way to write each part. Because of that, one command can answer a
					question about your whole system, and it works in every project you
					build. You run no separate workflow server, queue or vector database.
					Most of the output below comes from an example project that handles
					orders.
				</p>
			}
			parts={PARTS}
		/>
	);
}
