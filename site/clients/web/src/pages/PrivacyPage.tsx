import { type LoaderFunctionArgs, useLoaderData } from "react-router";
import { pageMeta, S_MAXAGE } from "../seo/site.ts";
import { LeaveForm } from "../WaitlistForm.tsx";
import { loadPrivacy } from "./PrivacyPage.server.ts";

export function loader({ context }: LoaderFunctionArgs) {
	return loadPrivacy(context);
}

export const meta = pageMeta(
	"Psytogen: what this site keeps about you",
	"What this site keeps of an address given to its waitlist, why, and how to take it off.",
);

/** No stale answer after `S_MAXAGE`, as other public pages allow: a cache would go on showing a version no longer in force. */
export const headers = () => ({
	"Cache-Control": `public, s-maxage=${S_MAXAGE}`,
});

/** The policy's text is paragraphs alone, a blank line between two. */
export const paragraphsOf = (text: string): string[] =>
	text
		.split(/\n\s*\n/)
		.map((each) => each.trim())
		.filter((each) => each !== "");

export default function PrivacyPage() {
	const policy = useLoaderData<typeof loader>();
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">
						Version {policy.version} · from {policy.from}
					</div>
				</div>
				<h1>What this site keeps about you</h1>
				{paragraphsOf(policy.text).map((each) => (
					<p key={each}>{each}</p>
				))}
			</section>
			<LeaveForm />
		</main>
	);
}
