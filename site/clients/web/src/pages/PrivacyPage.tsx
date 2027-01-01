import { type LoaderFunctionArgs, useLoaderData } from "react-router";
import { pageMeta, S_MAXAGE } from "../seo/site.ts";
import { loadPrivacy } from "./PrivacyPage.server.ts";

export function loader({ context }: LoaderFunctionArgs) {
	return loadPrivacy(context);
}

export const meta = pageMeta(
	"Psytogen: what this site keeps about you",
	"What this site keeps of an address given to its mailing list, why, and how to take it off.",
);

/** No stale answer after `S_MAXAGE`, as other public pages allow: a cache would go on showing a version no longer in force. */
export const headers = () => ({
	"Cache-Control": `public, s-maxage=${S_MAXAGE}`,
});

export interface Section {
	readonly title: string | undefined;
	readonly paragraphs: readonly string[];
}

/** The policy's text is paragraphs and `## ` headings, a blank line between two, with no mark inside them but `[name](https:…)`. */
export function sectionsOf(text: string): Section[] {
	return text.split(/^## /m).map((part, i) => {
		const [title, ...rest] = i === 0 ? [undefined, part] : part.split("\n");
		return {
			title,
			paragraphs: rest
				.join("\n")
				.split(/\n\s*\n/)
				.map((each) => each.trim())
				.filter((each) => each !== ""),
		};
	});
}

const LINKS = /(\[[^\]]+\]\(https:[^)]+\)|[\w.]+@[\w.]+\w)/;

function Paragraph({ text }: { text: string }) {
	return (
		<p>
			{text.split(LINKS).map((part, i) => {
				if (i % 2 === 0) return part;
				const [, name = part, href = `mailto:${part}`] =
					/^\[(.+)\]\((.+)\)$/.exec(part) ?? [];
				return (
					<a key={part} href={href}>
						{name}
					</a>
				);
			})}
		</p>
	);
}

const DAY = new Intl.DateTimeFormat("en-GB", {
	dateStyle: "long",
	timeZone: "UTC",
});

export default function PrivacyPage() {
	const policy = useLoaderData<typeof loader>();
	const [lead, ...sections] = sectionsOf(policy.text);
	return (
		<main className="privacy">
			<section className="wrap intro">
				<h1>What this site keeps about you</h1>
				{lead?.paragraphs.map((each) => (
					<Paragraph key={each} text={each} />
				))}
				<p className="aside">
					Last changed{" "}
					<time dateTime={policy.from}>
						{DAY.format(new Date(policy.from))}
					</time>
				</p>
			</section>
			<div className="wrap">
				{sections.map(({ title, paragraphs }) => (
					<section className="sub" key={title}>
						<h2>{title}</h2>
						{paragraphs.map((each) => (
							<Paragraph key={each} text={each} />
						))}
					</section>
				))}
			</div>
		</main>
	);
}
