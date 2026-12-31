import { InReference } from "../docs/InReference.tsx";
import { Next } from "../docs/Next.tsx";
import { VOCABULARY_PAGE } from "../docs/pages.ts";
import { VOCABULARY } from "../docs/words.ts";
import { Says } from "../FeatureRows.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta("Psytogen: vocabulary", VOCABULARY_PAGE.says);

const placeOf = (file: string) =>
	file.replace(/^(?:commands|topics)\/|\.md$/g, "").replaceAll("-", " ");

export default function DocvocabPage() {
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Docs</div>
				</div>
				<h1>{VOCABULARY_PAGE.title}</h1>
				<p>
					What Psytogen's words mean, shortened from the place in its reference
					that says so. Each links there.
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
								{group.words.map(({ id, word, says, file, under }) => (
									<div className="feature" id={id} key={id}>
										<dt>
											<Says text={word} />
										</dt>
										<dd>
											<Says text={says} />{" "}
											<span className="also">
												<InReference file={file} under={under}>
													{placeOf(file)}
												</InReference>
											</span>
										</dd>
									</div>
								))}
							</dl>
						</section>
					))}
					<Next />
				</div>
			</div>
		</main>
	);
}
