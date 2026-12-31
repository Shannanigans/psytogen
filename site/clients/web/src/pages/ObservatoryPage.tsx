import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { Next } from "../docs/Next.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { Reference } from "../Reference.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: the observatory, tools for engineers",
	"What an engineer watches an agentic system from: the map, the check, the diff between two commits, and the observatory page.",
);

export default function ObservatoryPage() {
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Tools for engineers</div>
					<div className="state">
						<span role="img" aria-label="holds" className="holds">
							●
						</span>{" "}
						built
					</div>
				</div>
				<h1>The observatory</h1>
				<p>
					An observatory is the place an engineer watches an agentic system
					from. When agents write most of the code, an engineer cannot read
					every line. The observatory shows what was built, read from the code,
					and what it is doing, read from the <Word id="journal">journal</Word>{" "}
					of the database it is pointed at. It is four tools: the map, the
					check, the diff and the observatory page.
				</p>
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						<li>
							<a className="nav" href="#the-map">
								The map
							</a>
						</li>
						<li>
							<a className="nav" href="#the-check">
								The check
							</a>
						</li>
						<li>
							<a className="nav" href="#the-diff">
								The diff
							</a>
						</li>
						<li>
							<a className="nav" href="#the-observatory-page">
								The observatory page
							</a>
						</li>
					</ul>
				</nav>

				<div className="subs">
					<section className="sub" aria-labelledby="the-map">
						<h2 id="the-map">The map</h2>
						<p>
							<code>psytogen map</code> draws what Psytogen read from the code:{" "}
							<Word id="module">modules</Word>, API{" "}
							<Word id="surface">surfaces</Word>, pages,{" "}
							<Word id="flow">flows</Word>, tables, and who may access what. It
							is written as text, as data a program can parse, or as one
							self-contained page.
						</p>
						<Sample name="siteMap" columns>
							text printed by psytogen map, run on this site: its first two
							tables
						</Sample>
						<p>
							Nobody draws this map and nobody keeps it up to date. It is read
							again from the code each time.
						</p>
						<div className="ref">
							<span className="label">Reference</span>
							<Reference path="packages/cli/reference/commands/map.md" />
							<Reference path="packages/cli/reference/topics/readers.md" />
						</div>
					</section>

					<section className="sub" aria-labelledby="the-check">
						<h2 id="the-check">The check</h2>
						<p>
							<code>psytogen check</code> fails when the code drifts from its
							declared structure. Each difference is named, with its file.
						</p>
						<Sample name="checkFails">
							text printed by psytogen check, run on this site with one
							declaration taken out, lines left out at …
						</Sample>
						<p>
							What the code states reliably is read from the code and never
							declared a second time. The declaration holds only what code
							cannot say.
						</p>
						<div className="ref">
							<span className="label">Reference</span>
							<Reference path="packages/cli/reference/commands/check.md" />
							<Reference path="packages/cli/reference/topics/declarations.md" />
						</div>
					</section>

					<section className="sub" aria-labelledby="the-diff">
						<h2 id="the-diff">The diff</h2>
						<p>
							<code>psytogen diff</code> compares the map between two commits. A
							branch is reviewed as what was added, a surface, a page, a flow
							that now <Word id="wait">waits</Word> for a person, before any
							code is read.
						</p>
						<p>
							A long change in the code becomes a short list of what the system
							now does differently.{" "}
							<Link to={urls.reading()}>Reading what an agent wrote</Link>{" "}
							follows one branch, with what each command printed.
						</p>
						<div className="ref">
							<span className="label">Reference</span>
							<Reference path="packages/cli/reference/commands/diff.md" />
						</div>
					</section>

					<section className="sub" aria-labelledby="the-observatory-page">
						<h2 id="the-observatory-page">The observatory page</h2>
						<p>
							<code>psytogen view</code> serves the map as a page on this
							machine, with the project's database beside it: the flows that are
							running, the ones waiting for a person, and the ones failing. In a
							project with agents and sign-in it lists agents and users too.
						</p>
						<p>
							It opens each run into its <Word id="step">steps</Word> and{" "}
							<Word id="fact">facts</Word>, and each <Word id="eval">eval</Word>{" "}
							into its runs beside the committed result. A held run is resumed
							or ended there, a run kept as a new case of an eval, and an eval
							run or accepted, each asking first. It does not reach a deployed
							project, whose database is given no public address:{" "}
							<Link to={urls.docwatching()}>Watching a running project</Link>{" "}
							says what is used there.
						</p>
						<div className="ref">
							<span className="label">Reference</span>
							<Reference path="packages/cli/reference/commands/view.md" />
						</div>
					</section>
					<Next after={urls.observatory()} />
				</div>
			</div>
		</main>
	);
}
