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
						<code>psytogen add backup</code> makes a project copy its whole
						database, each day and each week, into its own file store, which{" "}
						<code>psytogen add files</code> adds. The project takes the copies
						itself, with no other tool to install. Each is sealed with a key
						that you make and keep.
					</p>
					<p>
						A copy is for a database that was lost, damaged or emptied by
						mistake. It lies with the same provider as the project, so it does
						not help if you lose that account. If you lose the key, nothing
						opens the copies.
					</p>
				</>
			}
			example={
				<>
					<p>
						Copies are listed and restored from the shell of the running server.{" "}
						<code>opens</code> says whether the keys the server holds open the
						start of a copy:
					</p>
					<Sample name="backupList">
						a shell command and the JSON it answers, set out on lines here, on a
						project deployed to Railway
					</Sample>
					<p>
						A restore fills a new database beside the one in use, then swaps the
						two. It answers with the name the older database was kept under, and
						the statement that drops it once you want nothing more from it:
					</p>
					<Sample name="backupRestore">
						the same shell and JSON, what it says as it works left out at …
					</Sample>
				</>
			}
			how={
				<>
					<li>
						One copy a day is kept for six days and one a week for twenty-seven.
						Each holds the database as it was at one moment.
					</li>
					<li>
						If there is no copy, or the newest is thirty hours old, the server's{" "}
						<code>/health</code> says <code>degraded</code>. It does not say
						why, since anyone may ask it: the log does, again each hour.
					</li>
					<li>
						To change the key, set the new one and give the old one as{" "}
						<code>BACKUP_KEY_BEFORE</code> for 28 days. Copies sealed by either
						then open.
					</li>
					<li>
						A restore counts each table's rows against the copy's before the
						swap. If it fails before the swap, the database in use is unchanged.
					</li>
					<li>
						In a project with{" "}
						<Link to={urls.docpersonal()}>what a person's data needs</Link>,
						whoever was erased since the copy is erased again before the
						restored database is used, and everybody signs in again.
					</li>
					<li>
						A request to be erased is left as its person left it: asked since
						the copy, it still stands; called off since, it stays called off.
					</li>
					<li>
						A copy more than 28 days old is refused until you ask for it a
						second way, since the project may no longer know who was erased
						after it.
					</li>
				</>
			}
			not={
				<p>
					What was written after the copy is not in it. A{" "}
					<Word id="flow">flow</Word> goes on from where the copy has it, so an
					email it sent since may be sent twice. The files people uploaded are
					not copied, only the database. A project deployed more often than a
					copy takes gets none. Restoring onto a new database server has not
					been tried. Rehearse a restore before you need one: a copy never
					restored is not known to work.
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
