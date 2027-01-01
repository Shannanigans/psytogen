import { urls } from "../../paths/web.ts";

export type SitemapUrl = { loc: string; lastmod?: string };

export type FeedItem = { title: string; link: string; published: string };

export const MAX_URLS = 50_000;
export const MAX_BYTES = 52_428_800;
export const MAX_FILES = 50_000;

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n';
const URLSET = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
const URLSET_END = "</urlset>\n";

export function escapeXml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

function entry(url: SitemapUrl): string {
	const lastmod =
		url.lastmod === undefined
			? ""
			: `<lastmod>${escapeXml(url.lastmod)}</lastmod>`;
	return `<url><loc>${escapeXml(url.loc)}</loc>${lastmod}</url>\n`;
}

export function split(urls: readonly SitemapUrl[]): SitemapUrl[][] {
	const frame = Buffer.byteLength(HEAD + URLSET + URLSET_END);
	const files: SitemapUrl[][] = [];
	let file: SitemapUrl[] = [];
	let bytes = frame;
	for (const url of urls) {
		const size = Buffer.byteLength(entry(url));
		if (file.length === MAX_URLS || bytes + size > MAX_BYTES) {
			files.push(file);
			file = [];
			bytes = frame;
		}
		file.push(url);
		bytes += size;
	}
	if (file.length > 0) files.push(file);
	if (files.length > MAX_FILES) {
		throw new Error(
			`the sitemap needs ${files.length} files, more than an index lists (${MAX_FILES})`,
		);
	}
	return files;
}

export function urlset(urls: readonly SitemapUrl[]): string {
	return HEAD + URLSET + urls.map(entry).join("") + URLSET_END;
}

export function sitemapIndex(
	files: readonly (readonly SitemapUrl[])[],
	locOf: (n: number) => string,
): string {
	const listed = files.map((urls, i) => {
		const latest = urls
			.map((url) => url.lastmod)
			.filter((lastmod) => lastmod !== undefined)
			.sort()
			.at(-1);
		const lastmod =
			latest === undefined ? "" : `<lastmod>${escapeXml(latest)}</lastmod>`;
		return `<sitemap><loc>${escapeXml(locOf(i + 1))}</loc>${lastmod}</sitemap>\n`;
	});
	return `${HEAD}<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.join("")}</sitemapindex>\n`;
}

export function rss(
	title: string,
	link: string,
	items: readonly FeedItem[],
): string {
	const item = (i: FeedItem) =>
		`<item><title>${escapeXml(i.title)}</title><link>${escapeXml(i.link)}</link><guid>${escapeXml(i.link)}</guid><pubDate>${new Date(i.published).toUTCString()}</pubDate></item>\n`;
	return `${HEAD}<rss version="2.0"><channel><title>${escapeXml(title)}</title><link>${escapeXml(link)}</link><description>${escapeXml(title)}</description>\n${items.map(item).join("")}</channel></rss>\n`;
}

export const CACHE = "public, s-maxage=300, stale-while-revalidate=86400";

export const XML = { type: "application/xml", cache: CACHE };

export const RSS = { type: "application/rss+xml", cache: CACHE };

export const TEXT = { type: "text/plain", cache: CACHE };

export const SITE_NAME = "Psytogen";

export const FEED_ITEMS = 50;

const OPENED_BY_A_MAILED_LINK = [urls.confirm(), urls.leave()];

export const PAGES = Object.values(urls)
	.map((url) => url())
	.filter((path) => !OPENED_BY_A_MAILED_LINK.includes(path));

const MODULE = "mailingList";

export const pathOf = (id: string) => `/${MODULE}/${encodeURIComponent(id)}`;

type Listed = { id: string; title: string; lastmod: string };

export function urlsOf(
	origin: string,
	entries: readonly Listed[],
): SitemapUrl[] {
	return [
		...PAGES.map((path) => ({ loc: `${origin}${path}` })),
		...entries.map((entry) => ({
			loc: `${origin}${pathOf(entry.id)}`,
			lastmod: entry.lastmod,
		})),
	];
}

export function itemsOf(
	origin: string,
	entries: readonly Listed[],
): FeedItem[] {
	return [...entries]
		.sort((a, b) => b.lastmod.localeCompare(a.lastmod))
		.slice(0, FEED_ITEMS)
		.map((entry) => ({
			title: entry.title,
			link: `${origin}${pathOf(entry.id)}`,
			published: entry.lastmod,
		}));
}
