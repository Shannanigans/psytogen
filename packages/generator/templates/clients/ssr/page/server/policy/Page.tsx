import { type LoaderFunctionArgs, useLoaderData } from "react-router";
import {
	PolicyDocument,
	type PolicyRead,
	versionAsked,
} from "../PolicyDocument.tsx";
import { pageMeta, S_MAXAGE } from "../seo/site.ts";
import { load{{Name}} } from "./{{Name}}Page.server.ts";

export function loader({
	context,
	request,
}: LoaderFunctionArgs): Promise<PolicyRead> {
	return load{{Name}}(context, versionAsked(new URL(request.url).searchParams));
}

export const meta = pageMeta("{{Name}}", "The {{name}} page.");

/** No stale answer after `S_MAXAGE`, as other public pages allow: a cache would go on showing a version no longer in force. */
export const headers = () => ({
	"Cache-Control": `public, s-maxage=${S_MAXAGE}`,
});

export default function {{Name}}Page() {
	const policy = useLoaderData<typeof loader>();
	return (
		<main>
			<h1>{{Name}}</h1>
			<PolicyDocument policy={policy} />
		</main>
	);
}
