import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { LivePage } from "../docs/LivePage.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docpersonal());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocpersonalPage() {
	return (
		<LivePage
			path={PAGE.path}
			what={
				<>
					<p>
						<code>psytogen add gdpr</code> adds to a project with sign-in what
						it needs to answer the people whose data it keeps, as the EU's data
						protection regulation, the GDPR, asks: a record of who accepted
						which terms, a person's data handed over, and a person erased. A
						project that does not run the command has none of it.
					</p>
					<p>
						It is code that does these things. Whether your project meets the
						law is still yours to judge.
					</p>
				</>
			}
			example={
				<>
					<p>
						Each client gains a page, <code>my-data</code>, where a signed-in
						person saves what the project holds of them, changes a consent, or
						asks to be erased. This is what one person is handed, in a new
						project where they have accepted the terms and signed in:
					</p>
					<Sample name="exported">
						JSON · a person's own data, as the server answers it
					</Sample>
					<p>
						If they ask to be erased, the page says when that will happen, two
						weeks later as written, and they can call it off until then.
					</p>
					<p>
						Data can also be let go by itself. This keeps uploaded files for a
						year after their owner was last active:
					</p>
					<Sample name="retention">
						TypeScript · backend/src/modules/Erasure/retentions.ts, as an
						engineer fills it in
					</Sample>
				</>
			}
			how={
				<>
					<li>
						You mark a person's text where a <Word id="fact">fact</Word>{" "}
						declares it. The export and the erasure both follow the marks, and
						one list names every place that holds something of a person.
					</li>
					<li>
						A signed-in person who has not accepted the terms in force is
						refused what needs a sign-in, except to read them, answer them, take
						their data, ask to be erased or sign out.
					</li>
					<li>
						A request to be erased is carried out after fourteen days, a value
						you can change. A <Word id="flow">flow</Word> of the project looks
						each hour for requests whose time has come.
					</li>
					<li>
						An erasure signs the person out for good, ends their flows, empties
						their text out of the recorded facts, deletes their rows and files,
						and removes their account last.
					</li>
					<li>
						The facts stay in place without the text, so the history keeps its
						order. What could not be taken yet is tried again each hour, and the
						account stays, unusable, until nothing is left.
					</li>
					<li>
						An admin can hand over a person's data, or erase them, at once.
					</li>
					<li>
						You may also state how long data is kept once its person has gone
						quiet, as the example does.
					</li>
					<li>
						<code>psytogen check</code> names a table whose column is marked as
						a person's and which no erasure reaches.
					</li>
				</>
			}
			not={
				<p>
					An erasure takes only text that is marked, and leaves a person's words
					where they stand in somebody else's, such as an answer that quotes
					them. Nor does it reach what has left the database: logs, exported
					traces, recorded <Word id="eval">evals</Word>, and what an outside
					service such as the email provider keeps. An always-on agent that many
					people share keeps its own memory of what it was told. Acceptances are
					kept, as proof. Backups hold the person until they expire, and a
					restore erases them again: see{" "}
					<Link to={urls.docbackups()}>Copies and restores</Link>.
				</p>
			}
			reference={[
				"commands/add-gdpr",
				"topics/project-gdpr",
				"topics/the-store",
				"commands/add-policies",
			]}
		/>
	);
}
