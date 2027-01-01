import { urls } from "@site/backend/paths/web";
import { expect, test, vi } from "vitest";
import { COMMANDS } from "../explorer/groups.ts";
import routes from "../routes.ts";
import { OTHER_PAGES, SECTIONS } from "../sections.ts";
import { narrowed, pressOf } from "./bound.ts";
import { goToRows } from "./Keys.tsx";

test("the palette reaches every page the site routes but those a mail or the form opens, every section and every command", () => {
	const go = vi.fn();
	for (const row of goToRows(go)) if (row.group !== "Theme") row.run();
	const reached = go.mock.calls.map(([to]) => String(to));
	const pages = new Set(reached.map((to) => to.split("#")[0]));
	expect([...pages].toSorted()).toEqual(
		routes
			.map(({ path }) => path)
			.filter((path) => !path?.startsWith(urls.mailinglist()))
			.toSorted(),
	);
	for (const { to } of SECTIONS) expect(reached).toContain(to);
	expect(
		reached.filter((to) => to.startsWith(`${urls.docroot()}#`)),
	).toHaveLength(COMMANDS.length);
});

test("no two jumps share a key", () => {
	const presses = [...SECTIONS, ...OTHER_PAGES].map(({ press }) => press);
	expect(new Set(presses).size).toBe(presses.length);
});

test("a name typed in part finds its command first, and ⌘ and ctrl are one key", () => {
	const rows = goToRows(() => {});
	expect(narrowed(rows, "add ent").shown[0]?.row.label).toBe("add entity");
	const held = { key: "K", altKey: false, metaKey: false, ctrlKey: false };
	expect(pressOf({ ...held, metaKey: true })).toBe("mod+k");
	expect(pressOf({ ...held, ctrlKey: true })).toBe("mod+k");
	expect(pressOf({ ...held, altKey: true })).toBeUndefined();
});
