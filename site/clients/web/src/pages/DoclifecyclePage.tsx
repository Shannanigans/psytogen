import { urls } from "@site/backend/paths/web";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { DocFrame, References } from "../docs/DocFrame.tsx";
import { LifecycleDiagram } from "../docs/diagrams/LifecycleDiagram.tsx";
import { LIFECYCLE } from "../docs/flows.ts";
import { InReference } from "../docs/InReference.tsx";
import { docPage } from "../docs/pages.ts";
import { Table } from "../docs/Table.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.doclifecycle());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export const MEANS: Readonly<Record<string, string>> = {
	open: "The flow is between two steps. Every flow begins here, before the worker first runs it.",
	running: "A step has started and its result is not recorded yet.",
	retrying: "A step's try failed, and the step has another try left.",
	waiting: "The flow has stopped at a wait until a time or a message comes.",
	failing:
		"A run failed. The worker runs it again after 1, 2, 4, then 8 seconds.",
	held: "The flow has stopped until somebody acts.",
	completed: "The body returned, and its result is recorded.",
	failed: "The body failed for good, as when a step marked final is refused.",
	ended: "Somebody ended it from outside.",
	closed: "The flow goes on in a next segment, which has a journal of its own.",
};

/** A state's moves, those of one cause together. */
function movesFrom(state: string) {
	const by = new Map<string, string[]>();
	const rare: string[] = [];
	for (const { from, to, usual, causes } of LIFECYCLE.moves) {
		if (from !== state) continue;
		if (!usual) {
			rare.push(to);
			continue;
		}
		const cause = causes.join(", or ");
		by.set(cause, [...(by.get(cause) ?? []), to]);
	}
	if (by.size + rare.length === 0) return "nowhere";
	return (
		<ul>
			{[...by].map(([cause, to]) => (
				<li key={cause}>
					<b>{to.join(", ")}</b>: {cause}
				</li>
			))}
			{rare.length > 0 && <li>also allowed: {rare.join(", ")}</li>}
		</ul>
	);
}

const command = (name: string): ReactNode => (
	<InReference file={`commands/${name}.md`}>
		<code>psytogen {name}</code>
	</InReference>
);

export default function DoclifecyclePage() {
	return (
		<DocFrame
			path={PAGE.path}
			lead={
				<p>
					A started <Word id="flow">flow</Word> is always in one of{" "}
					{LIFECYCLE.states.length} states. The state is worked out from the
					flow's journal, and <code>psytogen view</code> shows it for each.
				</p>
			}
			parts={[
				{
					id: "the-states",
					title: "Every state and move",
					body: (
						<>
							<LifecycleDiagram />
							<Table
								caption="The states and moves, read from the installed engine"
								columns={["State", "What it means", "Where it goes, and why"]}
								rows={LIFECYCLE.states.map(({ state }) => ({
									key: state,
									cells: [state, MEANS[state], movesFrom(state)],
								}))}
							/>
							<p>
								The moves with a reason are those of a flow that does one thing
								at a time. <em>Also allowed</em> are the others the engine's own
								rules admit. A body that runs two <Word id="step">steps</Word>{" "}
								at once can make some of them. The rest, such as failed to
								completed, only settle how a journal that holds both facts is
								read.
							</p>
						</>
					),
				},
				{
					id: "what-to-do",
					title: "What to do about each",
					body: (
						<dl className="features">
							<div className="feature">
								<dt>Waiting</dt>
								<dd>
									You usually do nothing, because the time or the message will
									move it. If its code has moved to a newer version,{" "}
									{command("migrate")} carries it there. {command("end")} stops
									it for good.
								</dd>
							</div>
							<div className="feature">
								<dt>Held</dt>
								<dd>
									A flow is <Word id="held">held</Word> when five runs in a row
									failed, or when the code cannot go on because a step has no
									tries left or a budget is spent. Fix the cause, and then{" "}
									{command("resume")} runs it from where it stood.{" "}
									{command("migrate")} carries it to corrected code of a new
									version, and {command("end")} gives it up.
								</dd>
							</div>
							<div className="feature">
								<dt>Failed</dt>
								<dd>
									It will not run again by itself. If the failure was a mistake
									in the code, {command("migrate")} begins it again from the
									step you name, and it keeps the earlier results.
								</dd>
							</div>
							<div className="feature">
								<dt>Ended</dt>
								<dd>
									{command("end")} did this, with the reason you gave. It cannot
									be resumed and its id is not used again. Start the work under
									another id. The exception is a flow that the worker keeps
									going by itself, as in{" "}
									<Link to={`${urls.docwaits()}#repeat`}>
										a job that repeats
									</Link>
									. {command("migrate")} begins such a flow again.
								</dd>
							</div>
							<div className="feature">
								<dt>Stuck, and none of these</dt>
								<dd>
									The worker finds what is due from one row for each flow. If a
									row was edited by hand it can be wrong. {command("refold")}{" "}
									compares each row with its journal and, when told to, corrects
									it.
								</dd>
							</div>
						</dl>
					),
				},
				{
					id: "reference",
					title: "Reference",
					body: (
						<References
							files={[
								"topics/the-flow-at-run-time",
								"topics/project-flows",
								"commands/resume",
								"commands/end",
								"commands/migrate",
								"commands/refold",
							]}
						/>
					),
				},
			]}
		/>
	);
}
