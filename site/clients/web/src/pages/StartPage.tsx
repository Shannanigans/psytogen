import { urls } from "@site/backend/paths/web";
import { GuidePage } from "../docs/GuidePage.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Psytogen: start a project",
	"From nothing to a running project, then a module, a flow and a page, with what each command prints.",
);

const PARTS = [
	{
		id: "what-you-need",
		title: "What you need",
		body: (
			<p>Node 24, pnpm 11 and Docker, which runs the project's own Postgres.</p>
		),
	},
	{
		id: "a-new-project",
		title: "A new project",
		body: (
			<>
				<p>
					One command writes a project called shop, with a server, its database,
					sign-in and one React client. It ends by printing what to type next.
				</p>
				<Sample name="startNew">an empty directory, and one command</Sample>
				<p>
					Type the first three lines it gives. When the last returns, the
					project runs, and the client is at the second of the two addresses.
				</p>
			</>
		),
	},
	{
		id: "make-it-grow",
		title: "A module, a flow and a page",
		body: (
			<>
				<p>
					The commands that add to a project run on your own machine, so run{" "}
					<code>pnpm install</code> first. Then add a{" "}
					<Word id="module">module</Word> for orders and the{" "}
					<Word id="entity">entity</Word> it keeps, a{" "}
					<Word id="flow">flow</Word> that carries out an order, and a page that
					shows one.
				</p>
				<Sample name="startGrow">four commands, and what each printed</Sample>
				<p>
					Skipped files were there already, and are never overwritten. The
					commands write tests beside the code, and all of it is your project's
					own, to change as you like.
				</p>
				<p>
					Where a command wrote a change to the database, run{" "}
					<code>docker compose up -d --wait</code> again to apply it.
				</p>
			</>
		),
	},
	{
		id: "is-it-sound",
		title: "Is it sound?",
		body: (
			<>
				<p>
					<code>pnpm check</code> runs the types, the tests, the style rules and
					Psytogen's own <Word id="check">check</Word>, and stops at the first
					that fails.
				</p>
				<Sample name="startCheck">
					the same project, a few of the lines printed
				</Sample>
				<p>
					<code>pnpm psytogen view</code> then opens the whole project as a{" "}
					<Word id="map">map</Word> in your browser, and the project's own{" "}
					<code>README.md</code> goes on from there.
				</p>
			</>
		),
	},
	{
		id: "a-first-change",
		title: "A first change",
		body: (
			<>
				<p>
					Run <code>git init</code> and commit what you have. As written, anyone
					may create an order. In <code>backend/src/modules/Order/rule.ts</code>
					, make <code>mayCreate</code> <code>rule(signedIn)</code> instead of{" "}
					<code>rule(anyone)</code>, take <code>anyone</code> out of the file's
					imports, and ask what that means.
				</p>
				<Sample name="startChange">
					the same project, one rule of it changed
				</Sample>
				<p>
					Two services follow that rule: the one that creates an order, and the
					one that starts its flow.
				</p>
			</>
		),
	},
];

export default function StartPage() {
	return (
		<GuidePage
			path={urls.start()}
			lead={
				<p>
					Psytogen's packages come from npm. Nothing of Psytogen's is installed
					beforehand: the command that starts a project fetches the command line
					it needs.
				</p>
			}
			parts={PARTS}
		/>
	);
}
