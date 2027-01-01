import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { DocFrame, References } from "../docs/DocFrame.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Journal } from "../docs/Table.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docchanging());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocchangingPage() {
	return (
		<DocFrame
			path={PAGE.path}
			lead={
				<p>
					A <Word id="flow">flow</Word> can wait for days, so new code often
					arrives while older <Word id="instance">instances</Word> are
					unfinished. Each flow states a <Word id="version">version</Word>, and
					an instance is only run by code of the version it began under. Under
					any other version it waits, and it loses nothing.
				</p>
			}
			parts={[
				{
					id: "change-it",
					title: "1. Change the code, raise the version",
					body: (
						<p>
							The approval flow of{" "}
							<Link to={`${urls.docwaits()}#signals`}>
								the page on messages
							</Link>{" "}
							gains a last <Word id="step">step</Word> above its last{" "}
							<code>return</code>,{" "}
							<code>
								{
									'yield* step("notify", Effect.succeed({ result: { told: input.id } }))'
								}
							</code>
							, and its version goes from 1 to 2. Raise it for any change that a
							waiting instance would not follow. One instance is waiting for its
							approval.
						</p>
					),
				},
				{
					id: "ask-the-plan",
					title: "2. Ask what a deploy would meet",
					body: (
						<>
							<p>
								The <Word id="plan">plan</Word> reads the database you deploy to
								and changes nothing. In a project with <code>add deploy</code>,
								every deploy begins with the plan and stops if the plan says so.
							</p>
							<Sample name="flowPlanStops" label="Terminal">
								the plan, which would stop the deploy
							</Sample>
						</>
					),
				},
				{
					id: "say-how",
					title: "3. Say how open instances cross",
					body: (
						<>
							<Sample name="flowMigration" label="Terminal">
								adding a migration from version 1
							</Sample>
							<p>
								As written, it carries every recorded result, so a finished step
								is not run again. If the flow's input changed, you write the
								function that makes the new input from the old one. Then look at
								what would happen before you cross.
							</p>
							<Sample name="flowMigrateDry" label="Terminal">
								what would happen: nothing is written
							</Sample>
						</>
					),
				},
				{
					id: "cross",
					title: "4. Carry them across",
					body: (
						<>
							<p>
								The steps that <code>add deploy</code> writes end with this
								crossing. By hand, you run the same command and tell it to
								write.
							</p>
							<Sample name="flowMigrate" label="Terminal">
								the crossing
							</Sample>
							<Sample name="flowPlanGoes" label="Terminal">
								the plan, now clear
							</Sample>
							<p>
								The instance goes on as <code>#2</code>. <code>price</code> was
								carried and is not run again, and its wait kept its deadline.
								Once approved, it ran the new step:
							</p>
							<Journal run="migrated" caption="the instance at version 2" />
							<p>
								There are two other ways. Keep a server of the old version
								beside the new until <code>psytogen versions</code> counts none
								open. You can also end the instances with{" "}
								<code>psytogen end</code>.
							</p>
						</>
					),
				},
				{
					id: "what-is-compared",
					title: "If you forget the version",
					body: (
						<>
							<p>
								Each deploy that ends well keeps an outline of each flow. The
								next plan compares a flow with its outline when the version is
								the same and instances are open, and stops the deploy if they
								differ:
							</p>
							<Sample name="planUnsaid" label="Terminal">
								printed by a deploy of a generated project, lines left out at …
							</Sample>
							<ul className="sequence">
								<li>
									<b>Compared.</b> The plan compares the input, the waits and
									who answers each. It also compares the body in order, by the
									names of its steps, the text of its timers and waits, and the
									conditions around them.
								</li>
								<li>
									<b>Not compared.</b> The plan does not see what a step does
									inside, or a value worked out between two steps. Raise the
									version yourself for these.
								</li>
								<li>
									<b>Never compared.</b> Psytogen itself writes the body of a
									conversation with an agent and of a delivery to another
									system, and the plan leaves both out.
								</li>
								<li>
									With no outline kept, as at the first deploy, the plan names
									the flow and does not stop.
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
								"topics/project-upgrade",
								"commands/plan",
								"commands/add-migration",
								"commands/migrate",
								"commands/versions",
								"commands/end",
							]}
						/>
					),
				},
			]}
		/>
	);
}
