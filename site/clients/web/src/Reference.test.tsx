import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";
import { Reference } from "./Reference.tsx";
import { SOURCE_BASE } from "./source.ts";

const CLI = fileURLToPath(
	new URL("../../../node_modules/@psytogen/cli", import.meta.url),
);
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

test("a reference file is a link to its address under the release's tag", () => {
	expect(
		renderToString(<Reference path="packages/cli/reference/commands/map.md" />),
	).toBe(
		`<a href="${SOURCE_BASE}/packages/cli/reference/commands/map.md"><code>packages/cli/reference/commands/map.md</code></a>`,
	);
});

test("the tag is the version of the command line the site is written by", () => {
	const { version } = JSON.parse(
		readFileSync(join(CLI, "package.json"), "utf8"),
	);
	expect(SOURCE_BASE.endsWith(`/blob/v${version}`)).toBe(true);
});

test("each path of the reference a page names is a link, and each link's file is in the reference", () => {
	let links = 0;
	for (const { file, html } of HTML) {
		expect(html, file).not.toMatch(/(?<!">)<code>packages\//);
		for (const [, path = ""] of html.matchAll(
			/href="https:\/\/github\.com\/[^"]*?\/blob\/[^/"]+\/([^"]+)"/g,
		)) {
			links++;
			expect(path, file).toMatch(/^packages\/cli\/reference\//);
			expect(
				existsSync(join(CLI, path.replace("packages/cli/", ""))),
				`${file}: ${path}`,
			).toBe(true);
		}
	}
	expect(links).toBeGreaterThan(70);
});
