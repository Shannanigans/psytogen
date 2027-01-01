import { urls } from "@site/backend/paths/web";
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
				<p>
					You can see whether your server is well, what it is doing now and what
					any one <Word id="flow">flow</Word> did. Every project with a server
					has this, and you add nothing.
				</p>
			}
			example={
				<>
					<p>
						Anybody can ask <code>/health</code>, so it answers with one word,
						and the server's log says what is wrong. This project had no copy of
						its database.
					</p>
					<Sample name="health">
						an HTTP request and its answer in JSON, then the line of the
						server's log
					</Sample>
				</>
			}
			how={
				<>
					<li>
						<code>/health</code> says <code>starting</code>, <code>ready</code>,{" "}
						<code>paused</code> or <code>degraded</code>.
					</li>
					<li>
						You set <code>OTEL_EXPORTER_OTLP_ENDPOINT</code>, and the server
						sends metrics and traces to your collector every fifteen seconds, by
						OpenTelemetry's protocol.
					</li>
					<li>
						The metrics count requests, refusals and{" "}
						<Word id="step">steps</Word>, how long they took, how many flows are
						open or held, and what each model used in tokens and credits.
					</li>
					<li>
						One trace runs from a request to the last flow that it started, over
						restarts and days.
					</li>
					<li>Nothing that is sent holds a person's words or their id.</li>
					<li>
						<code>psytogen trace</code> prints all that one run recorded, with
						its errors, and it sends that nowhere.
					</li>
					<li>
						The <Word id="observatory-page">observatory page</Word> shows your
						runs on your own machine, and you can resume or end one there.
					</li>
				</>
			}
			not={
				<p>
					Nothing writes to you when something breaks, so let a monitor read{" "}
					<code>/health</code>. We have sent metrics and traces only to a
					collector on the same machine. A deployed project's database has no
					public address, so there you use <code>trace</code>,{" "}
					<code>versions</code>, <code>resume</code> and <code>end</code> from
					the server's shell.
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
