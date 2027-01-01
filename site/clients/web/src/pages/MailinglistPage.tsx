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
	"One mail a release, nothing else, at an address you confirm and can take off.",
);

export const headers = headersFor("the one who asks");

export default function MailinglistPage() {
	return (
		<main>
			<JoinForm given={useActionData<typeof action>()?.answer} />
		</main>
	);
}
