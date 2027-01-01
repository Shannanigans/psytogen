import { urls } from "@site/backend/paths/web";
import { Fragment } from "react";
import { Link } from "react-router";
import { DocFrame, References } from "../docs/DocFrame.tsx";
import { GUARANTEES, type Guarantee } from "../docs/flows.ts";
import { docPage } from "../docs/pages.ts";
import { Table } from "../docs/Table.tsx";
import { Word } from "../docs/Word.tsx";
import { Reference } from "../Reference.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docguarantees());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

const VERDICTS: Readonly<Record<Guarantee["verdict"], string>> = {
	PASS: "Holds",
	PART: "Holds in part",
	FAIL: "Does not hold",
};

const counted = (verdict: Guarantee["verdict"]) =>
	GUARANTEES.filter((each) => each.verdict === verdict).length;

export default function DocguaranteesPage() {
	return (
		<DocFrame
			path={PAGE.path}
			lead={
				<p>
					Temporal is a system for durable execution, and its pages say what it
					promises. Psytogen's tests take {GUARANTEES.length} of those
					sentences, each about a <Word id="flow">flow</Word> or its{" "}
					<Word id="step">steps</Word>, and try one case of each on Psytogen's
					own engine. {counted("PASS")} hold, {counted("PART")} holds in part
					and {counted("FAIL")} do not. The tests keep their data in memory and
					not in Postgres. The second column is all that was tried, and
					Temporal's sentence often says more.
				</p>
			}
			parts={[
				{
					id: "the-guarantees",
					title: "Each guarantee and its result",
					body: (
						<Table
							caption="Printed from the test suite and its committed results"
							columns={[
								"Test",
								"What was tested",
								"Temporal's words",
								"Result",
							]}
							rows={GUARANTEES.map((each) => ({
								key: each.code,
								cells: [
									each.code,
									each.says,
									<Fragment key="words">
										“{each.sentence}” ({each.source})
									</Fragment>,
									each.verdict === "PASS" ? (
										VERDICTS.PASS
									) : (
										<Fragment key="result">
											<span className="fails">{VERDICTS[each.verdict]}</span>.{" "}
											{each.lacks}
										</Fragment>
									),
								],
							}))}
						/>
					),
				},
				{
					id: "the-proof",
					title: "Where the proof is",
					body: (
						<>
							<p>
								Each row is one test of the same name in the first file below,
								and its result is in the second. They are in Psytogen's
								repository and not in the packages you install. In a copy of the
								repository, <code>pnpm parity</code> runs them, and fails if a
								result differs from the one committed.
							</p>
							<div className="ref">
								<Reference path="packages/flow/src/guarantees/guarantees.parity.ts" />
								<Reference path="packages/flow/src/guarantees/guarantees.json" />
							</div>
						</>
					),
				},
				{
					id: "what-it-does-not-say",
					title: "What this does not say",
					body: (
						<>
							<p>
								These tests do not touch Postgres. They cover one case of each
								sentence quoted and nothing else of Temporal, and they measure
								neither speed nor scale. A step that was cut off before its
								result was recorded runs again, so a call to another system can
								be made twice. Read{" "}
								<Link to={`${urls.docthreads()}#once`}>
									how to make that safe
								</Link>
								.
							</p>
							<References files={["topics/scripts", "commands/end"]} />
						</>
					),
				},
			]}
		/>
	);
}
