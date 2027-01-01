import { type Calling, memoryStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { TEST_ADDRESS } from "../../../test/callers.ts";
import { urls } from "../../paths/web.ts";
import {
	escapeXml,
	itemsOf,
	MAX_BYTES,
	MAX_URLS,
	PAGES,
	rss,
	type SitemapUrl,
	sitemapIndex,
	split,
	urlset,
	urlsOf,
} from "./seo.ts";
import { entries } from "./services/entries.ts";
import { feed } from "./services/feed.ts";
import { robots } from "./services/robots.ts";
import { sitemap } from "./services/sitemap.ts";
import { sitemapFile } from "./services/sitemapFile.ts";

const many = (n: number, loc: (i: number) => string): SitemapUrl[] =>
	Array.from({ length: n }, (_, i) => ({ loc: loc(i) }));

test("50,001 URLs are two files: 50,000, then one", () => {
	const files = split(many(MAX_URLS + 1, (i) => `https://e.example/${i}`));
	expect(files.map((f) => f.length)).toEqual([MAX_URLS, 1]);
});

test("URLs past 52,428,800 bytes, under 50,000, are two files, each within it", () => {
	const long = "x".repeat(1_100);
	const files = split(many(49_000, (i) => `https://e.example/${long}/${i}`));
	expect(files).toHaveLength(2);
	for (const file of files) {
		expect(Buffer.byteLength(urlset(file))).toBeLessThanOrEqual(MAX_BYTES);
	}
	expect(files.flat()).toHaveLength(49_000);
});

test("a file and the index, escaped, each file with its latest lastmod", () => {
	const urls = [
		{ loc: "https://e.example/a?x=1&y=2", lastmod: "2026-10-01" },
		{ loc: "https://e.example/b", lastmod: "2026-10-03" },
	];
	expect(urlset(urls)).toContain(
		"<url><loc>https://e.example/a?x=1&amp;y=2</loc><lastmod>2026-10-01</lastmod></url>",
	);
	expect(
		sitemapIndex([urls], (n) => `https://e.example/sitemaps/${n}.xml`),
	).toContain(
		"<sitemap><loc>https://e.example/sitemaps/1.xml</loc><lastmod>2026-10-03</lastmod></sitemap>",
	);
	expect(escapeXml(`<"'&>`)).toBe("&lt;&quot;&apos;&amp;&gt;");
});

test("an RSS 2.0 feed: the channel, then each item with its link as guid and an RFC 822 date", () => {
	const feed = rss("demo", "https://e.example/", [
		{
			title: "A & B",
			link: "https://e.example/a",
			published: "2026-10-23T10:00:00.000Z",
		},
	]);
	expect(feed).toContain('<rss version="2.0"><channel><title>demo</title>');
	expect(feed).toContain(
		"<item><title>A &amp; B</title><link>https://e.example/a</link><guid>https://e.example/a</guid><pubDate>Fri, 23 Oct 2026 10:00:00 GMT</pubDate></item>",
	);
});

const ENTRIES = [
	{ id: "o-1", title: "One", lastmod: "2026-10-01T00:00:00.000Z" },
	{ id: "o 2", title: "Two", lastmod: "2026-10-02T00:00:00.000Z" },
];

test("each entry's URL at its path under the origin, the id encoded; the feed newest first", () => {
	expect(urlsOf("https://e.example", ENTRIES).slice(PAGES.length)).toEqual([
		{
			loc: "https://e.example/mailingList/o-1",
			lastmod: "2026-10-01T00:00:00.000Z",
		},
		{
			loc: "https://e.example/mailingList/o%202",
			lastmod: "2026-10-02T00:00:00.000Z",
		},
	]);
	expect(itemsOf("https://e.example", ENTRIES).map((i) => i.title)).toEqual([
		"Two",
		"One",
	]);
});

const anyone: Calling = {
	source: "http",
	address: TEST_ADDRESS,
	user: undefined,
};

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

test("with no entry listed, the site map lists every page of the site but the two a mailed link opens, robots.txt names it at the origin, the feed has no item", async () => {
	vi.stubEnv("SITE_ORIGIN", "https://psytogen.com/");
	const store = memoryStore();
	const index = await Effect.runPromise(runService(sitemap, {}, anyone, store));
	expect(index.match(/(?<=<loc>)[^<]*/g)).toEqual([
		"https://psytogen.com/sitemaps/1.xml",
	]);
	const file = await Effect.runPromise(
		runService(sitemapFile, { file: "1.xml" }, anyone, store),
	);
	const listed = [...file.matchAll(/<loc>https:\/\/psytogen\.com([^<]*)/g)].map(
		([, path]) => path,
	);
	expect(
		Object.values(urls)
			.map((url) => url())
			.filter((path) => !listed.includes(path)),
	).toEqual(["/mailing-list/confirm", "/mailing-list/leave"]);
	for (const file of ["0.xml", "2.xml", "x"]) {
		expect(
			await Effect.runPromise(
				Effect.flip(runService(sitemapFile, { file }, anyone, store)),
			),
			file,
		).toMatchObject({ kind: "not found" });
	}
	expect(await Effect.runPromise(runService(robots, {}, anyone, store))).toBe(
		"User-agent: *\nAllow: /\nSitemap: https://psytogen.com/sitemap.xml\n",
	);
	expect(
		await Effect.runPromise(runService(feed, {}, anyone, store)),
	).not.toContain("<item>");
});

test("with two entries listed, the index names one file at its latest change, 1.xml holds each entry's URL and 2.xml is refused", async () => {
	vi.stubEnv("SITE_ORIGIN", "https://e.example");
	vi.spyOn(entries, "run").mockReturnValue(Effect.succeed(ENTRIES));
	const store = memoryStore();
	expect(
		await Effect.runPromise(runService(sitemap, {}, anyone, store)),
	).toContain(
		"<sitemap><loc>https://e.example/sitemaps/1.xml</loc><lastmod>2026-10-02T00:00:00.000Z</lastmod></sitemap>",
	);
	const file = await Effect.runPromise(
		runService(sitemapFile, { file: "1.xml" }, anyone, store),
	);
	expect(file).toContain("<loc>https://e.example/mailingList/o-1</loc>");
	expect(file).toContain("<loc>https://e.example/mailingList/o%202</loc>");
	expect(
		await Effect.runPromise(
			Effect.flip(runService(sitemapFile, { file: "2.xml" }, anyone, store)),
		),
	).toMatchObject({ kind: "not found" });
});
