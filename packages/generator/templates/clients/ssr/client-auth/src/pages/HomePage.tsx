// psytogen:home-imports
import { type LoaderFunctionArgs, useLoaderData } from "react-router";
import { headersFor, pageMeta } from "../seo/site.ts";
import { home } from "./HomePage.server.ts";

export function loader({ context }: LoaderFunctionArgs) {
	return home(context);
}

export const meta = pageMeta("Home", "Who is signed in.");

export const headers = headersFor("signed-in");

export default function HomePage() {
	const { email } = useLoaderData<typeof loader>();
	return (
		<main>
			<h1>Home</h1>
			<p>Signed in as {email}</p>
			{/* psytogen:home-links */}
		</main>
	);
}
