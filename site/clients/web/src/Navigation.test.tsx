import { urls } from "@site/backend/paths/web";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";
import { DocumentationRail, Navigation } from "./Navigation.tsx";
import { READING_ORDER } from "./sections.ts";

function drawn(path: string): string {
	const Stub = createRoutesStub([
		{
			path: "*",
			Component: () => (
				<>
					<Navigation />
					<DocumentationRail />
				</>
			),
		},
	]);
	return renderToString(<Stub initialEntries={[path]} />);
}

function currentAt(path: string) {
	return [
		...drawn(path).matchAll(/<a ([^>]*aria-current="page"[^>]*)>([^<]*)</g),
	].map(([, , text]) => text);
}

test.each([
	[urls.docroot(), "Root"],
	[`${urls.docroot()}/`, "Root"],
	[urls.docvocab(), "Vocabulary"],
	[urls.docs(), "Features supported"],
	["/docs/threads/", "Child flows and long histories"],
	[urls.docevents(), "The event store"],
	[urls.yours(), "What is fixed and what is yours"],
	[urls.gives(), "Consolidation benefits"],
	[urls.harness(), "Harness: coding agents"],
	[urls.observatory(), "Observatory: engineer"],
])(
	"at %s the navigation marks Documentation, and the rail %s alone",
	(path, section) => {
		expect(currentAt(path)).toEqual(["Documentation", section]);
	},
);

test.each([urls.home(), urls.start(), "/docsy"])(
	"at %s, no page of the documentation, nothing is marked",
	(path) => {
		expect(currentAt(path)).toEqual([]);
	},
);

test.each([
	[urls.docflows(), "Writing a flow"],
	[urls.harness(), "Harness: coding agents"],
])(
	"at %s the button over a narrow rail is shut and says %s, the page that is open",
	(path, title) => {
		expect(drawn(path)).toMatch(
			new RegExp(
				`<button[^>]*aria-expanded="false"[^>]*><span>${title}</span>`,
			),
		);
	},
);

test("every page of the documentation has a line in the rail, whichever is open", () => {
	const html = drawn(urls.docwaits());
	expect(
		READING_ORDER.filter((path) => !html.includes(`href="${path}"`)),
	).toEqual([]);
});
