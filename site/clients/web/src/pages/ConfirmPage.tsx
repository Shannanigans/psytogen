import { urls } from "@site/backend/paths/web";
import { type ActionFunctionArgs, Link, useActionData } from "react-router";
import { confirm } from "../list/answers.server.ts";
import { LinkPage } from "../list/LinkPage.tsx";
import { headersFor, pageMeta } from "../seo/site.ts";

export const action = (args: ActionFunctionArgs) => confirm(args);

export const meta = pageMeta(
	"Psytogen: confirm your address",
	"The page a mailed link opens, to confirm an address.",
);

export const headers = headersFor("the one who asks");

export default function ConfirmPage() {
	return (
		<LinkPage
			answer={useActionData<typeof action>()?.answer}
			title="Confirm your address"
			says={
				<>
					Press the button and we mail you each time Psytogen has a release, and
					for nothing else. Your address is kept until you take it off, by a
					link in every mail, or until nothing was sent for a year.{" "}
					<Link to={urls.privacy()}>What this site keeps about you</Link>
				</>
			}
			press="Confirm"
			done={{
				title: "You are on the list",
				says: "We write at the next release. A link in every mail takes your address off.",
			}}
			spent={{
				title: "This link no longer works",
				says: (
					<>
						It works once, for seven days.{" "}
						<Link to={urls.mailinglist()}>Ask for another</Link>
					</>
				),
			}}
		/>
	);
}
