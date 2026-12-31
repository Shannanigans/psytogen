import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { LivePage } from "../docs/LivePage.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docdeploying());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocdeployingPage() {
	return (
		<LivePage
			path={PAGE.path}
			what={
				<>
					<p>
						<code>psytogen add deploy</code> writes what a project is deployed
						by: an image, a script that runs before a new version starts, a
						guide in <code>deploy/README.md</code>, five commands, and an
						adapter, the code that speaks to one provider. Railway's is
						supplied. For another you write the six members that the{" "}
						<Word id="port">port</Word> <code>deploy</code> asks for.
					</p>
					<p>
						The script exists because a deploy changes a database that people
						are using. It first makes a plan, which reads the database and stops
						the deploy while nothing has been changed. Then it holds a short
						pause, so that old code does not write to tables being changed under
						it.
					</p>
				</>
			}
			example={
				<>
					<p>
						Five commands reach the provider. Each is typed in the project as{" "}
						<code>pnpm command deploy.live</code> is, by somebody the provider
						lets in:
					</p>
					<dl className="features">
						<div className="feature">
							<dt>
								<code>deploy.prepare</code>
							</dt>
							<dd>
								It makes what the server runs on at the provider, or brings it
								up to date: the server, its database, its address.
							</dd>
						</div>
						<div className="feature">
							<dt>
								<code>deploy.missing</code>
							</dt>
							<dd>
								It names each setting that a start needs and the host does not
								hold.
							</dd>
						</div>
						<div className="feature">
							<dt>
								<code>deploy.live</code>
							</dt>
							<dd>It builds the image and puts it live.</dd>
						</div>
						<div className="feature">
							<dt>
								<code>deploy.logs</code>
							</dt>
							<dd>
								It prints the log of the latest deployment, one that failed too.
							</dd>
						</div>
						<div className="feature">
							<dt>
								<code>deploy.shell</code>
							</dt>
							<dd>It opens a shell where the server runs.</dd>
						</div>
					</dl>
					<p>
						Putting a version live runs the script. These are the script's
						steps, in order. Each must succeed before the next begins:
					</p>
					<Sample name="preDeploy">
						shell script · the steps of deploy/pre-deploy.sh
					</Sample>
					<p>
						While they run, the version already live answers like this. Pages
						can still be read:
					</p>
					<Sample name="inThePause">
						HTTP requests and their answers in JSON, from a generated project's
						server in a deploy's pause
					</Sample>
				</>
			}
			how={
				<>
					<li>
						The plan stops the deploy where open <Word id="flow">flows</Word>{" "}
						would have no version to run them, where a flow changed and its
						version did not, or where the new code cannot read a recorded{" "}
						<Word id="fact">fact</Word>. The line that stops it says what to do.
					</li>
					<li>
						The servers are paused. Reading goes on, whatever writes is answered{" "}
						<em>try again shortly</em>, and no flow runs.
					</li>
					<li>
						The migrations of the database are applied. Each one a Psytogen
						command wrote is a single transaction, so one that fails leaves
						nothing behind, and the log gives Postgres's own reason.
					</li>
					<li>
						The plan is made again on the changed database, and open flows are{" "}
						<Link to={urls.docchanging()}>carried to the new version</Link>.
					</li>
					<li>The new version starts and takes over, and the pause is over.</li>
					<li>
						If a step fails, the deploy stops, the pause ends and the older
						version serves on, over the database as it then stands. Mend the
						cause and deploy again: where nothing is left of a database
						migration that failed, the script itself marks it to be applied
						again.
					</li>
					<li>
						If the steps succeed and the new version never starts, the older one
						serves again after five minutes. For a change the older code must
						not run over, one line of the script keeps it paused until you act.
					</li>
				</>
			}
			not={
				<p>
					It undoes no deploy: you correct the code and deploy forward, or
					restore a copy of the database. The limits a project counts are kept
					in one server's memory, so run one server, a larger one when you need
					it. A webhook that arrives during a pause is answered 503, and is lost
					unless its sender tries again. The commands have been run against
					Railway alone, from macOS, on a project that already existed there. No
					other provider has been tried.
				</p>
			}
			reference={[
				"commands/add-deploy",
				"topics/project-deploy",
				"commands/add-adapter",
				"commands/plan",
				"commands/refold",
			]}
		/>
	);
}
