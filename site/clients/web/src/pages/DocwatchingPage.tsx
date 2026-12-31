import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { LivePage } from "../docs/LivePage.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docwatching());

export const meta = pageMeta(
	`Psytogen: ${PAGE.title.toLowerCase()}`,
	PAGE.says,
);

export default function DocwatchingPage() {
	return (
		<LivePage
			path={PAGE.path}
			what={
				<>
					<p>
						There are three things to ask of a project that is running. Is it
						well? Its server answers at <code>/health</code>. What is it doing?
						The server can send metrics, which are counts and times, and live
						traces, each following one request through the work it started. What
						did one <Word id="flow">flow</Word> do? That is read from the{" "}
						<Word id="journal">journal</Word>, where each{" "}
						<Word id="step">step</Word> is recorded anyway.
					</p>
					<p>
						All of it is in every project with a server. There is no command to
						add it.
					</p>
				</>
			}
			example={
				<>
					<p>
						A project with no copy of its database said that something was
						wrong, and still answered 200. Anyone may ask that address, so only
						the server's log says what:
					</p>
					<Sample name="health">
						an HTTP request and its answer in JSON, then the line of the
						server's log
					</Sample>
					<p>
						Once a new copy was made it answered <code>ready</code> again.
					</p>
				</>
			}
			how={
				<>
					<li>
						<code>/health</code> says <code>starting</code>, <code>ready</code>,{" "}
						<code>paused</code> while a deploy changes the database, or{" "}
						<code>degraded</code> when something is wrong. It says no more than
						that word. The server's log says what is wrong, since when and why,
						again each hour, and once more when it is over. Only{" "}
						<code>starting</code> is refused, with 503, so a host does not
						restart a server because its database is away.
					</li>
					<li>
						Set <code>OTEL_EXPORTER_OTLP_ENDPOINT</code> to a collector's
						address and the server sends metrics and traces there every fifteen
						seconds, by OpenTelemetry's protocol. Unset, it measures nothing.
					</li>
					<li>
						The metrics count requests, refusals and steps, say how long
						requests and steps took, how many flows are open or held, and what
						each model's calls used in tokens and cost.
					</li>
					<li>
						One trace runs from a request to the last flow it started, over
						restarts and days.
					</li>
					<li>
						Neither holds a person's words or id. Every label comes from a
						closed list, and an error is sent only as having failed.
					</li>
					<li>
						<code>psytogen trace</code> reads the whole journal of one run of a
						flow, errors and ids included, and sends it nowhere.
					</li>
					<li>
						<code>psytogen view</code> opens the{" "}
						<Word id="observatory-page">observatory page</Word> on your own
						machine, over the database you point it at: which runs are open,{" "}
						<Word id="wait">waiting</Word>, held or failed, and each one's
						steps. A held run can be resumed there, and an unfinished one ended.
					</li>
				</>
			}
			not={
				<p>
					Nothing writes to you: have a monitor read the <code>state</code> that{" "}
					<code>/health</code> answers. Metrics and traces have been received
					only by a collector on the same machine as the server, so make sure
					that yours takes them. The observatory page runs on your machine, and
					a deployed project's database is given no public address: there, use{" "}
					<code>trace</code>, <code>versions</code>, <code>resume</code> and{" "}
					<code>end</code> from the server's shell. A service that watches
					deployed projects is{" "}
					<Link to={`${urls.future()}#the-operations-service`}>not built</Link>.
				</p>
			}
			reference={[
				"topics/project",
				"topics/project-telemetry",
				"commands/trace",
				"commands/view",
				"commands/versions",
				"commands/resume",
			]}
		/>
	);
}
