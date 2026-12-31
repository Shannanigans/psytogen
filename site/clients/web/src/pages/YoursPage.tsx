import { urls } from "@site/backend/paths/web";
import { GuidePage } from "../docs/GuidePage.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: what is fixed and what is yours",
	"The database and the server framework are chosen. A deploy target, a model, an embedder, mail and any other outside system are yours to write an adapter for.",
);

const PARTS = [
	{
		id: "fixed",
		title: "What is fixed",
		body: (
			<p>
				The database and the server framework are chosen for every project.
				Postgres holds the data and the record of all work, and the server is
				built on Fastify. So are the tools it is written with: TypeScript,
				Effect, tRPC, and React for a client. They are fixed on purpose. A
				command can write a part, and another can read it back, because both
				know what it stands on.
			</p>
		),
	},
	{
		id: "yours",
		title: "What is yours",
		body: (
			<>
				<p>
					A system outside the project is best reached through a{" "}
					<Word id="port">port</Word>. The port says what the project needs. An
					adapter is the code that gets it from one particular provider, and any
					engineer on the project can write one.
				</p>
				<dl className="features">
					{[
						[
							"Where it is deployed",
							"The adapter for Railway is supplied, and can be read as an example of one.",
						],
						[
							"A language model",
							"Adapters for Google and xAI are supplied. xAI's has run against a stand-in alone: its models have never been asked anything.",
						],
						[
							"An embedder",
							"It turns a text into numbers, so that texts of like meaning can be found. Google's is supplied.",
						],
						[
							"Mail and backups",
							"Each has a port and an adapter to start from.",
						],
						[
							"Stored files",
							"Kept through the S3 API, so a store that speaks it can hold them. This is a setting, not an adapter.",
						],
						[
							"Anything else",
							"A courier, a payment provider or a system of your own: one command writes a new port.",
						],
					].map(([name, says]) => (
						<div className="feature" key={name}>
							<dt>{name}</dt>
							<dd>{says}</dd>
						</div>
					))}
				</dl>
			</>
		),
	},
	{
		id: "an-adapter",
		title: "An adapter written by hand",
		body: (
			<>
				<p>
					A shop sends its parcels by courier. The first command below adds the
					port, and the second an adapter for the shop's own van.
				</p>
				<Sample name="addAdapter">two commands, and what each printed</Sample>
				<p>
					The adapter the second command writes only answers the order's id:
					what it should do is left to you. This is the van's adapter after it
					was written by hand. It adds the order to a list that the driver
					reads.
				</p>
				<Sample name="vanAdapter" code>
					<span className="path">
						backend/src/modules/Order/adapters/courier/van/index.ts
					</span>
				</Sample>
				<p>
					The command also wrote a test, which holds the adapter to what the
					port asks of every adapter. This one passes it.
				</p>
			</>
		),
	},
	{
		id: "outside-the-form",
		title: "Code outside the form",
		body: (
			<p>
				Some code will not fit the form the commands write. A project can keep
				most kinds of it: it names the file and says why, and the{" "}
				<Word id="map">map</Word> lists the file with that reason. What you lose
				is the view of whatever the file does outside the form. A{" "}
				<Word id="flow">flow</Word> or a route has no such exception, and must
				be in the form.
			</p>
		),
	},
	{
		id: "where-it-starts",
		title: "Where the stack starts",
		body: (
			<p>
				The supplied adapters are few. The stack starts narrow on purpose,
				because each part has to work with all the others before another is
				added. Where none is supplied you write one, and it has the same place
				in the project as a supplied one.
			</p>
		),
	},
];

export default function YoursPage() {
	return (
		<GuidePage
			path={urls.yours()}
			lead={
				<p>
					Psytogen is opinionated: it makes some choices so that you do not have
					to, and so that its commands can rely on them. This page says which
					choices those are and which stay with you.
				</p>
			}
			parts={PARTS}
		/>
	);
}
