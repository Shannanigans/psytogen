import { renderToString } from "react-dom/server";
import { prerender } from "react-dom/static";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import { SCREENS } from "../frame.js";
import { readAddress, screenAddress } from "./addresses.js";
import { ModeButton } from "./frame.js";
import { type Mode, NEXT_MODE } from "./look.js";
import { Observatory } from "./observatory.js";

const at = async (address: string): Promise<string> =>
	new Response(
		(
			await prerender(
				<MemoryRouter initialEntries={[address]}>
					<Observatory />
				</MemoryRouter>,
			)
		).prelude,
	).text();

const SIDEBAR = SCREENS.filter((s) => s.place !== "inside");

const links = (html: string) =>
	[...html.matchAll(/<a class="side-link[^"]*"[^>]*>/g)].map(([a]) => ({
		href: /href="([^"]*)"/.exec(a)?.[1],
		current: a.includes('aria-current="page"'),
	}));

test.each(SCREENS.map((s) => [s.path]))(
	"%s renders on a server at its address, in the frame, its sidebar link the one current (an instance's, Instances') and the sidebar's SCREENS in order",
	async (path) => {
		const html = await at(screenAddress({ project: "psytogen" }, path));
		expect(html).not.toContain('role="alert"');
		expect(html).toMatch(/<main [^>]*class="screen/);
		expect(links(html)).toEqual(
			SIDEBAR.map((s) => ({
				href: screenAddress({ project: "psytogen" }, s.path),
				current: s.path === (path === "instance" ? "instances" : path),
			})),
		);
	},
);

test("a project key holding markup is drawn as text, and every address the page builds carries it and the worktree chosen, escaped", async () => {
	const key = "<i>x</i>/y";
	const html = await at(screenAddress({ project: key }, "map"));
	expect(html).toContain("&lt;i&gt;x&lt;/i&gt;/y");
	expect(html).not.toContain("<i>");
	for (const s of SCREENS) {
		expect(screenAddress({ project: key }, s.path).split("/")[1]).toBe(
			encodeURIComponent(key),
		);
	}
	expect(
		readAddress({ project: key }, "theme", "a-dark.css").split("/").slice(1, 3),
	).toEqual(["api", encodeURIComponent(key)]);
	const watching = { project: key, worktree: "a&b=c d" };
	expect([
		screenAddress(watching, "flows").split("?")[1],
		readAddress(watching, "map", "bands").split("?")[1],
	]).toEqual(["worktree=a%26b%3Dc%20d", "worktree=a%26b%3Dc%20d"]);
	const sources = import.meta.glob<string>(
		["./*.ts", "./*.tsx", "!./*.test.*"],
		{
			query: "?raw",
			import: "default",
			eager: true,
		},
	);
	expect(
		Object.entries(sources)
			.filter(([, text]) => text.includes("/api/"))
			.map(([file]) => file),
	).toEqual(["./addresses.ts"]);
});

test("the theme is one button: light, dark, then system, each its own icon, named and titled with its key", () => {
	const drawn = (mode: Mode, scheme: "dark" | "light") => {
		const html = renderToString(
			<ModeButton mode={mode} scheme={scheme} turn={() => undefined} />,
		);
		return {
			name: /aria-label="([^"]*)"/.exec(html)?.[1],
			title: /title="([^"]*)"/.exec(html)?.[1],
			icon: /<svg[^>]*>(.*)<\/svg>/.exec(html)?.[1],
			words: html.replace(/<[^>]*>/g, ""),
		};
	};
	expect([NEXT_MODE.light, NEXT_MODE.dark, NEXT_MODE.system]).toEqual([
		"dark",
		"system",
		"light",
	]);
	const seen = [
		drawn("light", "light"),
		drawn("dark", "dark"),
		drawn("system", "dark"),
		drawn("system", "light"),
	];
	expect(seen.map(({ name, title, words }) => [name, title, words])).toEqual([
		["Theme: light", "Theme: light · n", ""],
		["Theme: dark", "Theme: dark · n", ""],
		[
			"Theme: system (currently dark)",
			"Theme: system (currently dark) · n",
			"",
		],
		[
			"Theme: system (currently light)",
			"Theme: system (currently light) · n",
			"",
		],
	]);
	expect(new Set(seen.map((s) => s.icon)).size).toBe(3);
	expect(seen[2]?.icon).toBe(seen[3]?.icon);
});
