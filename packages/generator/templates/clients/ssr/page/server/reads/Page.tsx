import { useCallback, useState } from "react";
import {
	type LoaderFunctionArgs,
	useLoaderData,
	useParams,
	useRevalidator,
} from "react-router";
import { type Handlers, type Trouble, useReload } from "../live.ts";
import { notFound } from "../seo/http.ts";
import { headersFor, pageMeta } from "../seo/site.ts";
import { trpc } from "../trpc.ts";
import { type Answer, load{{Name}} } from "./{{Name}}Page.server.ts";

export async function loader({
	context,
	params,
}: LoaderFunctionArgs): Promise<Answer> {
	const answer = await load{{Name}}(context, params.id ?? "");
	if (answer.seq === 0) throw notFound();
	return answer;
}

export const meta = pageMeta("{{Name}}", "The {{name}} page.");

export const headers = headersFor("{{access}}");

export default function {{Name}}Page() {
	const answer = useLoaderData<typeof loader>();
	const { id = "" } = useParams();
	const { revalidate } = useRevalidator();
	const seq = answer.seq;
	const [trouble, setTrouble] = useState<Trouble>();
	const subscribe = useCallback(
		(handlers: Handlers<{ id: string }>) =>
			trpc.{{key}}.follow.subscribe({ id, after: seq }, handlers),
		[id, seq],
	);
	const onEvent = useCallback(() => void revalidate(), [revalidate]);
	useReload(subscribe, onEvent, setTrouble);
	return (
		<main>
			<h1>{{Name}}</h1>
			<pre id="state">{JSON.stringify(answer.state, null, 2)}</pre>
			<p id="seq">seq {answer.seq}</p>
			{trouble === undefined ? null : <p role="alert">{trouble.words}</p>}
		</main>
	);
}
