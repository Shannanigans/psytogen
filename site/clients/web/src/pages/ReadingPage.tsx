import { urls } from "@site/backend/paths/web";
import { GuidePage } from "../docs/GuidePage.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: reading what an agent wrote",
	"One branch written by an agent, read from the first command to the last: the check, the diff, the map around one part, and what each cannot see.",
);

const PARTS = [
	{
		id: "is-it-in-form",
		title: "First: does it hold together?",
		body: (
			<>
				<p>
					The branch lets a shop's agent refund an order without asking an
					admin. The first command is <code>psytogen check</code>. It compares
					the code with what the project says of itself, and finds nothing
					wrong.
				</p>
				<Sample name="branchCheck">the check, on the branch</Sample>
				<p>
					That means every part is where it should be and can be read. It does
					not mean the change is wise. The <Word id="check">check</Word> has no
					opinion on who should be allowed to refund an order.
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
					<code>psytogen diff</code> compares the <Word id="map">map</Word> of
					the project on two branches. Each line but the last two is one thing
					that is now different, a plus sign for what is new and a wave for what
					changed. The last two are counts.
				</p>
				<Sample name="changeDiff">the branch against main</Sample>
				<p>
					Three of these follow from what was asked: the agent no longer needs
					approval to refund, anybody signed in may refund, and refunds are
					written to their table. The lines that name <code>Order.tell</code> do
					not. It is the service that writes to a buyer, and no line of it was
					edited. It asks the same rule as the refund does, so opening one
					opened the other.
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
					<code>psytogen map</code>, asked for the parts around one service,
					ends with the files that hold them and the tests beside those files.
					Read closely where the difference named a rule, an approval or a
					write. Here that is <code>refund.ts</code>, which is in the list, and
					two files that are not: the agent's list of tools and the rule, which
					the lines on approval and on who is admitted point to.
				</p>
				<Sample name="branchFiles" columns>
					the end of what the map says around the refund
				</Sample>
				<p>
					<code>psytogen view</code> serves the same map as a page on your own
					machine, for looking around rather than asking for one part.
				</p>
			</>
		),
	},
	{
		id: "send-back",
		title: "Last: send back what should not stay",
		body: (
			<>
				<p>
					Having read this, the engineer keeps the table of refunds and decides
					that an admin should go on approving. The open rule and the missing
					approval go back to the agent. It restores both, and the same command
					shows what is left.
				</p>
				<Sample name="branchSentBack">the branch, corrected</Sample>
				<p>
					Only the new table is left. An admin still decides each refund, and
					the service that writes to buyers is as it was.
				</p>
			</>
		),
	},
	{
		id: "what-they-cannot-see",
		title: "What each cannot see",
		body: (
			<ul className="plain">
				<li>
					The check cannot tell whether the code does what you wanted. The
					project's tests and your own reading do that.
				</li>
				<li>
					The difference compares structure. We turned a condition round in the
					function that decides whether an order may be refunded, and it printed
					no difference.
				</li>
				<li>
					The map draws code written in Psytogen's form. A file your project
					keeps outside that form is named, and what it does outside the form is
					not drawn.
				</li>
				<li>None of them can say what a model will answer.</li>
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
					An agent can write a branch faster than anybody can read it line by
					line. This page follows one small branch the way an engineer would,
					with three commands, and decides what to keep. The project is a shop
					made for these pages, by Psytogen's commands and then by hand, and
					each output is what the command printed.
				</p>
			}
			parts={PARTS}
		/>
	);
}
