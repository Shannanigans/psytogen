import { urls } from "@site/backend/paths/web";
import { EvalsDiagram } from "../docs/diagrams/EvalsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { Word } from "../docs/Word.tsx";
import { Reference } from "../Reference.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docevals());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocevalsPage() {
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Docs</div>
				</div>
				<h1>{PAGE.title}</h1>
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						<li>
							<a className="nav" href="#what-it-is">
								What it is
							</a>
						</li>
						<li>
							<a className="nav" href="#how-it-works">
								How it works
							</a>
						</li>
						<li>
							<a className="nav" href="#what-you-write">
								What you write
							</a>
						</li>
						<li>
							<a className="nav" href="#in-this-site">
								In this site
							</a>
						</li>
						<li>
							<a className="nav" href="#what-you-can-see">
								What you can see of it
							</a>
						</li>
						<li>
							<a className="nav" href="#reference">
								Reference
							</a>
						</li>
					</ul>
				</nav>

				<div className="subs">
					<section className="sub" aria-labelledby="what-it-is">
						<h2 id="what-it-is">What it is</h2>
						<p>
							An eval tests a <Word id="flow">flow</Word> against its own past.
							A history is one recorded run of the flow, every{" "}
							<Word id="fact">fact</Word> of its{" "}
							<Word id="journal">journal</Word>, kept in a file beside the eval,
							and each history is a case. A point names a{" "}
							<Word id="step">step</Word> or a <Word id="wait">wait</Word> of
							that run to cut it after. A change names a form of the flow to run
							forward from the cut, such as one that asks another model.
						</p>
						<p>
							Each case, run from one point under one change, ends in a verdict,
							pass or fail, which is compared with the result committed beside
							the eval. So a change in a flow's behaviour shows as a verdict
							that differs, and taking the new behaviour is a change to that
							result, reviewed like any other.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<EvalsDiagram />
						<ol className="sequence">
							<li>
								An eval is declared beside its flow, and its first run records
								the flow's history into a file kept with it.{" "}
								<code>psytogen history</code> writes the same form from a real
								run's journal.
							</li>
							<li>
								The history is cut at each named point, after a step or a wait.
							</li>
							<li>
								From the cut the flow is run forward under each named change,
								one of them, <code>none</code>, changing nothing. The facts
								before the cut come from the record; the steps after it run.
							</li>
							<li>
								Each wait is answered as it was recorded until the run differs,
								and by a stand-in for the person after that; a judge, a model
								that is shown the run, grades it. As generated, the stand-in and
								the judge are scripted until a model is given, so no provider is
								called.
							</li>
							<li>
								The facts after the cut are compared with the recorded ones, and
								the verdict follows the eval's rule for a pass.
							</li>
							<li>
								Each verdict must be the committed one. One that differs fails
								the eval, naming the command that would accept it.
							</li>
							<li>
								Accepting writes the new verdicts into the committed result, to
								review and commit.
							</li>
							<li>
								Evals run only when asked: the unit and integrated tests never
								collect them.
							</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							<code>psytogen add eval</code> writes an eval's file in its flow's{" "}
							<Word id="module">module</Word> and declares it there. The file
							holds the points, the changes, the rule for a pass, the scripted
							person and the judge. Where the flow waits for a person, you write
							that person's answers into it. <code>psytogen eval</code> runs one
							eval, and accepts its result when asked to.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>
							This site holds no eval. Its one flow, the waitlist's, has no
							recorded history and no committed result.
						</p>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							<code>psytogen check</code> counts each declared eval with no
							committed result. The <Word id="map">map</Word> draws each
							module's evals from their committed results. The{" "}
							<Word id="observatory-page">observatory page</Word> opens an eval
							into its points and changes, every run beside the committed
							result, and runs or accepts one from there.
						</p>
					</section>

					<section className="sub" aria-labelledby="reference">
						<h2 id="reference">Reference</h2>
						<div className="ref">
							<Reference path="packages/cli/reference/topics/project-evals.md" />
							<Reference path="packages/cli/reference/commands/add-eval.md" />
							<Reference path="packages/cli/reference/commands/eval.md" />
							<Reference path="packages/cli/reference/commands/history.md" />
							<Reference path="packages/cli/reference/topics/scripts.md" />
						</div>
					</section>
					<Next after={PAGE.path} />
				</div>
			</div>
		</main>
	);
}
