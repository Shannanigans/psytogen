import { urls } from "@{{name}}/backend/paths/{{client}}";
import {
	type LoaderFunctionArgs,
	redirect,
	useLoaderData,
	useNavigate,
	useRevalidator,
	useSearchParams,
} from "react-router";
import { AskedPolicies } from "../AskedPolicies.tsx";
import { authClient } from "../auth.ts";
import { headersFor, pageMeta } from "../seo/site.ts";
import { nextOf, onwards } from "../terms.ts";
import { loadAsked } from "./AcceptPage.server.ts";

export async function loader({ context, request }: LoaderFunctionArgs) {
	const asked = await loadAsked(context);
	const to = onwards(asked, new URL(request.url).searchParams);
	if (to !== undefined) throw redirect(to);
	return asked;
}

export const meta = pageMeta("Before you go on", "The policies to answer.");

export const headers = headersFor("signed-in");

export default function AcceptPage() {
	const asked = useLoaderData<typeof loader>();
	const navigate = useNavigate();
	const { revalidate } = useRevalidator();
	const [query] = useSearchParams();
	return (
		<AskedPolicies
			asked={asked}
			onward={nextOf(query)}
			onAnswered={() => navigate(nextOf(query), { replace: true })}
			onRefused={() => void revalidate()}
			signOut={() => authClient.signOut()}
			onSignedOut={() => navigate(urls.signIn())}
		/>
	);
}
