import { urls } from "@site/backend/paths/web";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";
import { DocumentationRail, Navigation } from "./Navigation.tsx";

function currentAt(path: string) {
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
	const html = renderToString(<Stub initialEntries={[path]} />);
	return [...html.matchAll(/<a ([^>]*aria-current="page"[^>]*)>([^<]*)</g)].map(
		([, , text]) => text,
	);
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
