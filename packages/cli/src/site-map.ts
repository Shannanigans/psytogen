import {
	type Access,
	type CheckOutput,
	clientPages,
	type Manifest,
	type PageRender,
	type PageStatus,
	type ReadPage,
} from "@psytogen/mapper";

export type SiteMapPage = {
	name: string;
	path?: string;
	reads: string[];
	streams?: string[];
	tools: string[];
	render?: PageRender;
	status: PageStatus;
	resolved?: ReadPage["resolved"];
	accessRead?: Access;
};

export type SiteMapNode = {
	segment: string;
	path: string;
	pages: SiteMapPage[];
	children: SiteMapNode[];
};

export type SiteMapEntry = {
	client: {
		name: string;
		path: string;
		layer: string;
		form: string;
		base?: string;
	} | null;
	name: string;
	root: SiteMapNode | null;
};

function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function arrange(pages: readonly SiteMapPage[]): Pick<SiteMapEntry, "root"> {
	if (pages.length === 0) return { root: null };

	const root: SiteMapNode = {
		segment: "/",
		path: "/",
		pages: [],
		children: [],
	};
	for (const page of pages) {
		let node = root;
		const at = page.path ?? page.name;
		const rooted = at.startsWith("/") ? at : `/${at}`;
		const segments = rooted === "/" ? [] : rooted.slice(1).split("/");
		segments.forEach((segment, i) => {
			let child = node.children.find((c) => c.segment === segment);
			if (child === undefined) {
				const last = i === segments.length - 1;
				child = {
					segment,
					path:
						last && !at.startsWith("/")
							? at
							: `/${segments.slice(0, i + 1).join("/")}`,
					pages: [],
					children: [],
				};
				node.children.push(child);
			}
			node = child;
		});
		node.pages.push(page);
	}
	const sort = (n: SiteMapNode): void => {
		n.children.sort((a, b) => compare(a.segment, b.segment));
		n.children.forEach(sort);
	};
	sort(root);
	return { root };
}

export function siteMap(
	manifest: Manifest,
	check?: CheckOutput,
): SiteMapEntry[] {
	const sightedPage = (p: ReadPage): SiteMapPage => ({
		name: p.name,
		path: p.path,
		reads: [...p.reads],
		tools: [...p.tools],
		status: "sighted, not declared",
		resolved: { ...p.resolved },
		...(p.access === undefined ? {} : { accessRead: p.access }),
	});

	const paired = clientPages(manifest.clients, check?.reading ?? null);
	const clients = paired.clients.map(
		({ client: c, pages }): SiteMapEntry => ({
			client: {
				name: c.name,
				path: c.path,
				layer: c.layer,
				form: c.form,
				...(c.base === undefined ? {} : { base: c.base }),
			},
			name: c.name,
			...arrange(
				pages.map((page): SiteMapPage => {
					if (page.status === "sighted, not declared")
						return sightedPage(page.read);
					const { declared: p, read: twin } = page;
					const access = p.access ?? twin?.access;
					const render = p.render ?? twin?.render;
					const path = p.path ?? twin?.path;
					return {
						name: p.name,
						...(path === undefined ? {} : { path }),
						reads: [...p.reads],
						...(p.streams === undefined ? {} : { streams: [...p.streams] }),
						tools: [...p.tools],
						...(render === undefined ? {} : { render }),
						status: page.status,
						...(access === undefined ? {} : { accessRead: access }),
					};
				}),
			),
		}),
	);

	const stray = paired.stray.map(
		({ text, pages }): SiteMapEntry => ({
			client: null,
			name: text,
			...arrange(pages.map(sightedPage)),
		}),
	);

	return [...clients, ...stray];
}
