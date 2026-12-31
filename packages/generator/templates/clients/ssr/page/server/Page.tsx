import { headersFor, pageMeta } from "../seo/site.ts";

export const meta = pageMeta("{{Name}}", "The {{name}} page.");

export const headers = headersFor("{{access}}");

export default function {{Name}}Page() {
	return (
		<main>
			<h1>{{Name}}</h1>
		</main>
	);
}
