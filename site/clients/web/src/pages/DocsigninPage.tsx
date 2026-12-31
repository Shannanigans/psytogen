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
						A project written by <code>psytogen new</code> has sign-in by email
						address and password, unless you leave it out with{" "}
						<code>--no-auth</code>. The code and the tables are the project's
						own; the library underneath is better-auth.
					</p>
					<p>
						Signing up signs nobody in. The address is proved first, by a link
						sent to it, so nobody who signs up gets in with an address whose
						email they cannot read. A project with a client has pages for all of
						it: signing up, confirming the address, signing in and choosing a
						new password.
					</p>
				</>
			}
			example={
				<>
					<p>
						In development no email is sent. The server prints each message
						instead, so you can follow the link from the terminal:
					</p>
					<Sample name="confirmMail">
						an email, as a generated project's server prints it, the link's
						token cut
					</Sample>
					<p>
						Opening the link is not enough. The page it opens asks for the
						password chosen at sign-up, because a link shows only who reads the
						mailbox, not who signed up. Until then the right password is
						answered as a wrong one is:{" "}
						<em>
							The email or the password is wrong, or the address is not
							confirmed yet
						</em>
						.
					</p>
				</>
			}
			how={
				<>
					<li>
						A sign-up makes an account that cannot sign in and sends its address
						a link, good for an hour.
					</li>
					<li>
						The link and the password together prove the address. The person
						then signs in.
					</li>
					<li>
						Somebody who signs up with an address that is not theirs keeps
						nobody out: until the address is proved, the next sign-up with it
						takes the place of the one before.
					</li>
					<li>
						A sign-up, and a request for a new password, are answered alike
						whether or not the address has an account, so neither tells a
						stranger who does.
					</li>
					<li>
						A link for a new password works once, within an hour. Using it signs
						the account out everywhere and ends the keys it issued.
					</li>
					<li>
						A person who comes back at least once a week stays signed in; one
						away for longer signs in again.
					</li>
					<li>
						Nobody can ask for a role as they sign up. The first admin is made
						from the server's shell, by <code>pnpm command auth.provision</code>
						, which <code>psytogen add provisioning</code> writes.
					</li>
					<li>
						One address is sent at most twenty emails an hour. Five of them are
						kept for new passwords, so that filling its inbox does not lock its
						owner out.
					</li>
				</>
			}
			not={
				<p>
					Signing in through another service, such as Google or GitHub, is not
					set up. In production, email leaves through Resend; for another
					service you write the <Word id="port">port</Word>'s adapter, which{" "}
					<code>psytogen add adapter</code> starts. Emails have been delivered
					from a deployed project, but nobody has yet opened a confirmation link
					from one that arrived, so try that first. The hourly counts are kept
					in one server's memory, so they hold for a project run as one server.
					Somebody who signs up again and again from three networks or more can
					keep an address's owner from confirming it for as long as they go on,
					though they never sign in to it.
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
