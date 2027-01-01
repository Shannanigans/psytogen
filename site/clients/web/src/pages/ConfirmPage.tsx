import { urls } from "@site/backend/paths/web";
import { type ActionFunctionArgs, Link, useActionData } from "react-router";
import { confirm } from "../list/answers.server.ts";
import { LinkPage } from "../list/LinkPage.tsx";
import { headersFor, pageMeta } from "../seo/site.ts";

export const action = (args: ActionFunctionArgs) => confirm(args);

export const meta = pageMeta(
	"Psytogen: confirm your address",
	"A link in our email opens this page, and you confirm your address here.",
);

export const headers = headersFor("the one who asks");

export default function ConfirmPage() {
	return (
		<LinkPage
			answer={useActionData<typeof action>()?.answer}
			title="Confirm your address"
			says={
				<>
					Press the button and we will email you when there is a release, a new
					article or other Psytogen news. We will use your address for nothing
					else. We keep it until you take it off with the link in any email, or
					until we have sent nothing for a year.{" "}
					<Link to={urls.privacy()}>What this site keeps about you</Link>
				</>
			}
			press="Confirm"
			done={{
				title: "You are on the list",
				says: "We will email you when there is news. A link in every email takes your address off.",
			}}
			spent={{
				title: "This link no longer works",
				says: (
					<>
						Each link works once, and it stops working after seven days.{" "}
						<Link to={urls.mailinglist()}>Ask for another</Link>
					</>
				),
			}}
		/>
	);
}
