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
				<p>
					A deploy stops, before it changes anything, when the new version could
					not carry on the work that the old one began.{" "}
					<code>psytogen add deploy</code> writes what you need: an image, a
					script that runs before a version goes live, and five commands. We
					supply an adapter for Railway, and for another provider you write the
					six members that the <Word id="port">port</Word> asks for.
				</p>
			}
			example={
				<>
					<p>These are the five commands.</p>
					<dl className="features">
						<div className="feature">
							<dt>
								<code>deploy.prepare</code>
							</dt>
							<dd>
								It makes the server, its database and its address at the
								provider.
							</dd>
						</div>
						<div className="feature">
							<dt>
								<code>deploy.missing</code>
							</dt>
							<dd>It names each setting that the server still needs.</dd>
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
							<dd>It prints the log of the latest deployment.</dd>
						</div>
						<div className="feature">
							<dt>
								<code>deploy.shell</code>
							</dt>
							<dd>It opens a shell where the server runs.</dd>
						</div>
					</dl>
					<p>
						Before a version goes live, the script runs these steps in order.
					</p>
					<Sample name="preDeploy">
						shell script · the steps of deploy/pre-deploy.sh
					</Sample>
					<p>While they run, people can still read your pages.</p>
					<Sample name="inThePause">
						HTTP requests and their answers in JSON, from a generated project's
						server in a deploy's pause
					</Sample>
				</>
			}
			how={
				<>
					<li>
						The plan stops the deploy when open <Word id="flow">flows</Word>{" "}
						would have no version to run them, or when the new code cannot read
						a recorded fact. It tells you what to do.
					</li>
					<li>
						The servers pause. Reading goes on, and a write is told to try again
						shortly.
					</li>
					<li>
						The database is migrated, and open flows{" "}
						<Link to={urls.docchanging()}>move to the new version</Link>.
					</li>
					<li>
						If a step fails, the old version goes on serving, over the database
						as it then is. You mend the cause and deploy again.
					</li>
					<li>
						If the new version never starts, the old one serves again after five
						minutes, or it stays paused if you say so.
					</li>
					<li>
						When a migration renames or removes what the old code uses, you make
						the change in two deploys, because the old version may serve again.
					</li>
				</>
			}
			not={
				<p>
					No command undoes a deploy. You correct the code and deploy again, or
					you restore a backup. Run one server, because a project counts its
					limits in one server's memory. A webhook that arrives during the pause
					is lost unless its sender tries again. We have run this on Railway
					alone, from macOS, on a project that already existed there.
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
