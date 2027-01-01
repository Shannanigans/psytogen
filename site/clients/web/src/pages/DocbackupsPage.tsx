import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { LivePage } from "../docs/LivePage.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docbackups());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocbackupsPage() {
	return (
		<LivePage
			path={PAGE.path}
			what={
				<>
					<p>
						If your database is lost, damaged or emptied by mistake, you can put
						a recent copy back with one command.{" "}
						<code>psytogen add backup</code> makes the project copy its own
						database each day and each week, with no other tool to install. The
						copies go to the file store that <code>psytogen add files</code>{" "}
						adds.
					</p>
					<p>
						You make the key that seals each copy. Keep it safe, because nothing
						opens the copies without it.
					</p>
				</>
			}
			example={
				<>
					<p>You list the copies from the server's shell.</p>
					<Sample name="backupList">
						a shell command and the JSON it answers, set out on lines here, on a
						project deployed to Railway
					</Sample>
					<p>
						A restore fills a new database beside the one in use, and then it
						swaps the two. The old one is kept until you drop it. You then
						deploy the project again.
					</p>
					<Sample name="backupRestore">
						the same shell and JSON, what it says as it works left out at …
					</Sample>
				</>
			}
			how={
				<>
					<li>
						A daily copy is kept for six days, and a weekly copy for
						twenty-seven.
					</li>
					<li>
						When the newest copy is thirty hours old, <code>/health</code> says{" "}
						<code>degraded</code> and the log says why.
					</li>
					<li>
						A restore counts the rows of each table before the swap. If it fails
						before then, your database is unchanged.
					</li>
					<li>
						In a project with <Link to={urls.docpersonal()}>GDPR support</Link>,
						whoever was erased since the copy is erased again, and everybody
						signs in again.
					</li>
					<li>
						You can change the key, and the old one still opens older copies for
						28 days.
					</li>
					<li>
						A copy older than 28 days is refused until you ask for it a second
						way.
					</li>
				</>
			}
			not={
				<p>
					A copy does not hold what was written after it, or the files that
					people uploaded. A <Word id="flow">flow</Word> carries on from where
					the copy has it, so an email may be sent twice. The copies are with
					the same provider as your project, so they do not help if you lose
					that account. A project that is deployed more often than a copy takes
					gets none. We have not tried a restore onto a new database server.
					Rehearse a restore before you need one.
				</p>
			}
			reference={[
				"commands/add-backup",
				"topics/project-backup",
				"commands/add-files",
				"commands/backfill",
			]}
		/>
	);
}
