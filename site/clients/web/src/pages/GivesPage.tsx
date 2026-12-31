import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { GuidePage } from "../docs/GuidePage.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: what consolidation gives",
	"Six things that follow when every layer of a project knows the others: one commit, questions across layers, erasure and deploys, one journal, one shape, one recipe.",
);

const PARTS = [
	{
		id: "one-commit",
		title: "Work and its record land together",
		body: (
			<>
				<p>
					A <Word id="step">step</Word> of a <Word id="flow">flow</Word> often
					has three things to write: the <Word id="fact">fact</Word> of what
					happened, a message to a person or to another flow, and the row a page
					reads. In Psytogen they land in one database commit, or none of them
					does. You write no table of messages still to send, and no key to stop
					a step that runs twice from writing twice.
				</p>
				<p>
					Below, the step named confirm has confirmed an order and told its
					buyer. The last column is the number Postgres gave each commit. The
					message in the buyer's inbox, the order's fact, the record that the
					step completed and the row of orders, the table a page reads, all
					carry <code>2939264</code>. A table like orders can also be kept a
					moment behind the facts, outside that commit: you say which when you
					add it.
				</p>
				<Sample name="oneCommit" columns>
					two queries of the database, after one run in a shop
				</Sample>
				<p>
					A call to a system outside the database is not part of that commit. If
					the server dies between the two, the step runs again, and so does the
					call.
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
					Which of an agent's tools can end up sending mail? The answer passes
					through a tool, the function behind it and the code that calls the
					mail system. Psytogen calls that function a service, and the code that
					reaches outside a gateway. A gateway states whether it sends and what
					it reaches. The rest is read from the code, so one command follows the
					line from end to end.
				</p>
				<Sample name="aroundGateway">
					what is joined to the gateway for the shop's mail, all but its files
				</Sample>
				<p>
					The same command, given a table's name, answers which routes and which
					tools can write to that table.
				</p>
			</>
		),
	},
	{
		id: "every-layer",
		title: "Some work needs every layer to agree",
		body: (
			<>
				<p>
					A deploy is one example. New code meets work the old code began, so{" "}
					<code>psytogen plan</code> compares the two before the new code
					starts. Here a run of the flow is still open and nobody has said how
					it continues under version 2, so the deploy stops.
				</p>
				<Sample name="planStops">
					the plan for a changed flow, one order still open
				</Sample>
				<p>
					Erasing a person is another. Once <code>psytogen add gdpr</code> has
					written it into a project with sign-in, an erasure takes the person's
					text out of the facts, the tables marked as holding it, the files they
					kept and their own conversations with an agent. With{" "}
					<code>psytogen add backup</code> too, somebody erased after a copy of
					the database was made is erased again when the project's own command
					restores that copy. What an agent shared by many people remembers is
					not taken, and the erasure's answer says so.
				</p>
				<p>
					A third is approval: a tool marked for it does not run until somebody
					allowed to has granted the call.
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
					Every flow records its work in the same form, its{" "}
					<Word id="journal">journal</Word>. So the tool that draws a run as a
					trace was written once and works for each flow of each project. So do
					the ones that replay a run in a test, correct the recorded cost of a
					model's answer, and carry an open run to newer code by a change you
					write for that flow.
				</p>
				<Sample name="traceStep">
					one step of the run above, from its trace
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
					Two projects are listed here: a new shop, and this website, which
					keeps a waitlist. In both, a <Word id="module">module</Word> keeps its
					rule on who may do what, its facts and its services under the same
					names. An engineer or a coding agent who has worked in one can look in
					the same places in the other.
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
					A project keeps the list of commands that wrote it, its recipe.{" "}
					<code>psytogen drift</code> runs that list again in a separate
					directory, and names each file the commands wrote that somebody has
					changed or removed since. A file added by hand is not named, since no
					command wrote it. To take a new release, you run the recipe with its
					command line and carry your own work over.
				</p>
				<Sample name="drift" columns>
					the shop: 343 files the commands wrote, 11 of them changed or removed
					since
				</Sample>
			</>
		),
	},
	{
		id: "not-built",
		title: "Not built yet",
		body: (
			<p>
				The <Word id="operations-service">operations service</Word> is planned,
				and nothing of it exists. The direction for its agents is that they
				defend a running system as well as report on it. An immune system works
				by telling what belongs to the body from what does not. A project of one
				known form may allow the same, since what is natural to it can be read
				from its code. The <Link to={urls.future()}>future page</Link> says what
				else is not built.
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
					Psytogen chooses one database, one server framework and one way to
					write each part, so every layer of a project knows the others. Six
					things follow from that. The output shown was printed for these pages,
					cut only where three dots say so. Most of it comes from a small shop,
					made by Psytogen's commands and then changed by hand.
				</p>
			}
			parts={PARTS}
		/>
	);
}
