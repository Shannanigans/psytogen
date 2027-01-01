import { urls } from "@site/backend/paths/web";
import { type ActionFunctionArgs, Link, useActionData } from "react-router";
import { leave } from "../list/answers.server.ts";
import { LinkPage } from "../list/LinkPage.tsx";
import { headersFor, pageMeta } from "../seo/site.ts";

export const action = (args: ActionFunctionArgs) => leave(args);

export const meta = pageMeta(
	"Psytogen: take your address off",
	"A link in our emails opens this page, and you take your address off the mailing list here.",
);

export const headers = headersFor("the one who asks");

export default function LeavePage() {
	return (
		<LinkPage
			answer={useActionData<typeof action>()?.answer}
			title="Take your address off"
			says={
				<>
					Press the button and your address is deleted at once.{" "}
					<Link to={urls.privacy()}>What this site keeps about you</Link>
				</>
			}
			press="Delete my address"
			done={{
				title: "Your address is deleted",
				says: "It is off the list. We write to it again only if somebody asks for it on this site.",
			}}
			spent={{
				title: "This link is not whole",
				says: "Part of it is missing or changed. Open it again from the email.",
			}}
		/>
	);
}
