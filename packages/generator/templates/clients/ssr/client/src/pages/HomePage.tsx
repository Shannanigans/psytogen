import { headersFor, pageMeta } from "../seo/site.ts";

export const meta = pageMeta("Home", "The home page.");

export const headers = headersFor("anyone");

export default function HomePage() {
	return (
		<main>
			<h1>Home</h1>
		</main>
	);
}
