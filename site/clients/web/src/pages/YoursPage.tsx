import { urls } from "@site/backend/paths/web";
import { GuidePage } from "../docs/GuidePage.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: what is fixed and what is yours",
	"Psytogen chooses the database and the server framework. You choose where you deploy, which model you use and how you reach any other outside system.",
);

const PARTS = [
	{
		id: "fixed",
		title: "What is fixed",
		body: (
			<p>
				Postgres keeps your data and the record of all work, and the server runs
				on Fastify. The code is TypeScript with Effect and tRPC, and clients use
				React.
			</p>
		),
	},
	{
		id: "yours",
		title: "What is yours",
		body: (
			<>
				<p>
					Your code reaches an outside system through a{" "}
					<Word id="port">port</Word>, and an adapter connects it to one
					provider. You can write an adapter for any provider.
				</p>
				<dl className="features">
					{[
						["Where it is deployed", "We supply an adapter for Railway."],
						[
							"A language model",
							"We supply Google's and xAI's. We have never run xAI's on its real models.",
						],
						[
							"An embedder",
							"We supply Google's. It is used to find similar texts.",
						],
						["Mail and backups", "We supply an adapter for each."],
						["Stored files", "You can use a store that speaks the S3 API."],
						["Anything else", "One command writes a new port."],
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
					One command adds a port for the courier in an example project that
					handles orders. Another adds an adapter and its test, and we then made
					the adapter add each order to the van driver's list.
				</p>
				<Sample name="addAdapter">two commands, and what each printed</Sample>
				<Sample name="vanAdapter" code>
					<span className="path">
						backend/src/modules/Order/adapters/courier/van/index.ts
					</span>
				</Sample>
			</>
		),
	},
	{
		id: "outside-the-form",
		title: "Code outside the form",
		body: (
			<p>
				You can keep most code that does not fit Psytogen's form if you name the
				file and say why. The <Word id="map">map</Word> lists it but does not
				draw what it does outside the form. A <Word id="flow">flow</Word> or a
				route must be in the form.
			</p>
		),
	},
	{
		id: "where-it-starts",
		title: "Where the stack starts",
		body: (
			<p>
				We supply few adapters, because each part has to work with all the
				others.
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
					Psytogen chooses your database and your server framework, so that its
					commands can write your code and read it back. You choose the systems
					around them, and the code is yours to change.
				</p>
			}
			parts={PARTS}
		/>
	);
}
