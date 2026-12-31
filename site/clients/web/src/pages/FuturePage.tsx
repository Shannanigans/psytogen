import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { Word } from "../docs/Word.tsx";
import { PageLink } from "../PageLink.tsx";
import { titleOf } from "../sections.ts";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: future",
	"Not built yet: the operations service, for projects that are deployed, and constellation mode, for several connected Psytogen applications.",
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
					Nothing on this page is built. Today the{" "}
					<Word id="observatory">observatory</Word> looks at one project at a
					time, from an engineer's own copy of it: its code, and the{" "}
					<Word id="journal">journal</Word> of the database it is pointed at.
					The two steps below widen that: first to a service that watches
					projects where they are deployed, then to several applications at
					once.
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
							A project that runs leaves a journal. The operations service is to
							be a separate service that reads the journals of running projects
							and shows them to an engineer: which <Word id="flow">flows</Word>{" "}
							run, which <Word id="wait">wait</Word>, which failed, and what
							they cost.
						</p>
						<p>
							It is to be granted read access to each project. It will not be a{" "}
							<Word id="module">module</Word> of the project, and it will copy
							nothing from it. It will show the same things as the{" "}
							<Word id="map">map</Word>, in the same look.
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
							A constellation is several Psytogen applications that are
							connected. Because each is built in the same structured manner,
							the same reading that draws one application's map can draw them
							together: which application calls which, and where a flow in one
							waits on another.
						</p>
						<p>It is the furthest step and depends on everything before it.</p>
						<p className="aside">
							To hear when Psytogen itself opens, leave an address on the{" "}
							<Link to={urls.home()}>home page</Link>.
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
							Every project is built in one known form, and more could follow
							from that than is built. A branch's <Word id="diff">diff</Word>{" "}
							could be told on its pull request. An <Word id="eval">eval</Word>{" "}
							could be sampled from what really ran. Cost could be told by
							person and by feature.
						</p>
						<p>
							The agents of the operations service are to defend a project as
							well as report on it. In a system of one known form, what belongs
							can be told from what does not. None of this is built.
						</p>
						<p className="aside">
							What is built is under <PageLink to={urls.docs()} />.
						</p>
					</section>
				</div>
			</div>
		</main>
	);
}
