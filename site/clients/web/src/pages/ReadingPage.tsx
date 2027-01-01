import { urls } from "@site/backend/paths/web";
import { GuidePage } from "../docs/GuidePage.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: reading what an agent wrote",
	"Three commands tell you whether a branch written by an agent holds together, what it changes and which files you should read.",
);

const PARTS = [
	{
		id: "is-it-in-form",
		title: "First: does it hold together?",
		body: (
			<>
				<p>
					The branch lets the project's agent refund an order without asking an
					admin. <code>psytogen check</code> finds that every part is declared
					and can be read.
				</p>
				<Sample name="branchCheck">the check, on the branch</Sample>
				<p>
					The <Word id="check">check</Word> does not judge whether the change is
					wise.
				</p>
			</>
		),
	},
	{
		id: "what-changed",
		title: "Second: what does it change?",
		body: (
			<>
				<p>
					<code>psytogen diff</code> shows what changes in the{" "}
					<Word id="map">map</Word>.
				</p>
				<Sample name="changeDiff">the branch against main</Sample>
				<p>
					Anybody signed in may now make a refund, and the agent needs no
					approval. The <Word id="diff">diff</Word> also shows a change that
					nobody asked for. <code>Order.tell</code> writes to buyers, and it is
					now open to everybody signed in, because it uses the same rule.
				</p>
			</>
		),
	},
	{
		id: "what-to-read",
		title: "Third: which files are worth reading?",
		body: (
			<>
				<p>
					<code>psytogen map</code> lists the files and tests around the refund.
					You also read the rule and the agent's list of tools, because the diff
					points to them.
				</p>
				<Sample name="branchFiles" columns>
					the end of what the map says around the refund
				</Sample>
			</>
		),
	},
	{
		id: "send-back",
		title: "Last: send back what should not stay",
		body: (
			<>
				<p>
					The engineer keeps the new table of refunds and sends the rest back.
					After the agent corrects it, the diff shows only the table.
				</p>
				<Sample name="branchSentBack">the branch, corrected</Sample>
			</>
		),
	},
	{
		id: "what-they-cannot-see",
		title: "What each cannot see",
		body: (
			<ul className="plain">
				<li>The check cannot tell whether the code does what you wanted.</li>
				<li>
					The diff compares structure. We reversed a condition inside a
					function, and it showed nothing.
				</li>
				<li>
					The map names a file outside Psytogen's form, but it does not draw
					what the file does.
				</li>
				<li>
					None of them can say what a model will answer. You test that with an
					eval.
				</li>
			</ul>
		),
	},
];

export default function ReadingPage() {
	return (
		<GuidePage
			path={urls.reading()}
			lead={
				<p>
					An agent can write a branch faster than you can read it. Three
					commands tell you whether it holds together, what it changes and which
					files you should read. Here we use them on a small branch of an
					example project that handles orders.
				</p>
			}
			parts={PARTS}
		/>
	);
}
