import {
	type ActionFunctionArgs,
	type ClientActionFunctionArgs,
	useActionData,
} from "react-router";
import type { Answer } from "../list/answer.ts";
import { join } from "../list/answers.server.ts";
import { JoinForm } from "../list/JoinForm.tsx";
import { headersFor, pageMeta } from "../seo/site.ts";

export const action = (args: ActionFunctionArgs) => join(args);

/** A press that never reaches the server is said beside the form, not in the error page. */
export const clientAction = ({ serverAction }: ClientActionFunctionArgs) =>
	serverAction<typeof action>().catch(() => ({ answer: "failed" as Answer }));

export const meta = pageMeta(
	"Psytogen: the mailing list",
	"We email you when there is a release, a new article or other Psytogen news. You confirm your address first, and you can take it off at any time.",
);

export const headers = headersFor("the one who asks");

export default function MailinglistPage() {
	return (
		<main>
			<JoinForm given={useActionData<typeof action>()?.answer} />
		</main>
	);
}
