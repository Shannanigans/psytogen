import { urls } from "@site/backend/paths/web";
import { GUIDES } from "./docs/guides.ts";
import {
	DOC_PAGES,
	FLOW_PAGES,
	LIVE_PAGES,
	VOCABULARY_PAGE,
} from "./docs/pages.ts";

const TITLED = [
	VOCABULARY_PAGE,
	...DOC_PAGES,
	...FLOW_PAGES,
	...LIVE_PAGES,
	...GUIDES,
];

const pageAt = (path: string) => TITLED.find((each) => each.path === path);

function titled(path: string): string {
	const page = pageAt(path);
	if (page === undefined) throw new Error(`${path}: no page of this address`);
	return page.title;
}

export interface Section {
	readonly name: string;
	readonly to: string;
	readonly press: string;
	/** Pages without a line of their own in the rail, shown under this one. */
	readonly holds?: readonly string[];
	/** Whether a wide screen's rail lists every page it holds while one of them is open. A narrow one's lists every page always. */
	readonly lists?: true;
}

export const SECTIONS: readonly Section[] = [
	{ name: "Root", to: urls.docroot(), press: "r" },
	{ name: titled(urls.docvocab()), to: urls.docvocab(), press: "v" },
	{
		name: "Features supported",
		to: urls.docs(),
		press: "f",
		holds: [...DOC_PAGES, ...LIVE_PAGES].map(({ path }) => path),
	},
	{
		name: "Durable flows",
		to: urls.docflows(),
		press: "d",
		holds: FLOW_PAGES.map(({ path }) => path),
		lists: true,
	},
	{
		name: titled(urls.gives()),
		to: urls.gives(),
		press: "b",
		holds: [urls.yours()],
	},
	{ name: "Harness: coding agents", to: urls.harness(), press: "c" },
	{
		name: "Harness: application agents",
		to: `${urls.harness()}#execution`,
		press: "a",
	},
	{
		name: "Observatory: engineer",
		to: urls.observatory(),
		press: "o",
		holds: [urls.reading()],
	},
];

export const OTHER_PAGES: readonly Omit<Section, "holds">[] = [
	{ name: "Home", to: urls.home(), press: "h" },
	{ name: titled(urls.start()), to: urls.start(), press: "s" },
	{ name: titled(urls.reading()), to: urls.reading(), press: "w" },
	{ name: titled(urls.yours()), to: urls.yours(), press: "y" },
	{ name: "What comes next", to: urls.future(), press: "n" },
	{ name: "Privacy", to: urls.privacy(), press: "p" },
];

/** A prerendered page is rendered at `/<path>/` and served at `/<path>`: both must mark the same section. */
export const pathOf = (pathname: string): string =>
	pathname.replace(/(.)\/+$/, "$1");

export function sectionAt(pathname: string, hash = ""): Section | undefined {
	const here = pathOf(pathname);
	return (
		SECTIONS.find(({ to }) => to === `${here}${hash}`) ??
		SECTIONS.find(({ to }) => to === here) ??
		SECTIONS.find(({ holds }) => holds?.includes(here))
	);
}

/** What every link that names a page of the site says. */
export function titleOf(to: string): string {
	const page = to.replace(/#.*/, "");
	const lines = [...SECTIONS, ...OTHER_PAGES];
	const line =
		lines.find((each) => each.to === to) ??
		lines.find((each) => each.to === page);
	return pageAt(to)?.title ?? line?.name ?? titled(page);
}

/** The documentation's pages in the rail's order, each section before the pages it holds. */
export const READING_ORDER: readonly string[] = [
	...new Set(
		SECTIONS.filter(({ to }) => !to.includes("#")).flatMap(
			({ to, holds = [] }) => [to, ...holds],
		),
	),
];
