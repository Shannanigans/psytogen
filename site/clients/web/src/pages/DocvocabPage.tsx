import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { Next } from "../docs/Next.tsx";
import { docPage, VOCABULARY_PAGE } from "../docs/pages.ts";
import { VOCABULARY } from "../docs/words.ts";
import { Says } from "../FeatureRows.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta("Psytogen: vocabulary", VOCABULARY_PAGE.says);

const TITLES: Readonly<Record<string, string>> = {
	[urls.harness()]: "The harness",
	[urls.observatory()]: "The observatory",
	[urls.future()]: "Where the observatory goes next",
};

function titleOf(path: string): string {
	const [page = ""] = path.split("#");
	return TITLES[page] ?? docPage(page).title;
}

export default function DocvocabPage() {
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Docs</div>
				</div>
				<h1>{VOCABULARY_PAGE.title}</h1>
				<p>
					The words Psytogen uses as its own, each in a sentence or two, in the
					order a newcomer meets them. Each names the page that says more.
				</p>
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						{VOCABULARY.map(({ id, title }) => (
							<li key={id}>
								<a className="nav" href={`#${id}`}>
									{title}
								</a>
							</li>
						))}
					</ul>
				</nav>

				<div className="subs">
					{VOCABULARY.map((group) => (
						<section className="sub" aria-labelledby={group.id} key={group.id}>
							<h2 id={group.id}>{group.title}</h2>
							<dl className="features words">
								{group.words.map((entry) => (
									<div className="feature" id={entry.id} key={entry.id}>
										<dt>{entry.word}</dt>
										<dd>
											<Says text={entry.says} />
											{"page" in entry ? (
												<>
													{" "}
													<span className="also">
														More:{" "}
														<Link to={entry.page}>{titleOf(entry.page)}</Link>
													</span>
												</>
											) : null}
										</dd>
									</div>
								))}
							</dl>
						</section>
					))}
					<Next after={urls.docvocab()} />
				</div>
			</div>
		</main>
	);
}
