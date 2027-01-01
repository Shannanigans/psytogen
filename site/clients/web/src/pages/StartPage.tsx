import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { GuidePage } from "../docs/GuidePage.tsx";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { pageMeta } from "../seo/site.ts";
import { WALK } from "../walk/steps.ts";

export const meta = pageMeta(
	"Psytogen: start a project",
	"From nothing to a running project, then a module, a flow and a page, with what each command prints.",
);

const PARTS = [
	{
		id: "a-new-project",
		title: "A new project",
		body: (
			<>
				<p>
					In an empty folder, this writes a server, its database, sign-in and a
					React client.
				</p>
				<Sample name="startNew" label="Terminal">
					write the project
				</Sample>
				<p>Then start it. The last line returns when the server answers.</p>
				<Sample name="startRun" label="Terminal">
					start it
				</Sample>
				<p>
					The client is at the second address that <code>new</code> printed.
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
					A module for orders with the <Word id="entity">entity</Word> it keeps,
					a <Word id="flow">flow</Word> that carries an order out, and a page
					that shows one.
				</p>
				<Sample name="startGrow" label="Terminal">
					in the project's folder
				</Sample>
				<p>
					The running server stops at the new code until its containers start
					again, which also brings the database up to date.
				</p>
				<Sample name="startAgain" label="Terminal">
					start the containers again
				</Sample>
			</>
		),
	},
	{
		id: "see-it",
		title: "Check it, then see it",
		body: (
			<>
				<p>
					The first command runs the types, the tests, the style rules and
					Psytogen's own <Word id="check">check</Word>.
				</p>
				<Sample name="startCheck" label="Terminal">
					check it, lines left out at …
				</Sample>
				<p>
					The second serves the project's <Word id="map">map</Word>. Open the
					address it prints.
				</p>
				<Sample name="startView" label="Terminal">
					see it
				</Sample>
				<p>
					Next, <Link to={`${urls.home()}#${WALK}`}>follow one request</Link>{" "}
					through that project, or read{" "}
					<Link to={urls.docflows()}>how a flow is written</Link>.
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
					You need Node 24, pnpm 11 and Docker. Nothing of Psytogen's is
					installed beforehand.
				</p>
			}
			parts={PARTS}
		/>
	);
}
