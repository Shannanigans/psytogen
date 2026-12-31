import { urls } from "@site/backend/paths/web";
import { Next } from "../docs/Next.tsx";
import { Explorer } from "../explorer/Explorer.tsx";
import { titleOf } from "../sections.ts";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: every command and the files it writes",
	"Each psytogen command beside a generated project: the files it writes, and its reference in full.",
);

export default function DocrootPage() {
	return (
		<main>
			<h1 className="unseen">{titleOf(urls.docroot())}</h1>
			<Explorer />
			<div className="wrap">
				<Next />
			</div>
		</main>
	);
}
