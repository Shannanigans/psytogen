import { urls } from "@site/backend/paths/web";
import { LivePage } from "../docs/LivePage.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docsignin());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocsigninPage() {
	return (
		<LivePage
			path={PAGE.path}
			what={
				<>
					<p>
						A new project has sign-in when you create it. People can sign up,
						confirm their address, sign in and choose a new password. The code
						and the tables are yours, on top of the better-auth library, and you
						can leave it all out with <code>--no-auth</code>.
					</p>
					<p>
						Each module also has a file of rules that says who may do what, and
						the <Word id="map">map</Word> shows you those rules.
					</p>
				</>
			}
			example={
				<>
					<p>
						Nobody can sign in with an address whose email they cannot read. In
						development the server prints each email, so you can follow the link
						from your terminal.
					</p>
					<Sample name="confirmMail">
						an email, as a generated project's server prints it, the link's
						token cut
					</Sample>
					<p>
						The page behind the link also asks for the password, because a link
						only shows who reads the mailbox.
					</p>
				</>
			}
			how={
				<>
					<li>
						The answer to a sign-up never tells a stranger whether an address
						has an account.
					</li>
					<li>
						A link for a new password works once, within an hour, and it signs
						the account out everywhere.
					</li>
					<li>
						A person who comes back at least once per week stays signed in.
					</li>
					<li>
						Once you add a tool for outside agents, you can issue a person a
						key, so that a script or an agent can act for them.
					</li>
					<li>
						You make the first admin from the server's shell, with the command
						that <code>psytogen add provisioning</code> writes.
					</li>
					<li>One address receives at most twenty emails per hour.</li>
				</>
			}
			not={
				<p>
					People cannot sign in through Google or GitHub. Email leaves through
					Resend, and for another service you write an adapter for the{" "}
					<Word id="port">port</Word>. We have delivered these emails from a
					deployed project, but nobody has yet opened a confirmation link from
					one that arrived, so try that first. The email limits are counted in
					one server's memory, so run one server. Somebody who keeps signing up
					from three networks or more can stop an address's owner from
					confirming it.
				</p>
			}
			reference={[
				"topics/project-auth",
				"commands/new",
				"commands/add-provisioning",
				"commands/add-adapter",
			]}
		/>
	);
}
