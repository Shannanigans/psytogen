import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { Word } from "../docs/Word.tsx";
import { LIST } from "../list/answer.ts";
import { PageLink } from "../PageLink.tsx";
import { titleOf } from "../sections.ts";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: future",
	"We plan an operations service for projects that are deployed, and constellation mode for several connected applications. Neither is built yet.",
);

export default function FuturePage() {
	return (
		<main>
			<div className="wrap edge-above">
				<svg className="edge" aria-hidden="true" width="100%" height="8">
					<defs>
						<pattern
							id="edge-future"
							width="8"
							height="8"
							patternUnits="userSpaceOnUse"
						>
							<path
								d="M0 7.43 L4 0.5 L8 7.43"
								fill="none"
								stroke="currentColor"
								strokeWidth="1"
							/>
						</pattern>
					</defs>
					<rect width="100%" height="8" fill="url(#edge-future)" />
				</svg>
			</div>

			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Future</div>
					<div className="state future">
						<span role="img" aria-label="not run">
							○
						</span>{" "}
						not built
					</div>
				</div>
				<h1>{titleOf(urls.future())}</h1>
				<p>
					Nothing on this page is built. Today the observatory shows you one
					project at a time. We intend to show you your deployed projects, and
					after that several connected applications at once.
				</p>
				<ul className="steps">
					<li>
						<span>
							<span role="img" aria-label="holds" className="holds">
								●
							</span>{" "}
							built
						</span>
						<span>one project, from its code and its journal</span>
					</li>
					<li className="future">
						<span>
							<span role="img" aria-label="not run">
								○
							</span>{" "}
							future
						</span>
						<span>deployed projects: the operations service</span>
					</li>
					<li className="future">
						<span>
							<span role="img" aria-label="not run">
								○
							</span>{" "}
							future
						</span>
						<span>several connected applications: constellation mode</span>
					</li>
				</ul>
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						<li>
							<a className="nav" href="#the-operations-service">
								The operations service
							</a>
						</li>
						<li>
							<a className="nav" href="#constellation-mode">
								Constellation mode
							</a>
						</li>
						<li>
							<a className="nav" href="#more-from-one-reading">
								More from one reading
							</a>
						</li>
					</ul>
				</nav>

				<div className="subs">
					<section className="sub" aria-labelledby="the-operations-service">
						<div className="label">
							<span role="img" aria-label="not run">
								○
							</span>{" "}
							future
						</div>
						<h2 id="the-operations-service">The operations service</h2>
						<p>
							We plan a separate service that can read all of your deployed
							projects. It will show you which <Word id="flow">flows</Word> are
							running, waiting or failed, and what they cost.
						</p>
					</section>

					<section className="sub" aria-labelledby="constellation-mode">
						<div className="label">
							<span role="img" aria-label="not run">
								○
							</span>{" "}
							future
						</div>
						<h2 id="constellation-mode">Constellation mode</h2>
						<p>
							We plan one <Word id="map">map</Word> for several connected
							applications. It will show you which of them calls which, and
							where a flow in one waits for another.
						</p>
						<p className="aside">
							The <Link to={`${urls.home()}#${LIST}`}>mailing list</Link> will
							tell you when there is news.
						</p>
					</section>
					<section className="sub" aria-labelledby="more-from-one-reading">
						<div className="label">
							<span role="img" aria-label="not run">
								○
							</span>{" "}
							future
						</div>
						<h2 id="more-from-one-reading">More from one reading</h2>
						<p>
							We intend to show a branch's <Word id="diff">diff</Word> on its
							pull request, take <Word id="eval">evals</Word> from real runs,
							and report cost for each person and feature.
						</p>
						<p>
							We want the operations service to have agents that defend your
							project. Every project has one known form, so they may be able to
							tell what does not belong there.
						</p>
						<p className="aside">
							You can read what is built under <PageLink to={urls.docs()} />.
						</p>
					</section>
				</div>
			</div>
		</main>
	);
}
