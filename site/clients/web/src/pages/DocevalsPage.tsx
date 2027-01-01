import { urls } from "@site/backend/paths/web";
import { EvalsDiagram } from "../docs/diagrams/EvalsDiagram.tsx";
import { Next } from "../docs/Next.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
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
							You can change a <Word id="flow">flow</Word> or its model and see
							what it does to a run that you have already recorded. An eval runs
							the recording again with your new code, and it compares the result
							with the one that you accepted before.
						</p>
					</section>

					<section className="sub" aria-labelledby="how-it-works">
						<h2 id="how-it-works">How it works</h2>
						<EvalsDiagram />
						<ol className="sequence">
							<li>
								You keep a recorded run as a case. It can be a real run, and for
								one that went wrong you can write down what should have
								happened.
							</li>
							<li>
								The eval goes back to a point in the run that you have named,
								and it runs your code from there.
							</li>
							<li>
								You can try several changes, such as another model, beside a run
								that changes nothing.
							</li>
							<li>
								Each wait is answered as it was in the recording. Once the run
								goes another way, a stand-in answers for the person, and a judge
								scores the run. Both are scripted until you give them a model,
								so they cost nothing at first.
							</li>
							<li>
								A result that differs from the accepted one fails. You mend the
								code or you accept the new result, which is a file that you
								commit.
							</li>
							<li>Evals run only when you ask for them.</li>
						</ol>
					</section>

					<section className="sub" aria-labelledby="what-you-write">
						<h2 id="what-you-write">What you write</h2>
						<p>
							<code>psytogen add eval</code> writes the eval of a flow. We added
							a <Word id="step">step</Word> to a flow and ran its eval, which
							had passed before.
						</p>
						<Sample name="evalDiffers">
							the edit, then what psytogen eval printed, lines left out at …
						</Sample>
						<p>
							Two of the four runs now differ, because they reach the new step.
							The other two stop before it.
						</p>
					</section>

					<section className="sub" aria-labelledby="in-this-site">
						<h2 id="in-this-site">In this site</h2>
						<p>This website has no eval.</p>
					</section>

					<section className="sub" aria-labelledby="what-you-can-see">
						<h2 id="what-you-can-see">What you can see of it</h2>
						<p>
							The <Word id="observatory-page">observatory page</Word> shows
							every run of an eval beside the accepted result, and you can run
							or accept one there. The <Word id="map">map</Word> shows which
							flows have an eval. <code>psytogen check</code> counts each eval
							that has no accepted result.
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
					<Next />
				</div>
			</div>
		</main>
	);
}
