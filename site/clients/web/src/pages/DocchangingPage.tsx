import { urls } from "@site/backend/paths/web";
import { LivePage } from "../docs/LivePage.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docchanging());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocchangingPage() {
	return (
		<LivePage
			path={PAGE.path}
			what={
				<>
					<p>
						A <Word id="flow">flow</Word> is code whose{" "}
						<Word id="step">steps</Word> are recorded, and one started run of it
						is an instance. An instance can stay open for days,{" "}
						<Word id="wait">waiting</Word> for a person, so new code often
						arrives while older instances are unfinished.
					</p>
					<p>
						Each flow states a version in its code, and an instance is only ever
						run by the version it began under. When you change what a flow does
						you raise the version, and you decide what becomes of the instances
						already open: the old code finishes them, they cross to the new
						version, or you end them. A command, the <Word id="plan">plan</Word>
						, checks that you did, and a deploy begins with it.
					</p>
				</>
			}
			example={
				<>
					<p>
						The flow <code>Order.fulfil</code> records an order, then waits for
						an admin's approval. Two orders are waiting. An engineer adds a
						step, <code>stock</code>, before the approval and forgets the
						version. The plan stops the deploy, and the version already live
						goes on serving:
					</p>
					<Sample name="planUnsaid">
						printed by a deploy of a generated project, lines left out at …
					</Sample>
					<p>
						The engineer raises the version to 2, runs{" "}
						<code>psytogen add migration Order.fulfil --from 1</code>, which
						writes how the open instances cross, and asks what would happen to
						each:
					</p>
					<Sample name="migrateDry">
						a shell command and what it printed: nothing is written
					</Sample>
					<p>
						Each order keeps the answer of <code>create</code>, runs{" "}
						<code>stock</code> and waits for its approval again. The next deploy
						carried both.
					</p>
				</>
			}
			how={
				<>
					<li>
						An instance records the version it began under. A server runs the
						instances of the version its own code states and leaves any other
						waiting, with nothing of it lost.
					</li>
					<li>
						When a deploy ends well the project keeps an outline of each flow:
						its input, its waits, and the names, order and conditions of its
						steps. The next plan compares the new code with it.
					</li>
					<li>
						A flow that differs, its version the same, stops the deploy while
						instances of it are open. You raise the version, or name that one
						change as safe in the deploy's script.
					</li>
					<li>
						A flow whose version was raised stops the deploy too, until a
						migration says how its open instances cross, or you say that they
						are to be left waiting.
					</li>
					<li>
						As written, a migration carries every recorded answer, so a finished
						step is not run again. Where the flow's input changed, you write the
						function that makes the new input from the old.
					</li>
					<li>
						<code>psytogen migrate</code> writes nothing unless asked to. It
						replays the new code over each open instance's record and prints
						what would be carried and which step would run first.
					</li>
					<li>
						The deploy's last step carries the open instances across. To let the
						old code finish them instead, keep a server of the old version
						running beside the new one until <code>psytogen versions</code>{" "}
						counts none open.
					</li>
				</>
			}
			not={
				<p>
					The plan does not see what a step does inside, nor a value worked out
					between two steps. If a waiting instance would run differently because
					of one, raise the version yourself. Nor can it tell whether a change
					matters to the instances that are open, so it sometimes stops a
					harmless one. The first deploy has no earlier outline to compare with:
					the plan names the flows it could not compare, and does not stop.
				</p>
			}
			reference={[
				"topics/project-upgrade",
				"commands/plan",
				"commands/add-migration",
				"commands/migrate",
				"commands/versions",
				"commands/end",
			]}
		/>
	);
}
