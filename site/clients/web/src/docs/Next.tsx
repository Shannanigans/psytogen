import { urls } from "@site/backend/paths/web";
import { Link } from "react-router";
import { GUIDES } from "./guides.ts";
import { DOC_PAGES, LIVE_PAGES, VOCABULARY_PAGE } from "./pages.ts";

const ORDER = [
	{ path: urls.harness(), title: "The harness" },
	{ path: urls.observatory(), title: "The observatory" },
	...GUIDES.filter(({ path }) => path === urls.reading()),
];
const DOCS = [
	{ path: urls.docs(), title: "How Psytogen works" },
	VOCABULARY_PAGE,
	...DOC_PAGES,
	...LIVE_PAGES,
	...GUIDES.filter(({ path }) => path === urls.start()),
];

export function nextOf(path: string): { path: string; title: string } {
	for (const pages of [ORDER, DOCS]) {
		const next = pages[pages.findIndex((page) => page.path === path) + 1];
		if (next !== undefined && pages.some((page) => page.path === path))
			return next;
	}
	throw new Error(`${path}: no page follows it`);
}

export function Next({ after }: { after: string }) {
	const { path, title } = nextOf(after);
	return (
		<nav className="sub ref" aria-label="Next page">
			<span className="label">Next</span>
			<Link to={path}>{title}</Link>
		</nav>
	);
}
