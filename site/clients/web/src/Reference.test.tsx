import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";
import { slugOf } from "./explorer/blocks.ts";
import { Navigation } from "./Navigation.tsx";
import { SOURCE_BASE } from "./source.ts";

const CLI = fileURLToPath(
	new URL("../../../node_modules/@psytogen/cli", import.meta.url),
);
const REPOSITORY = fileURLToPath(new URL("../../../../", import.meta.url));
const REFERENCE = "packages/cli/reference/";
const pages = import.meta.glob<{ default: ComponentType }>(
	"./pages/*Page.tsx",
	{
		eager: true,
	},
);
const HTML = Object.entries(pages)
	.filter(([file]) => !file.endsWith("/PrivacyPage.tsx"))
	.map(([file, { default: Component }]) => {
		const Stub = createRoutesStub([{ path: "*", Component }]);
		return { file, html: renderToString(<Stub />) };
	});

test("a link that leaves the site opens in a new tab and shows an arrow saying so, and no link within it does", () => {
	const Bar = createRoutesStub([{ path: "*", Component: Navigation }]);
	const html = [renderToString(<Bar />), ...HTML.map((page) => page.html)].join(
		"",
	);
	const links = [...html.matchAll(/<a [^>]*>[\s\S]*?<\/a>/g)].map(
		([link]) => link,
	);
	const leaves = (link: string) => /href="https?:/.test(link);
	expect(links.filter(leaves).length).toBeGreaterThan(0);
	for (const link of links)
		expect(
			[
				link.includes('target="_blank"'),
				link.includes('rel="noopener noreferrer"'),
				link.includes('aria-label=", opens in a new tab"'),
			],
			link,
		).toEqual(Array(3).fill(leaves(link)));
});

test("the tag is the version of the command line the site is written by", () => {
	const { version } = JSON.parse(
		readFileSync(join(CLI, "package.json"), "utf8"),
	);
	expect(SOURCE_BASE.endsWith(`/blob/v${version}`)).toBe(true);
});

test("each path a page names is a link, and each link's file exists: the reference's in the installed package, another in the repository", () => {
	let links = 0;
	for (const { file, html } of HTML) {
		expect(html, file).not.toMatch(/(?<!">)<code>packages\//);
		for (const [, path = "", at] of html.matchAll(
			/href="https:\/\/github\.com\/[^"]*?\/blob\/[^/"]+\/([^"#]+)(?:#([^"]+))?"/g,
		)) {
			links++;
			const named = path.startsWith(REFERENCE)
				? join(CLI, "reference", path.slice(REFERENCE.length))
				: join(REPOSITORY, path);
			expect(existsSync(named), `${file}: ${path}`).toBe(true);
			if (at !== undefined)
				expect(
					[...readFileSync(named, "utf8").matchAll(/^#+ (.*)$/gm)].map(
						([, heading = ""]) => slugOf(heading),
					),
					path,
				).toContain(at);
		}
	}
	expect(links).toBeGreaterThan(70);
});
