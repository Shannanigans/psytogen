import { urls } from "@site/backend/paths/web";
import { Next } from "../docs/Next.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Journal, Table } from "../docs/Table.tsx";
import { Word } from "../docs/Word.tsx";
import { PageLink } from "../PageLink.tsx";
import evalsText from "../printed/evals.json?raw";
import { Reference } from "../Reference.tsx";
import { titleOf } from "../sections.ts";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: the observatory, tools for engineers",
	"You can see who can reach each part of an agentic system, what it touches and what a branch changes, all read from the code.",
);

const EVALS: {
	readonly cells: readonly {
		readonly point: string;
		readonly change: string;
		readonly committed: string;
		readonly runs: readonly {
			readonly verdict: string;
			readonly differing: number;
		}[];
	}[];
} = JSON.parse(evalsText);

const saidOf = ({
	verdict,
	differing,
}: (typeof EVALS)["cells"][number]["runs"][number]) =>
	differing === 0 ? verdict : `${verdict}, ${differing} facts differ`;

export default function ObservatoryPage() {
	return (
		<main>
			<section className="wrap intro">
				<div className="intro-head">
					<div className="label">Tools for engineers</div>
					<div className="state">
						<span role="img" aria-label="holds" className="holds">
							●
						</span>{" "}
						built
					</div>
				</div>
				<h1>{titleOf(urls.observatory())}</h1>
				<p>
					When agents write most of the code, you cannot read every line. The
					observatory shows you how the whole system connects, from each page
					down to each database table, and who each service lets in. It also
					shows your <Word id="flow">flows</Word> as they run, and you can act
					on one that is stuck. All of it is read from your code and from the
					journal of your flows, and nobody draws it by hand.
				</p>
			</section>

			<div className="wrap body">
				<nav className="rail" aria-label="On this page">
					<div className="label">On this page</div>
					<ul>
						<li>
							<a className="nav" href="#the-map">
								The map
							</a>
						</li>
						<li>
							<a className="nav" href="#the-check">
								The check
							</a>
						</li>
						<li>
							<a className="nav" href="#the-diff">
								The diff
							</a>
						</li>
						<li>
							<a className="nav" href="#the-observatory-page">
								The observatory page
							</a>
						</li>
						<li>
							<a className="nav" href="#evals">
								Evals
							</a>
						</li>
					</ul>
				</nav>

				<div className="subs">
					<section className="sub" aria-labelledby="the-map">
						<h2 id="the-map">The map</h2>
						<p>
							<code>psytogen map</code> shows which services read and write each
							table, and through which function. We asked it about the table of
							users in an example project that handles orders.
						</p>
						<Sample name="aroundUsers">
							printed by psytogen map, lines left out at …
						</Sample>
						<p>
							The map also shows each page, typed call, HTTP route, MCP tool and
							command, with who may use it. It shows your{" "}
							<Word id="entity">entities</Word> and their facts, your{" "}
							<Word id="read-model">read models</Word>, each outside system that
							your code reaches, and which modules read each setting or secret.
						</p>
						<div className="ref">
							<span className="label">Reference</span>
							<Reference path="packages/cli/reference/commands/map.md" />
							<Reference path="packages/cli/reference/topics/readers.md" />
						</div>
					</section>

					<section className="sub" aria-labelledby="the-check">
						<h2 id="the-check">The check</h2>
						<p>
							<code>psytogen check</code> fails when an agent adds an endpoint
							that nobody declared, and it names the file.
						</p>
						<Sample name="checkFails">
							printed by psytogen check after we removed one declaration from
							this website, lines left out at …
						</Sample>
						<div className="ref">
							<span className="label">Reference</span>
							<Reference path="packages/cli/reference/commands/check.md" />
							<Reference path="packages/cli/reference/topics/declarations.md" />
						</div>
					</section>

					<section className="sub" aria-labelledby="the-diff">
						<h2 id="the-diff">The diff</h2>
						<p>
							<code>psytogen diff</code> shows when a small edit changes who
							your system lets in.
						</p>
						<Sample name="ruleDiff">
							the edit, then what psytogen diff printed
						</Sample>
						<p>
							We changed one word in a rule that two services use, and the diff
							names both.
						</p>
						<div className="ref">
							<span className="label">Reference</span>
							<Reference path="packages/cli/reference/commands/diff.md" />
						</div>
					</section>

					<section className="sub" aria-labelledby="the-observatory-page">
						<h2 id="the-observatory-page">The observatory page</h2>
						<p>
							<code>psytogen view</code> opens the map and your running system
							on your machine. These are its screens.
						</p>
						<dl className="features">
							<div className="feature">
								<dt>Map</dt>
								<dd>
									It draws the whole system and what each part touches. It
									compares your branch or another worktree with main, and it
									marks what the check found and which files it covers.
								</dd>
							</div>
							<div className="feature">
								<dt>Flows</dt>
								<dd>
									It draws each flow, with who may answer each wait, its limits
									and its open runs.
								</dd>
							</div>
							<div className="feature">
								<dt>Instances</dt>
								<dd>
									It lists the runs by their state, with what is due next and
									the latest messages.
								</dd>
							</div>
							<div className="feature">
								<dt>Instance</dt>
								<dd>
									It shows the steps, waits, messages and child flows of one
									run, and its cost in credits and tokens. You can resume it
									when it is held, and you can end it.
								</dd>
							</div>
							<div className="feature">
								<dt>Agents</dt>
								<dd>
									It lists your agents, with the tools, callers, messages and
									spending of each. The list needs the module that{" "}
									<code>psytogen add agent</code> writes.
								</dd>
							</div>
							<div className="feature">
								<dt>Users</dt>
								<dd>
									It lists your users, with their roles and messages. The list
									needs the command that <code>psytogen add provisioning</code>{" "}
									writes, and you open the page as an admin to see it.
								</dd>
							</div>
							<div className="feature">
								<dt>Evals</dt>
								<dd>
									It compares the runs of an eval with the result that you
									accepted.
								</dd>
							</div>
							<div className="feature">
								<dt>Settings</dt>
								<dd>
									You choose a theme and the editor that opens your files.
								</dd>
							</div>
						</dl>
						<p>
							Each <Word id="step">step</Word> names the worker that ran it. We
							killed the server during this run, and a second worker finished
							it.
						</p>
						<Journal
							run="crash"
							caption="the run's journal, begun by worker-1 and finished by worker-2"
						/>
						<div className="ref">
							<span className="label">Reference</span>
							<Reference path="packages/cli/reference/commands/view.md" />
						</div>
					</section>
					<section className="sub" aria-labelledby="evals">
						<h2 id="evals">Evals</h2>
						<p>
							You can keep a real run as a case of an{" "}
							<Word id="eval">eval</Word>. After you change the flow, you run
							the case again from a point that you have named, and the page
							shows the new run beside the accepted result. You can stop a run,
							and a new result is accepted only when you say so.
						</p>
						<Table
							caption="Evals · one case, run before and after we added a step to the flow"
							columns={[
								"Runs from",
								"Change tried",
								"Accepted",
								"Before",
								"After",
							]}
							rows={EVALS.cells.map(({ point, change, committed, runs }) => ({
								key: `${point} ${change}`,
								cells: [
									<code key="point">{point}</code>,
									<code key="change">{change}</code>,
									committed,
									...runs.map(saidOf),
								],
							}))}
						/>
						<p>
							There is more in <PageLink to={urls.docevals()} />.
						</p>
						<div className="ref">
							<span className="label">Reference</span>
							<Reference path="packages/cli/reference/commands/eval.md" />
							<Reference path="packages/cli/reference/topics/project-evals.md" />
						</div>
					</section>
					<Next />
				</div>
			</div>
		</main>
	);
}
