import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import {
	DOC_PAGES,
	type DocPage,
	LIVE_PAGES,
	VOCABULARY_PAGE,
} from "../docs/pages.ts";
import { FeatureRows } from "../FeatureRows.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: how it works",
	"Psytogen's documentation at a high level: its words, then the event store, read models, durable flows, waits, agents and subagents, threads, evals and models, each explained with a diagram, and what a project does once it is live.",
);

const rows = (pages: readonly DocPage[]) =>
	pages.map(({ path, title, says }) => ({
		name: title,
		says,
		docs: [path] as const,
	}));

export default function DocsPage() {
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Docs</div>
				</div>
				<h1>How Psytogen works</h1>
				<p>
					The first page gives Psytogen's words, a sentence or two each. Each
					page after it explains one part of Psytogen at a high level: what it
					is, how it works, with a diagram, what you write, and what you can see
					of it. The last pages are about a project that people are using. The
					detail stays in the reference, which each page links to.
				</p>
				<p>
					To see a project made before reading how it works, begin with{" "}
					<Link to={urls.start()}>Start a project</Link>.
				</p>
			</section>

			<section className="wrap docs-list">
				<FeatureRows features={rows([VOCABULARY_PAGE, ...DOC_PAGES])} linked />
				<h2 id="once-it-is-live">Once it is live</h2>
				<FeatureRows features={rows(LIVE_PAGES)} linked />
			</section>
		</main>
	);
}
